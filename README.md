# 拾光 · Media Vault

一个简洁的本地照片与视频查看、精确去重和年月归档桌面工具。界面采用暖白画布、深绿侧栏、时间线网格和可收起的详情面板，支持 Windows 与 macOS 的代码和打包配置。

**当前版本 0.1.3，改进 Takeout 原始拍摄日期读取、素材浏览交互和窄屏布局，并加强状态文件失败清理。提供 Windows x64、macOS Apple Silicon 和 Intel 客户端。Windows 安装包未签名，macOS 使用 ad-hoc 签名，未进行 Developer ID 签名或公证。**

## 下载客户端

在 [GitHub Releases](https://github.com/litterGuy/media-vault/releases) 下载 Windows x64 安装程序或 macOS ZIP（Apple Silicon / Intel），安装说明见 [0.1.3 发布说明](docs/releases/v0.1.3.md)。macOS 解压 ZIP 后，将“拾光媒体库.app”拖入“应用程序”。

GitHub Actions 可用时，推送与 `package.json` 版本一致的 Git 标签（如 `v0.1.3`）会触发自动发布流程，在 Windows 和两种架构的 macOS runner 上运行核心测试、桌面归档和打包客户端验证，全部成功后发布安装包及 SHA-256 校验值。macOS ZIP 在解压后验证代码签名并运行桌面流程。0.1.3 发布时 GitHub 返回账号级 Actions 禁用错误，本次使用本机 Windows 与 Linux 子系统构建，并上传三个客户端和校验值。macOS 包完成静态完整性校验，尚未在 macOS 实机运行验证。各版本验证情况见对应发布说明。

## 启动

需要 Node.js 22+ 和 npm。首次安装需下载 Electron 与 sharp 的平台依赖。

```sh
npm install
npm run dev
```

开发环境运行桌面程序；前端具有热更新，修改 `electron/` 后重启开发命令。

```sh
npm run build
npm start
```

如果已经生成 Windows 包，可直接运行 `release/win-unpacked/拾光媒体库.exe`。整个 `win-unpacked` 目录需保持完整，不能只复制一个 exe。

## 已实现

- 原生文件夹选择，多个来源、递归扫描、文件头辅助识别、系统目录排除。
- 缩略图、年月时间线、文件名搜索、排序、两种网格密度、素材详情。
- 大图查看、缩放、旋转显示、方向键切换和基础视频播放。
- 照片 EXIF 拍摄时间、文件名推测时间、视频时间探测、日期来源解释。
- Google Photos Takeout `photoTakenTime.timestamp` 待确认日期；不将 `creationTime` 当作拍摄时间。
- 单项和批量日期确认，仅修改本地索引；重扫保留内容未变文件的确认结果。
- SHA-256 加逐字节精确去重、最早可信日期推荐、手动选择保留副本。
- 重复组筛选和路径搜索；同月目标中不同文件名的精确副本可复用。
- 素材卡片支持键盘选择；未知日期稳定排在有日期素材之后，批量确认后清除已处理选择。
- 同目录同名的伴随文件保守成组保护；含组件的重复组不自动省略任何文件。
- 独立目标目录、年月归档预览、同名冲突处理、复制前后校验、禁止覆盖。
- 来源变更检测、路径嵌套/符号链接防护、取消与继续、任务日志、失败重试、报告导出。
- 被省略的重复副本也会在执行前后核验，报告包含来源到保留目标的对应关系。
- 本地索引持久化、缩略图磁盘缓存、后台工作线程、有界缩略图并发。

## 使用流程

1. 点击“打开文件夹”，选择一处或多处手机导出目录，等待扫描完成。
2. 直接浏览照片，或进入“重复素材”“日期待确认”检查结果。
3. 点击“整理媒体库”，选择与来源独立的归档目录。
4. 点击“预览整理结果”，确认输出目录、重复副本和待确认日期。
5. 开始复制，完成后在“整理记录”打开目标目录或导出 JSON 报告。
6. 需要在应用中浏览整理结果时，再通过“打开文件夹”选择归档目录。

默认输出：

```text
整理后的相册/
├── 2024/
│   ├── 2024-05/
│   └── 2024-06/
└── 日期待确认/
```

复制归档不会释放原目录空间。首版没有删除、隔离、清空或原地移动功能。

## 格式与依赖

- 常见 JPEG、PNG、WebP 等由 sharp 生成缩略图，EXIF 由 exifr 提取。
- 可选安装 FFmpeg，并使 `ffmpeg`、`ffprobe` 位于 PATH。缺失时仍可扫描、去重和归档视频，但没有视频封面和增强信息。
- 内置播放能力取决于 Electron/系统可用编码；失败时可在文件夹中调用其他播放器。
- HEIC、RAW、HEVC/HDR 的预览尚不承诺完整支持；识别到的原件仍保留，无法读取可靠日期时归入待确认。
- XMP/JSON/AAE 当前按同目录同名关系保守保护；只解析 Google Photos Takeout 的精确同名 JSON 拍摄日期候选，其他 JSON 与 XMP 日期尚不支持，也不重现 AAE 编辑效果。Live Photo 内容 ID 精确配对待后续实现。

## 验证与打包

```sh
npm test
npm run build
npm run fixtures
npm run test:desktop
npm run test:ui
npm run pack
```

`npm test` 会把测试临时文件放在 `.local/test-tmp/`，`fixtures` 在 `.local/fixtures/` 生成带 EXIF、重复和伴随文件的测试相册；桌面测试使用独立的应用数据目录。UI 测试默认使用 Windows 的 Chrome 路径，其他机器设置 `CHROME_PATH`。截图在 `.local/screenshots/`。

`npm run dist` 生成当前平台安装包。macOS 请在对应 Mac 上构建，并在发布前完成签名、公证和媒体回归。

没有 Mac 构建机时，可在 Linux 中安装 Node.js 22+、Python 3 和 [rcodesign](https://github.com/indygreg/apple-platform-rs)，先运行 `npm ci && npm run build`，再运行 `bash scripts/build-macos-linux.sh`。该备用流程为两个 macOS 架构分别安装原生依赖、生成 `.app`、添加 ad-hoc 签名，并检查二进制架构、代码页和资源哈希、符号链接及可执行权限后输出 ZIP；这些静态检查不能替代 macOS 实机运行验证。

浏览器预览：`npm run dev:web`，普通地址显示空库；显式加 `?demo=1` 显示带标识的示例相册。预览不访问磁盘，示例照片来源见 [素材说明](public/demo/SOURCES.md)。

## 模块与文档

```text
shared/               前后端数据类型
electron/core/        日期 / 扫描 / 去重 / 归档 / 持久化
electron/worker.ts    后台任务入口
electron/main.ts      窗口 / 受限 IPC / 媒体协议
electron/preload.ts   桌面能力桥接
src/components/      按功能划分的界面
src/hooks/           应用状态协调
src/lib/             平台适配与展示工具
tests/               核心规则与文件集成测试
scripts/             构建 / 样本 / 自动化验证
```

- [实现状态与后续工作](docs/implementation-status.md)
- [0.1.1 去重专项审查](docs/review-0.1.1.md)
- [产品需求与交互方案](docs/product-plan.md)
- [技术架构与处理流程](docs/technical-design.md)
- [官方资料调研](docs/research.md)

原方案中的 Tauri/Rust/SQLite 调整为 Electron/TypeScript 与原子 JSON 状态文件，原因及当前限制见实现状态文档。后续大库索引可迁移 SQLite，业务模块不依赖 UI 框架。
