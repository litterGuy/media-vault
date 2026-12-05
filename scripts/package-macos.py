"""Check cross-built macOS app integrity and preserve POSIX metadata in ZIP.

These are static checks, not an Apple trust assessment or a macOS launch test.
rcodesign's verify command rejects empty CMS blobs in ad-hoc signatures, so
verify CodeDirectory page hashes and sealed resources directly instead.
"""

import hashlib
import os
from pathlib import Path
import plistlib
import stat
import struct
import sys
import zipfile


def verify_macho(path, expected_cpu):
    data = path.read_bytes()
    assert struct.unpack_from('<I', data, 4)[0] == expected_cpu, path
    offset = 32
    signature = None
    for _ in range(struct.unpack_from('<I', data, 16)[0]):
        command, size = struct.unpack_from('<II', data, offset)
        assert size >= 8 and offset + size <= len(data), path
        if command == 0x1D:  # LC_CODE_SIGNATURE
            start, length = struct.unpack_from('<II', data, offset + 8)
            signature = data[start:start + length]
        offset += size
    assert signature, f'Missing code signature: {path}'
    magic, length, count = struct.unpack_from('>III', signature)
    assert magic == 0xFADE0CC0 and length <= len(signature), path
    blobs = {}
    for index in range(count):
        kind, start = struct.unpack_from('>II', signature, 12 + index * 8)
        blob_length = struct.unpack_from('>I', signature, start + 4)[0]
        blobs[kind] = signature[start:start + blob_length]
    assert 0 in blobs, f'Missing CodeDirectory: {path}'
    for kind, directory in blobs.items():
        if kind != 0 and not 0x1000 <= kind < 0x1005:
            continue
        fields = struct.unpack_from('>9I4B', directory)
        magic, length, version, flags, hashes, identity, special, slots, limit = fields[:9]
        hash_size, hash_type, platform, page_exponent = fields[9:]
        assert magic == 0xFADE0C02 and flags & 2, path  # CS_ADHOC
        assert hashes + slots * hash_size <= length, path
        if version >= 0x20300 and limit == 0xFFFFFFFF:
            limit = struct.unpack_from('>Q', directory, 56)[0]
        digest = {1: hashlib.sha1, 2: hashlib.sha256, 3: hashlib.sha256, 4: hashlib.sha384}[hash_type]
        page_size = 1 << page_exponent if page_exponent else limit
        assert slots == (limit + page_size - 1) // page_size, path
        for index in range(slots):
            page = data[index * page_size:min((index + 1) * page_size, limit)]
            expected = directory[hashes + index * hash_size:hashes + (index + 1) * hash_size]
            assert digest(page).digest()[:hash_size] == expected, f'Code page mismatch: {path}:{index}'
        for slot in (2, 5, 7, 8, 9, 10, 11):
            if slot in blobs and slot <= special:
                expected = directory[hashes - slot * hash_size:hashes - (slot - 1) * hash_size]
                assert digest(blobs[slot]).digest()[:hash_size] == expected, f'Special slot mismatch: {path}:{slot}'
        # Main app/helper executables also seal the bundle metadata and manifest.
        if path.parent.name == 'MacOS':
            contents = path.parent.parent
            for slot, relative in ((1, 'Info.plist'), (3, '_CodeSignature/CodeResources')):
                resource = contents / relative
                if resource.is_file() and slot <= special:
                    expected = directory[hashes - slot * hash_size:hashes - (slot - 1) * hash_size]
                    assert digest(resource.read_bytes()).digest()[:hash_size] == expected, resource


def verify_resources(manifest):
    base = manifest.parent.parent
    resources = plistlib.loads(manifest.read_bytes())
    checked = 0
    for group in ('files', 'files2'):
        for relative, entry in resources.get(group, {}).items():
            path = base / relative
            if isinstance(entry, bytes):
                assert hashlib.sha1(path.read_bytes()).digest() == entry, path
                checked += 1
            elif isinstance(entry, dict):
                for field, digest in (('hash', hashlib.sha1), ('hash2', hashlib.sha256)):
                    if field in entry:
                        assert digest(path.read_bytes()).digest() == entry[field], path
                        checked += 1
                if 'symlink' in entry:
                    assert os.readlink(path) == entry['symlink'], path
    return checked


def main():
    app, arch, output = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
    info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
    assert info['CFBundleIdentifier'] == 'com.shiguang.mediavault'
    assert (app / 'Contents/Resources/app.asar').is_file()
    assert (app / 'Contents/_CodeSignature/CodeResources').is_file()
    assert (app / 'Contents/MacOS' / info['CFBundleExecutable']).stat().st_mode & stat.S_IXUSR
    expected_cpu = {'arm64': 0x0100000C, 'x64': 0x01000007}[arch]
    machos = resources = 0
    for directory, dirs, files in os.walk(app, followlinks=False):
        for name in dirs + files:
            path = Path(directory) / name
            if path.is_symlink():
                assert path.resolve().is_relative_to(app.resolve()), path
                assert path.exists(), f'Broken symbolic link: {path}'
                continue
            if not path.is_file():
                continue
            with path.open('rb') as stream:
                magic = stream.read(4)
            assert magic not in (b'\x7fELF', b'MZ\x90\0'), f'Foreign binary in macOS app: {path}'
            if magic == b'\xcf\xfa\xed\xfe':
                verify_macho(path, expected_cpu)
                machos += 1
            if name == 'CodeResources' and path.parent.name == '_CodeSignature':
                resources += verify_resources(path)
    assert machos >= 8 and resources > 0, (machos, resources)
    native = app / f'Contents/Resources/app.asar.unpacked/node_modules/@img/sharp-darwin-{arch}/lib'
    assert len(list(native.glob('*.node'))) == 1, native
    assert not list((app / 'Contents/Resources/app.asar.unpacked').rglob('*.dll'))
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED, compresslevel=6, strict_timestamps=False) as archive:
        archive.write(app, app.name)
        for directory, dirs, files in os.walk(app, followlinks=False):
            for name in sorted(dirs + files):
                path = Path(directory) / name
                relative = path.relative_to(app.parent).as_posix()
                if path.is_symlink():
                    entry = zipfile.ZipInfo(relative)
                    entry.create_system = 3
                    entry.external_attr = (stat.S_IFLNK | 0o777) << 16
                    archive.writestr(entry, os.readlink(path).encode())
                else:
                    archive.write(path, relative)
    with zipfile.ZipFile(output) as archive:
        assert archive.testzip() is None
        executable = archive.getinfo(f'{app.name}/Contents/MacOS/{info["CFBundleExecutable"]}')
        assert executable.external_attr >> 16 & stat.S_IXUSR
        assert any(stat.S_ISLNK(entry.external_attr >> 16) for entry in archive.infolist())
    print(f'Verified {arch}: {machos} Mach-O code directories, {resources} resource hashes, native sharp, bundle metadata, symbolic links, executable modes, ZIP integrity -> {output}', flush=True)


if __name__ == '__main__':
    main()
