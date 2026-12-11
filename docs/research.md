# 同类产品与官方资料调研

核查日期：2026-12-11。下列结论来自已读取的官方文档与 GitHub 社区议题，未安装这些产品做完整功能对比，也不将文档中的未来计划当成已实现能力。

## 1. digiKam：相似检查和日期目录

- [Find Duplicates](https://docs.digikam.org/en/maintenance_tools/maintenance_duplicates.html)
- [Advanced Import](https://docs.digikam.org/en/import_tools/advanced_import.html)

官方文档描述按相似度范围寻找重复候选，可限制相册范围，也可作为后台维护任务执行。导入时可按 EXIF 日期自动建立子相册，支持自定义日期格式。

对本项目的启发：日期目录是成熟、易理解的组织方式；相似度搜索应有范围与人工审阅，作为独立能力呈现。借鉴其能力划分，不据此声称 digiKam 的相似项都适合自动删除。

## 2. PhotoPrism：精确重复与关联文件

- [Duplicate Detection](https://docs.photoprism.app/user-guide/library/duplicates/)
- [Stacks](https://docs.photoprism.app/user-guide/organize/stacks/)

文档说明，精确重复通过 SHA1 校验和与大小识别，索引时跳过重复；并区分 RAW+JPG+XMP、JPG+JSON、原图与编辑/压缩版本、Live Photo 等关联文件。Stacks 用于组织同源但格式、质量或颜色不同的文件。

对本项目的启发：必须分别建模“文件内容”“磁盘副本”“逻辑素材”。同一照片的 MOV 和编辑文件应被保护，相似版本与字节重复不能套一条删除规则。本项目建议 SHA-256 加最终逐字节比较，不直接复制其摘要方案。

PhotoPrism 的 GitHub 议题还提出将图像像素哈希与完整文件哈希分开：旋转归一化像素摘要可发现仅方向或元数据不同的图像；另一议题提出以文件名、拍摄时间和极高画面相似度找出重压缩版本。它们是需求讨论，并不能证明相似算法在所有图库中安全。更稳妥的演进方向是增加独立的“相似候选”人工比较视图，不把这些候选自动送入归档省略清单；精确副本仍由 SHA-256 和逐字节比较确认。 [旋转归一化哈希议题](https://github.com/photoprism/photoprism/issues/2598) [压缩图像堆叠议题](https://github.com/photoprism/photoprism/issues/1182) [重复项审阅界面议题](https://github.com/photoprism/photoprism/issues/1308)

## 3. ExifTool：拍摄字段和视频时区

- [EXIF Tags](https://www.exiftool.org/TagNames/EXIF.html)
- [QuickTime Tags](https://exiftool.org/TagNames/QuickTime.html)
- [ExifTool 官方主页与平台分发](https://www.exiftool.org/)

EXIF 文档区分 DateTimeOriginal、CreateDate（数字化时间）、OffsetTimeOriginal、SubSecTimeOriginal 等字段，说明仅存一个日期会损失来源与精度。

QuickTime 文档明确指出：规范中的整数日期应为 UTC，但部分相机实际上写入本地时间，因此 ExifTool 默认不会对这些值统一假设时区；QuickTimeUTC 选项会改变解释行为。

对本项目的启发：不将所有视频时间强制按 UTC 转换；日期引擎保留原始值、字段、时区与信心，并在跨月冲突时提供解释。ExifTool 作为只读元数据适配器，先不增加原文件写回能力。

## 4. Google Photos Takeout JSON 日期

Google Photos Takeout Helper 的公开日期提取器从匹配素材的 sidecar JSON 读取 `photoTakenTime.timestamp`，按 Unix 秒转换为日期。Takeout JSON 中 `photoTakenTime` 是素材拍摄时间，`creationTime` 描述素材条目的创建时间，可能反映上传或入库时间，不能替代拍摄时间。Helper 仅使用 `photoTakenTime.timestamp`。本项目也只采用该字段，将其解释为 UTC 时间并保留 `+00:00`，作为低置信度待确认来源；原始 EXIF 或明确视频拍摄字段优先。仅接受完整且精确对应文件名的 `.json` / 去扩展名 `.json` sidecar，不尝试 Helper 支持的模糊名称清理策略。扫描侧车限制为不超过 1 MiB，并忽略非法、不稳定或过大的 JSON，避免其导致原媒体扫描失败或读取任意大文件。

Helper 目前的 README 描述 Takeout 包含按目录组织的 JSON 辅助文件，而日期提取代码直接读取 `photoTakenTime.timestamp`。公开代码可核验这种社区兼容方式，但不是 Google 发布的稳定 JSON 模式规范；用户实际导出字段仍需通过真实样本确认。 [Google Photos Takeout Helper README](https://github.com/TheLastGimbus/GooglePhotosTakeoutHelper/blob/master/README.md) [日期提取器](https://github.com/TheLastGimbus/GooglePhotosTakeoutHelper/blob/master/lib/date_extractors/json_extractor.dart)

## 5. Tauri 和 FFmpeg：实现与分发

- [Tauri Sidecar](https://v2.tauri.app/develop/sidecar/)
- [FFmpeg License and Legal Considerations](https://ffmpeg.org/legal.html)

Tauri 文档支持通过 externalBin 分发辅助可执行文件，并对目标平台准备相应二进制。FFmpeg 官方说明默认及可选组件的许可证有区别，实际分发要求取决于构建配置。

对本项目的启发：可采用桌面容器加受控媒体工具的结构，但必须把分平台构建、签名、依赖体积和许可证纳入验证。选择 FFmpeg 不等于 HEVC/HDR 已在两平台 WebView 中可直接播放。

## 6. 调研边界与下一步验证

尝试读取 Immich 的去重和 Live Photo 文档时，站点返回 HTTP 403，候选 GitHub 文档路径返回 404；本方案未把未经读取的 Immich 功能描述作为依据。Tauri 的旧候选路径 `/distribute/sidecar/` 返回 404，已改用可访问的 `/develop/sidecar/`。

公开文档不足以证明以下能力，应使用真实样本和安装包验证：

1. iPhone/Android/微信不同导出链路的日期字段保留情况。
2. HEIC、HEVC、HDR、ICC 色彩与动画在 Windows 和 macOS 的实际预览行为。
3. Live Photo 内容标识与不同来源伴随文件的可靠配对率。
4. 10 万项素材、外接硬盘、断电或断盘后的恢复表现。
5. macOS Intel 的依赖可用性与最终最低系统版本。

研究结果支持的产品取舍是：先实现可解释的日期归档、严格重复去重、关联文件保护和流畅本地浏览，再逐步加入相似筛选与智能能力。
