#!/usr/bin/env bash
# Fallback ZIP packaging when a macOS builder is unavailable.
# Prerequisites: Linux, Node.js 22+, npm ci, npm run build, python3, rcodesign.
set -euo pipefail

ROOT=$(realpath "${1:-$(dirname "$0")/..}")
SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
OUT=$(realpath -m "${2:-$ROOT/release}")
BUILDER="$ROOT/node_modules/.bin/electron-builder"
RCODESIGN=${RCODESIGN:-rcodesign}
VERSION=$(node -p "require('$ROOT/package.json').version")
ELECTRON_VERSION=$(node -p "require('$ROOT/node_modules/electron/package.json').version")
mkdir -p "$OUT"

for ARCH in arm64 x64; do
  STAGE=$(mktemp -d "${TMPDIR:-/tmp}/media-vault-mac-$ARCH-XXXXXX")
  for FILE in package.json package-lock.json THIRD_PARTY_NOTICES.md; do
    cp "$ROOT/$FILE" "$STAGE/$FILE"
  done
  for DIR in dist dist-electron resources; do
    cp -a "$ROOT/$DIR" "$STAGE/$DIR"
  done
  (
    cd "$STAGE"
    # sharp uses N-API prebuilds. Install the target OS/CPU optional packages,
    # rather than carrying Linux or Windows native dependencies into the app.
    npm ci --omit=dev --include=optional --ignore-scripts --os=darwin --cpu="$ARCH"
    compgen -G "node_modules/@img/sharp-darwin-$ARCH/lib/*.node" > /dev/null
    CSC_IDENTITY_AUTO_DISCOVERY=false "$BUILDER" \
      --mac --dir "--$ARCH" --publish never \
      --config.npmRebuild=false \
      --config.allowMissingDependencies=false \
      --config.electronVersion="$ELECTRON_VERSION" \
      --config.mac.identity=null
  )
  APP=$(find "$STAGE/release" -mindepth 2 -maxdepth 2 -type d -name '*.app' -print -quit)
  test -n "$APP"
  # Ad-hoc signatures satisfy Mach-O integrity requirements; they are not
  # Developer ID signatures and do not imply Apple notarization or trust.
  cat > "$STAGE/entitlements.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>com.apple.security.cs.allow-jit</key><true/>
<key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
<key>com.apple.security.cs.disable-library-validation</key><true/>
</dict></plist>
PLIST
  "$RCODESIGN" sign --config-file /dev/null --timestamp-url none \
    --entitlements-xml-file "main:$STAGE/entitlements.plist" "$APP"

  # Verify every Mach-O signature and architecture, then ZIP the complete app
  # with Unix executable bits and symbolic links preserved.
  python3 "$SCRIPT_DIR/package-macos.py" "$APP" "$ARCH" "$OUT/MediaVault-$VERSION-macOS-$ARCH.zip"
done
