# CHANGELOG

## v1.4.3 — 视觉精度抛光、交互式进度条气泡、筛选批注一键复制与 Mac 展示图焕新

### 视觉与交互体验
- **视觉精度升级（`styles.css`）**：引入 `--shadow-sm` / `--shadow-page` / `--shadow-float` 分层纸面与浮层阴影、`--bg-hover` / `--bg-active` 中性悬停状态、`:focus-visible` 焦点环、标签栏与批注卡片精修、`tabular-nums` 等宽页码对齐
- **交互式进度条气泡 & 一键复制筛选批注**：底部阅读进度条支持拖拽/悬停气泡预览；侧栏批注支持一键将当前筛选结果复制为 Markdown
- **对外门面与 Mac 营销图更新**：同步三语 README 至 v1.4.x（59 MCP 工具 / 317 core 单测），并重新生成 3 张 `2880×1800` Mac App Store 展示图

## v1.4.2 — Kindle 风格底部阅读进度条、原生评分引导与 ASO 多语言优化

### 阅读体验与品质提升
- **Kindle 风格底部阅读进度条**：PDF 视图底部新增 2.5px 纤细可点击进度条（适配 iOS 底部安全区），悬停显示页码与百分比，点击任意位置按比例快速跳页
- **原生应用内评分引导（`SKStoreReviewController`）**：在 Apple 平台接入系统原生评分框（运行时安全保护，兼容 iOS 15.8+ 与 macOS），仅在使用满 2 天且完成 ≥3 次有效批注后每版本轻提示一次
- **App Store 元数据与 ASO 全面优化**：完善 5 语（含 `es-MX`）零重复关键词、副标题与 `UTILITIES` 次分类

## v1.4.1 — Ctrl+滚轮光标锚定缩放与类似 Kindle 的点击翻页（Issue #4 / #5）

### 阅读交互优化
- **Ctrl/Cmd + 滚轮平滑缩放（Resolves #4）**：在 PDF 主视口按住 `Ctrl` / `Cmd` 滚动滚轮（同时兼容触控板双指捏合）即可按指数阻尼平滑缩放（`0.1×`–`8×`），并以鼠标指针位置为锚点修正滚动偏移，缩放时光标指向的内容不跳动
- **单页模式类似 Kindle 点击翻页（Resolves #5）**：在单页模式（`paged`）下，点击/轻点视口左侧 28% 区域翻上一页、右侧 28% 区域翻下一页（桌面端与移动端均支持），自动避让文本选择、链接、表单、绘图模式、智能引用及放大平移状态；触控端保留中间区域双击缩放与左右滑动翻页

## v1.4.0 — Fill & Sign 本地手写签名库、书架直接拍照/图片转 PDF、关于与桌面端检查更新

### Fill & Sign 完整闭环（本地矢量签名库）
- **手写签名板与本地签名库（`✍ 签名`）**：绘图工具栏新增签名工具，支持鼠标 / 触控 / Apple Pencil 流畅手写签名（三色墨水、三档笔触、自定义命名）并保存在本地，提供 SVG 缩略图切换、删除与 `S / M / L` 尺寸挡位
- **单击即放 / 拖拽缩放放置**：选中签名后在 PDF 任意位置单击即放，或按住拖拽自定义大小（带实时矢量预览）；签名存为标准矢量 `ink` 批注，100% 兼容 `.annotations.md` 持久化、一步 `⌘Z` 撤销、橡皮擦与 Copy-out 扁平化导出

### 拍照与图片直接生成 PDF
- **书架一键「📷 拍照/图片转 PDF」**：无需先打开 PDF，在书架页直接调用系统后置文档相机（iOS / iPadOS / Android）或桌面摄像头实时取景连续拍多页，或一次多选 PNG / JPG / WebP / BMP / TIFF 图片，支持缩略图排序、删页与 DPI 设置，离线生成 PDF 并自动打开

### 关于面板与桌面端检查更新（Resolves #3）
- **版本信息与设置入口随手可见**：书架页标题旁新增可点击的版本号徽标（`v1.4.0`）与「⚙ 设置」按钮，设置面板新增「关于与更新」分组（版本号、更新日志、反馈问题与 GitHub 链接）
- **非商店桌面版一键检查更新**：Windows / Linux / macOS DMG 独立版支持手动一键检查 GitHub Releases 最新版本及可选启动静默提醒，发现新版本一键跳转下载（App Store / Google Play 商店版自动隐藏）

## v1.3.2 — 修复 iPad / iPhone 顶部状态栏与标签栏重叠（Issue #2）

### 移动端与 iPad 界面适配
- **修复 iPad / iPhone 顶部状态栏与 UI 左上角重叠（Resolves #2）**：顶部标签栏 `.tabbar` 适配 `env(safe-area-inset-top/left/right)` 安全区，高度动态扩展为 `calc(36px + env(safe-area-inset-top, 0px))`，彻底避开 iPad 左上角日期时间与 iPhone 灵动岛/刘海区域
- **优化窄屏与横屏安全区布局**：标签栏支持横向滚动且不挤压标签与新建按钮；工具栏 `.toolbar` 左右 padding 同步适配 `env(safe-area-inset-left/right)`，防止横屏刘海遮挡两端按钮

## v1.3.1 — 修复 iOS 15.8 白屏与千页大 PDF 打开/翻页卡顿

### 兼容性修复（iOS 15.8 / iPad mini 4）
- **彻底修复 iOS 15.8（Safari 15.6）安装后打开白屏**：将 Vite 构建目标调整为 `['es2020', 'safari15']`，自动降级 `pdfjs-dist@5.x` 主包与 Worker 中的 ES2022 类静态初始化块（`static { ... }`），消除旧版 WKWebView 解析期 `SyntaxError`
- **补齐旧版 Safari 运行时 Polyfill**：在 `shims.js`（同时注入主线程与 Worker）新增 `Array.prototype.toSorted` / `toReversed` / `toSpliced` 与 `AbortSignal.timeout` / `AbortSignal.any`

### 千页大 PDF 性能与内存优化
- **真正按需分段加载（`disableAutoFetch: true`）**：打开 1000+ 页大 PDF 不再经 Tauri IPC 自动全量拉取整个文件，首屏秒开
- **停止打开时的千页后台全量扫页**：超过 200 页的大文档跳过打开时的后台逐页附件/注释全量扫描（文档级 `/EmbeddedFiles` 照常即时列出，页内回形针按需呈现，用户主动导入注释仍支持全量扫描）
- **渲染器热路径降维与内存回收**：消除缩放/旋转时的 $O(N^2)$ `invalidateRendered` 扫描、`currentPage()` / `visibleRows()` 改为二分查找 $O(\log N)$、`update()` 与单页翻页（`swapPagedRow`）改为 $O(1)$、`buildSlots()` 改用 `DocumentFragment` 批量挂载、离屏页释放时调用 `page.cleanup()` 回收 pdf.js 图像与操作列表内存
- **超大目录懒解析与缩略图内存回收**：目录超过 80 条时同步建树、点击时懒解析目标页，缩略图渲染后立即 `page.cleanup()`

## v1.3.0 — 跨论文局部 RAG 问答、多论文对比矩阵、Fill & Sign 填表、全局命令面板与正则批量高亮

### 学术工作台升级（合集 · 跨论文 RAG · 对比矩阵）
- **书架合集（Collections）与多选批量操作**：书架新增 `📁` 合集筛选与学术列表多选勾选，支持批量将论文加入自定义合集
- **跨论文局部 BM25 RAG 问答（`retrieveMultiDoc` / `askMultiDocuments`）**：在学术书架勾选多篇 PDF 一键发起跨论文问答，基于统一本地 BM25 索引（含单篇上限控制保证多篇覆盖）流式生成带 `[CiteKey, p.N]` 可点击引用的综合回答，点击引用芯片直接打开对应论文并精准跳页
- **离线多论文对比矩阵导出（`buildComparisonMatrix`）**：勾选 2 篇以上论文一键生成「论文 / 年份与期刊 / 研究问题 / 核心方法 / 实验结论 / 局限与启发」Markdown 对比表格（自动聚合元数据与 `.annotations.md` 精读笔记，附 `solopdf://` 原文深链，全程离线）

### 非交互表格填表（Fill & Sign）
- **白框遮盖（Whiteout）**：绘图工具栏新增 `▯` 白框遮盖（无边框纯白不透明填充矩形），轻松遮盖扫描件或扁平表单中的错字与旧内容，兼容 `.annotations.md` 持久化与 Copy-out 扁平化导出
- **快捷勾选符（`✓` / `✗`）**：新增单击即放的 `✓` 与 `✗` 填表符号，解决非 AcroForm 扫描表单无法直接勾选的痛点

### 阅读效率、检索与右键菜单
- **全局命令面板（`⌘K` / `Ctrl+K`）**：统一模糊检索「打开的标签页 / 常用操作与文档工具 / 当前文档目录与书签 / 书架论文」（保留 `⌘⇧K` 快搜引用）
- **正则搜索与一键全部高亮**：文档内搜索新增 `.*` 正则表达式开关（PDF 与电子书均支持），并在 PDF 视图新增「全部高亮」按钮——整批命中原子写入 `.annotations.md`，一步 `⌘Z` 即可全部撤销
- **桌面端选中文本右键菜单（Issue #1）**：支持一键复制、**复制为 Markdown 引用（含 `solopdf://` 页码深链）**、高亮、查词、翻译、AI 解释，以及 **使用 Google / Google Scholar / 百度搜索**

### CLI & MCP 同步
- 新增 CLI 子命令：`solopdf retrieve-multi <dir-or-pdfs...> --query "..."` 与 `solopdf compare-matrix <dir-or-pdfs...> [--out matrix.md]`
- 新增 MCP 只读工具：`solopdf_retrieve_multi`、`solopdf_compare_matrix`（MCP 工具总数扩展至 `59` 个）

## v1.2.0 — 轻量学术文献管理闭环、引文穿透、图表钉住分屏与全平台原生打印

### 轻量学术文献管理（Paperlib / JabRef / Sioyek 级本地体验）
- **学术书架表格视图与阅读状态**：书架支持「封面网格 ⊞ / 学术列表 ☰」自由切换，展示论文标题、作者、年份、期刊/会议、DOI 与标签；支持点击状态胶囊循环切换 `未读 / 在读 / 已精读`，按标题、作者、年份、DOI、arXiv、CiteKey、标签检索，并按年份或作者排序
- **一键批量提取文献元数据 & DOI/arXiv 联网补全**：打开 PDF 后台自动缓存元数据，书架支持一键批量扫描未索引 PDF（仅读 XMP/Info + 前 2 页，可随时取消）；行内元数据编辑弹窗支持按 DOI / arXiv 手动联网从 CrossRef / DataCite 补全并与 `CitePanel` 双向同步
- **整库 `.bib` 导出/导入与全局快搜引用 (`⌘⇧K`)**：新增 `exportBibtexLibrary()`（自动去重 citeKey）与零依赖 `parseBibtex()` 解析器，支持书架一键导出 `references.bib`、导入 `.bib` 按 DOI / arXiv / 标题自动关联本地 PDF；任意界面按 `⌘⇧K`（Windows/Linux `Ctrl+Shift+K`）唤出快搜引用浮窗，一键复制 `\cite{key}` / `[@key]` / BibTeX / APA / GB/T 7714 或直接打开论文
- **文内引文穿透 & 图表钉到分屏**：悬停/点击文中 `[12]` 参考文献预览时，自动匹配本地书架是否已收藏该论文，命中直接一键「打开」或「并排对照」；桌面端预览任意 Figure / Table / Equation 时支持点 `◫` 一键钉到同文档分屏对照阅读
- **论文精读卡片模板**：批注侧边栏新增「📝 精读卡」，一键插入结构化精读模板（研究问题 / 核心方法 / 实验结论 / 局限与启发）到 `.annotations.md`

### 移动端与全平台体验
- **全平台原生矢量 PDF 打印**：补齐 Android `PrintManager` + `PrintDocumentAdapter` 原生矢量打印并开放 iOS AirPrint 按钮，工具栏 `🖨` 现已全平台可用
- **移动端双指捏合缩放 & 双击缩放**：PDF 视图支持双指实时捏合缩放与双击在适合宽度和 `1.65×` 间快速切换
- **CLI & MCP 同步**：新增 `solopdf export-bib <dir-or-pdfs...> [--out references.bib]` 与 MCP 只读工具 `solopdf_export_bib`

## v1.1.2 — macOS 原生 PDFKit 矢量打印、原生菜单栏与打印排版修复

### 新增与修复
- **macOS / iOS 原生矢量 PDF 打印（`print_shim.m` / `print_pdf`）**：macOS 改为调用系统 `PDFKit`（`PDFDocument.printOperationForPrintInfo:scalingMode:kPDFPrintPageScaleToFit autoRotate:YES`），iOS 接入 `UIPrintInteractionController`（AirPrint），彻底消除旧版 WebView 截图打印因非阻塞弹窗提前清理 `.print-overlay` 导致的界面错位与模糊问题
- **macOS 原生顶部菜单栏**：补齐 `File`（Open… `⌘O`、Close Tab `⌘W`、Print… `⌘P`）、`Edit`（含 Find… `⌘F`）、`View`（Zoom In/Out/Fit Width/Fullscreen）与 `Settings…` (`⌘,`) 原生菜单项并转发至前端
- **修复 WebView 打印兜底排版**：`@media print` 改为隐藏 `#app` 并重置 `html/body` 高度与溢出，单页图片限制 `max-height: 99.5vh` 等比居中且消除末尾空白页；`printViaOverlay` 改为监听 `afterprint`（加 60s 兜底）延迟清理，避免 Windows/Linux 打印预览未完成时被提前销毁

## v1.1.1 — 修复移动端/单页模式翻页、页码同步与布局切换

### 修复与体验优化
- **修复单页模式（`paged`）无法切换页面与页码显示错误**：`PdfViewerController.scrollToPage()` 在单页模式切换行后不再依赖可能不触发的 `scroll` 事件，直接调用 `settle()` 渲染目标页并同步 `currentPage`，根治 Android / iOS（默认单页模式）及桌面单页模式下点工具栏 `‹`/`›` 卡页、恢复阅读进度白屏、快捷键与跳转页码不同步等问题
- **补齐 PDF 单页模式触摸左右滑动翻页**：支持单指左滑下一页 / 右滑上一页，自动避让多指缩放、文本选中、表单控件以及放大后的水平平移（滑到边缘再继续滑动才翻页），并在滑动时取消链接长按预览防误触
- **修复工具栏翻页按钮与移动端页码输入**：`‹`/`›` 按钮改走 `turnPage()`（同时修复双页对开模式下点 `›` 无法前进的问题）；页码输入框为普通数字文档启用 `inputmode="numeric"` 与 `enterkeyhint="go"`
- **修复设置面板切换布局/双页不生效**：在 `App.vue` 补齐对 `scrollMode`、`spread`、`coverAlone` 的响应式监听，在设置中切换连续滚动 / 单页翻页 / 双页对开立即同步到所有已打开标签页与分屏视口
- **Android 合规与分发准备**：升级 Google Play Billing Client 至 `8.0.0`，补齐 MIT License、多语言 README、Glama Dockerfile、MCP Registry 与 WinGet 清单

## v1.1.0 — 扫描件精修闭环（自动纠偏 + Sauvola 二值化）、视觉级叠印/闪烁对比、公式转 LaTeX、跨文档 `#标签` 专题综述、多文件批量流水线与 Stirling 套件

在 v1.0.0 基础上一次性补齐 **Stirling-PDF 全栈能力** 与 **四大深度方向（A/B/C/D）**，全量基于纯 Rust（`lopdf` + `image`）与 `@solopdf/core` 零外部依赖原生实现（严格遵循 Copy-out 铁律，UI / CLI / MCP 四端同步贯通）：

### 方向 A：扫描件精修闭环 Phase 2（Scan Mastery Phase 2）
- **扫描件自动纠偏与黑边清理（`deskew` / Auto-Deskew）**：通过 `[-max_angle, +max_angle]` 水平投影轮廓方差最大化（`0.5°` 粗搜 + `0.1°` 精搜）自动检测每页扫描图像倾斜角，使用双线性插值旋转扶正，并自动清除四周扫描仪阴影黑边（`clean_borders`）
- **Sauvola 局部自适应黑白二值化（`binarize`）**：基于二维积分图（`sum` 与 `sq_sum`）实现 $O(1)$ 窗口均值与标准差局部自适应阈值算法，彻底消除手机拍照阴影与光照不均，输出高对比度锐利黑白文档（`DeviceGray`）
- **双页扫描件中缝切分（`split-2up` / De-nup）**：将左右合扫（`vertical`）或上下合扫（`horizontal`）的双联页沿中缝无损切分为两张独立单页（深拷贝页面并通过 `/CropBox` + `/MediaBox` 精确限定半幅视口，零重编码损耗）；支持**仅切分宽幅跨页**（`onlyWide`）、**从右到左页序**（`rtl`，适配古籍竖排与日漫）以及**中缝重叠留白**（`overlap pt`）
- **多页拼接为单张连续长页（`single-page` / Single Large Page）**：将整份或多页 PDF 从上到下垂直拼接为单张超长连续矢量页（封装为 `/Form XObject` 保持全部矢量文字与图形不栅格化）
- **空白页智能检测与剔除（`detect-blank` / `remove-blank`）**：同时检测无绘制指令的空矢量流页面与扫描件内嵌图像墨迹占比（非白像素比例低于阈值 `threshold`）
- **PDF 矢量信纸/底图叠印（`overlay` / Overlay PDF）**：将另一份 PDF 作为背景底图/企业信头（`under=true`）或前景套印/骑缝章（`under=false`）等比居中矢量叠加到目标文档各页

### 方向 B：视觉级页面对比（Visual Page Comparison — Overlay & Blink Diff）
- **像素级红/青叠印差分（`computeVisualDiff` / Red-Cyan Anaglyph Overlay）**：针对无文字层的扫描合同、CAD 工程图纸、公章位置与排版微调，逐像素比对两页渲染结果（红色标识旧版独有墨迹、青色标识新版新增墨迹、中性灰保留未变区域，或切换为暖红高亮着色模式 `tint`）
- **16×16 网格连通域变动热点聚类（`hotspots`）与差异率（`Δ X.XX%`）**：自动框选所有视觉变动区域并统计像素差异百分比
- **闪烁切换对比（Blink Compare A ↔ B）**：在文档对比面板一键开启视觉对比弹窗，支持 650ms 自动交替闪烁旧版/新版页面，肉眼瞬间捕捉细微位移

### 方向 C：学术阅读与 SoloMD 深度互操作（Math Snip → LaTeX & Cross-PDF Topic Digest）
- **框选公式转 LaTeX（`extract-math` / `extractLatexFromItems`）**：在区域框选工具栏新增 `∑ 复制公式 ($LaTeX$)` 与 `$$ 复制行间公式 ($$)`，基于基线偏移与字号几何关系自动还原上下标（`x^{2n}`、`a_{ij}`）、双行分式（`\frac{num}{den}`）、根号（`\sqrt{...}`）及全套希腊字母/微积分/集合论符号
- **跨文档 `#标签` 专题综述导出（`export-digest` / `buildTopicDigest`）**：聚合多个已打开 PDF 或整个文献文件夹的 `.annotations.md` 伴生批注，按 `#标签`（如 `#方法`、`#实验`、`#局限性`）或按文档分组，自动生成含目录（TOC）、原文摘录、个人笔记、框选截图与 `solopdf://` 页码深链的 Markdown 文献综述，无缝用 SoloMD 打开研读

### 方向 D：自动化流水线、多文件批量队列、智能重命名与附件管理（Workflow & Batch Suite）
- **内存级多步串联引擎（`pipeline` / `run_pipeline`）**：支持把**移除空白页、自动纠偏、Sauvola 二值化、双页中缝切分、裁切白边、页面旋转、转灰度与底色漂白、统一页面尺寸、N-up 拼版、小册子折页、单张连续长页、添加水印、添加页码、扁平化、清理元数据、压缩体积、密码加密**等 17 种原子操作自由组合，在内存中一次性流转执行，内置「扫描件整理」「高清黑白扫描」「保密外发」「打印讲义」「归档瘦身」5 大预设
- **多文件批量流水线队列（`batch-pipeline` / `pdf_batch_pipeline`）**：支持一次性选择多个 PDF 文件，批量执行当前配置的流水线步骤并输出到指定目录（源文件永不修改）
- **智能 PDF 重命名（`auto-rename` / `suggestPdfFilename`）**：从 XMP、Info 字典与前几页标题排版中提取标题、第一作者、年份与 DOI，按命名模板生成规范文件名
- **文档级内嵌附件读写管理（`attachments-list` / `attachments-add` / `attachments-remove`）**：补齐 PDF `/Names -> /EmbeddedFiles` 名称树写入与剥离能力
- **CI 现代化**：GitHub Actions 全面升级至 Node 24 运行时（`FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` + `actions/setup-java@v5`）

## v1.0.0 — 目录智能生成、拼版印前套件、框选提表与闪卡、图章与比例尺测量、数字证书验签、支持者徽章

SoloPDF 正式发布 **v1.0.0 里程碑版本**（严格遵循 Copy-out 铁律，桌面/移动 UI、CLI、MCP 四端同步贯通）：

### 目录书签（Outlines）编辑与智能生成
- **目录树可视化编辑**：在文档工具新增「目录（Outlines）」面板，支持增删改目录项、调整目标页码、上下移动及缩进/反缩进调整父子层级，生成含标准 `/Outlines` 字典的新 PDF
- **一键智能生成目录**：支持按正文字号梯度（H1–H3）或中英文章节正则（`第X章/节`、`Chapter N`、`1.1` 及自定义正则）自动提取标题并构建多级目录树

### 拼版印刷与页面标准化（Print & Layout Suite）
- **N-up 多页合一拼版（`nup`）**：支持每张纸排 `2`、`4`（2×2）、`6`、`9`（3×3）、`16`（4×4）页（将源页面封装为 `/XObject /Subtype /Form` 保持矢量清晰度，可选方向、边距、间距与单元格细边框）
- **小册子骑马钉拼版（`booklet`）**：自动补齐 4 的倍数页并按骑马钉对折页序首尾配对重排为双联横向拼版
- **PDF 转灰度与扫描底色漂白（`grayscale`）**：将内容流 RGB/CMYK 色彩指令与内嵌图片转为 `DeviceGray`，可选开启扫描件高亮度背景漂白以消除手机拍照阴影
- **统一页面尺寸（`resize`）**：将尺寸不一的页面统一等比缩放并居中到标准 `A4`、`A3`、`Letter`、`Legal`，自动同步页面注释坐标

### 学术阅读与闪卡增强
- **框选提取表格（Table Snip → Markdown / CSV）**：在区域框选模式下一键将选中区域的文字按坐标聚类还原为 Markdown 表格复制到剪贴板，或直接导出 CSV
- **一键导出复习闪卡（Anki / Obsidian SR）**：支持在侧栏批注与批注导出面板将当前批注（支持 `#tag`/颜色/类型筛选、完形填空 `{{c1::...}}`、框选截图与 `solopdf://` 深链）导出为 Anki `.tsv` 或 Obsidian Spaced Repetition `.md`

### 审阅图章与比例尺测量
- **标准与动态矢量图章（Stamps）**：内置 8 款四语言矢量印章（`已批准`、`机密`、`草稿`、`最终版`、`已审阅`、`作废`、`紧急`、`仅供参考`），支持附加审阅人署名与日期生成高清印章
- **比例尺测量（Measure）**：选中直线、箭头或矩形标注时实时显示物理距离、周长与面积（支持 `mm`/`cm`/`m`/`in`/`pt` 切换及自定义比例尺标定）

### 数字证书签名与验签（X.509 / PKCS#7）
- **数字签名验签（`verify-signatures`）**：解析 PDF `/FT /Sig` 签名域与 ASN.1 DER CMS `SignedData`，提取签名人证书信息并校验 `/ByteRange` 覆盖范围与 SHA-256 消息摘要，明确区分「签名有效」与「签名后被篡改」
- **数字证书签署（`cert-sign`）**：支持填写签名人、原因、位置及可选 `.p12`/`.pfx` 证书生成带可视化印章外观与标准 CMS 签名的新 PDF

### 支持者徽章与内购赞助（Tip Jar）
- **三档自愿一次性打赏与「✨ 支持者」徽章**：对标 SoloMD 新增 `app.solopdf.tip.coffee` / `meal` / `feast` 三档自愿内购（Apple StoreKit + iCloud KV 同步 / Google Play Billing / 桌面赞助页），点亮专属「✨ 支持者」徽章；核心功能 100% 永久免费
- **Android 15+ 16 KB 页面对齐**：Android 原生库统一启用 `-Wl,-z,max-page-size=16384`，全面满足 Google Play Console 最新上架要求

## v0.9.0 — 水印、页码与 Bates、永久裁切、书签拆分、无损原图提取、结构化 Markdown、真脱敏与扁平化

对照 iLovePDF 等高频本地文档处理需求，补齐 10 项全离线文档工具（严格遵循 Copy-out 铁律，源文件永不修改，桌面/移动 UI、CLI、MCP 四端同步贯通）：

### 编辑与烙印
- **添加水印（Watermark PDF）**：支持文字水印（内置中文/CJK 编码，支持字号、颜色、不透明度、旋转角度、九宫格位置、满页平铺 `tile`、置于正文下方 `under`）与 PNG 图片水印（含 Alpha 透明通道 SMask、缩放比例），可指定页码范围
- **页码与 Bates 编号（Page Numbers）**：支持 `{n}`、`{n} / {total}`、`第 {n} 页` 及 Bates 编号格式（如 `DOC-{n:06}`）；支持 6 个标准位置及书籍装订奇偶页外侧对齐（`bottom-outside` / `top-outside`）

### 页面与拆分增强
- **永久裁切页面（Crop PDF）**：同时更新 `/CropBox` 与 `/MediaBox`；支持**一键自动检测全书白边**（文字层边界 + 扫描件画布像素墨迹边界兜底）并自动填入安全裁切边距，支持奇偶页独立边距（对称装订线）
- **插入空白页 & 复制页面**：在页面管理网格中一键在当前选中页后插入同尺寸空白页（`0` 占位）或复制选中页（深拷贝节点，避免 `/Kids` 字典别名冲突）
- **按书签章节拆分 & 按份数均分（Split+）**：自动解析一级 / 二级 PDF 目录书签，按章节页码区间批量拆分为独立 PDF（可选包含首页至第一章前的前言）；新增按固定份数均匀拆分

### 转换与提取
- **无损提取内嵌原图（Extract Embedded Images）**：从 PDF `/XObject` 直接无损提取原始图片（DCTDecode 直出 `.jpg`、Flate RGB/Gray + `/SMask` 合成 `.png`），支持最小边长像素过滤排除小图标
- **原生 PDF 转结构化 Markdown（PDF → MD）**：结合目录书签与字号梯度识别多级标题（`#`–`######`），保留项目符号/编号列表，自动检测对齐的多列单元格并还原为标准 Markdown 表格（`| A | B |`）

### 安全与隐私
- **密文涂黑真脱敏（Redact PDF）**：内置手机号、邮箱、二代身份证号、银行卡号、IPv4 正则预设及自定义敏感词/正则扫描；从 PDF 底层内容流中**彻底剔除命中的 `Tj`/`TJ` 文字指令**并绘制不透明黑框 + 抹除文档元数据，不可逆、不可复制
- **隐私与元数据清理（Sanitize PDF）**：一键抹除 `/Info`、`/Metadata`（XMP）、`/PieceInfo`、JavaScript 脚本与自动动作（`/OpenAction` / `/AA` / `/JS`），可选同时移除所有注释、内嵌附件与交互式表单
- **扁平化 PDF（Flatten PDF）**：将批注、签名与表单外观流（`/AP /N`）烘焙固化到页面正文内容流中并移除可编辑控件，防止二次修改

## v0.8.0 — 导入别人的批注、比较两版文档、FB2 / TIFF、问 AI

### 导入其他应用的注释
- 打开含 Acrobat / 预览 / PDF Expert / Zotero 等留下注释的 PDF 时提示「导入到笔记」：
  高亮、下划线、删除线、波浪线、便签（含回复）、文本框、手绘、矩形、椭圆、直线/箭头
  全部转成 SoloPDF 批注写进伴生 Markdown（作者、日期、原文摘录保留），PDF 本身不改
- 导入后原注释不再由 pdf.js 重复绘制；整次导入一步 ⌘Z 撤销；重复导入不会重复
- CLI `import-annotations [--dry-run]`；MCP `solopdf_pdf_annotations` / `solopdf_import_annotations`（写门控）

### 附件与图层
- 「附件」侧栏：文档级附件 + 页面回形针；PDF/EPUB/图片直接在新标签打开，其他交给系统，
  可执行文件只能另存
- 「图层」侧栏（OCG）：开关图层，遵守单选组与锁定；分屏、缩略图、打印都跟随；按文档记忆
- CLI `attachments [--extract dir]` / `layers`；MCP `solopdf_attachments` / `solopdf_layers` /
  `solopdf_extract_attachment`（写门控）

### 两文档并排 + 文档比较
- 分屏右侧可以放另一份已打开的文档（视图菜单 / 标签右键 / 把标签拖到右半边），可同步滚动
- 比较两版 PDF：按页对齐（插页、删页不会让后面全错位），逐词（中文逐字）标出新增/删除/修改，
  侧栏「差异」列表可上一处/下一处；无文字层的页单独提示先 OCR
- CLI `compare a.pdf b.pdf [--json]`；MCP `solopdf_compare`

### 阅读辅助与引用
- 阅读标尺（行聚焦，L 开关）：只亮当前 1/3/5 行，↑↓ / j/k 按分栏顺序逐行走，到页尾翻页；
  PDF（含分屏）与图书模式都可用，手机上拖把手
- 放大镜（桌面）：按住 Z 悬停，2–4× 高清重渲染
- 复制引用：识别标题/作者/年份/DOI/arXiv，复制 BibTeX / APA / GB/T 7714；
  「获取精确元数据」才联网查 doi.org
- CLI `cite`；MCP `solopdf_cite`

### 新格式
- **FB2（FictionBook）**：.fb2 / .fbz / .fb2.zip，走 EPUB 同一个图书视图——
  章节目录（嵌套 section）、内嵌 base64 图片、诗歌/题记/表格/脚注、封面进书架；
  按 XML 声明识别编码（windows-1251 / KOI8-R / UTF-16），声明与实际不符时自动回退。
  高亮/批注/进度/朗读与 EPUB 一致
- **TIFF / 多页 TIFF**：CCITT G3/G4 传真、LZW、PackBits、Deflate、JPEG；
  走漫画/DjVu 的图片页视图，支持翻页、旋转，桌面版可对当前页做本地 OCR
- 图片页视图（漫画 / DjVu / TIFF）新增**缩放**（底栏 − / + 、⌘+滚轮或触控板捏合、
  键盘 + − 0），放大后可拖动平移
- **图书内搜索**：EPUB / MOBI / FB2 右上角 🔍（或 ⌘F），按章节列出结果，点击跳到
  该处并标出匹配
- CLI / MCP：`info` 支持 FB2 与 TIFF，`extract-text` 支持 FB2，`to-images` 支持 TIFF，
  `search` 会搜文件夹里的 FB2

### 修复
- 漫画/DjVu 单页且旋转 90° 时图片被压成方形加黑边
- CLI `search` 遇到加密 PDF 不再整体退出
- MCP / CLI / 浏览器调试模式的伴生文件命名与应用一致（`书名.annotations.md`）
- 打开「文档信息与引用」等对话框时，Esc 可关闭，阅读快捷键（L、j/k、⌘Z…）不再在背后触发

### 问 AI（默认关闭，自带服务）
- 右侧面板（手机为底部抽屉，⌘J）：总结全文、总结本页/本章、自由提问；选区浮条加「AI 解释」
- 本地检索：按页切块，BM25 排序（中日韩按双字切分），只把 top-k 相关段落连同页码发给模型；
  回答里的 [p.N] 渲染成可点的页码，跳转走前进/后退历史
- 长文档摘要 map-reduce，受「摘要预算」约束，带进度和停止；支持 SSE 流式；
  连不上 / 密钥错误 / 没有该模型分别给出明确提示
- 「存为笔记」把回答作为便签批注写进伴生 Markdown，可 ⌘Z 撤销
- 隐私：默认关闭；任何端点首次使用前明确提示文字将发往哪里（本机 / 联网）；
  本机 Ollama / LM Studio 无需密钥；桌面端经 Rust 发请求（与翻译同一路径）
- PDF、EPUB、MOBI、TXT 都能用；CLI `ask` / `summarize` / `retrieve`，MCP `solopdf_retrieve`
- 修复：图书视图在侧边面板展开/收起时不重新排版（只跟窗口尺寸变化）

## v0.7.1 — 0.7 的第一个公开版本

功能与 v0.7.0 相同。v0.7.0 打了 tag 但没有发出 GitHub Release（发布说明漏写），
这一版把它发出来，并带上发布过程中修掉的构建问题：

- 老版本 Xcode（CI 的 macOS 机器）编译翻译模块时不再失败，退回「翻译不可用」
- iOS 上翻译模块的链接问题（compiler-rt 归档、Translation / SwiftUI 弱链接）
- 页码框认全角输入（中文输入法下打的「＃３」「２」）
- 工具栏挤的时候按钮文字不再折成两行

## v0.7.0 — 链接、手绘、撤销、分屏、翻译

对照主流阅读器（Acrobat / PDF Expert / Zotero / Sioyek / Okular / 福昕）补上的一批：

### 导航
- **PDF 里的链接能点了**：以前链接层只在带表单的页面渲染，而且接的是空实现，
  所有超链接都点不动。现在每页都有：内部链接落到 /XYZ 的精确坐标（不只是页顶），
  外链走系统浏览器
- **前进 / 后退**：链接、目录、搜索结果、输入页码、书签都会记下原位置；
  ⌥← / ⌥→、Mac 上 ⌘[ / ⌘]、鼠标侧键，工具栏出现 ↩ ↪，手机上是底部「返回」胶囊
- **悬停预览**：鼠标停在内部链接上（触屏长按）弹出目标区域；没有链接的 PDF 也能
  识别 Figure 3 / Table 2 / Eq. (4) / [12] / 图 3 / 表 2，预览图、表、公式和参考文献
- **印刷页码**：页码框显示书上印的页码（xii、A-3），后面跟物理页；输入标签或
  页序号都行，`#35` 强制按物理页。伴生文件仍记物理页

### 阅读
- **一键旋转**：PDF 工具栏和漫画/DjVu 底栏加了旋转按钮
- **全屏阅读**（F11 / ⌃⌘F）和**演示模式**（F5 / ⌘⇧P）：黑底单页、方向键/点击/滑动翻页，
  Esc 回到原位置
- **纸张颜色**：白 / 米黄 / 护眼绿 / 浅灰，正片叠底，文字像素不变；深色反色时暂停
- **分屏**（⌘\）：同一份文档左右或上下两个视口，各自滚动缩放，批注两边同步；
  窄屏不提供

### 标注
- **手绘笔 / 橡皮 / 文本框 / 矩形 / 椭圆 / 直线 / 箭头**：存在 PDF 坐标里，旋转裁边都跟着走；
  伴生文件里附 PNG 图；导出带标注 PDF 时写成标准 Ink / FreeText / Square / Circle / Line 注释
- **撤销 / 重做**（⌘Z / ⇧⌘Z，其他系统 Ctrl+Z / Ctrl+Y）：PDF 和图书模式都能用，
  按锚点 id 改伴生文件，不整文件重写；外部改过伴生文件会清空撤销记录并提示
- **选区翻译**：macOS 15+/iOS 18+ 用系统本机翻译（不联网）；其他平台可在设置里
  自配 DeepL 或 OpenAI 兼容接口（默认关闭）；译文可一键存成高亮笔记

### CLI / MCP
- `solopdf links`、`solopdf translate`，`info` 输出印刷页码；MCP 对应新增
  `solopdf_links`、`solopdf_translate`，`solopdf_info` 带 pageLabels
- 找原生程序时取 release / debug 里较新的那个
- CLI 提取非嵌入中文字体的文字不再为空（cMap 没按 packed 方式加载）

### 修复
- 文字层对不上字形（pdf.js 5 下缺 `textLayer` 类），选区和高亮框位置偏
- 侧栏点书签不跳转
- 图书模式删除批注后高亮不消失

### 已知限制
- 真机（iPad + Apple Pencil、Android、Windows/Linux 桌面）尚未实测：触控笔防误触、
  窗口级全屏、非 Apple 平台的翻译都只在代码和浏览器里验证过
- macOS 15–25 上翻译会短暂弹出一个小窗（系统 API 限制，26+ 无此问题）
- 演示模式不显示批注，也不做深色反色

## v0.6.1 — 补上标题栏那块空

功能清单与 v0.6.0 相同，这一版只修问题。

- **标题栏左侧 70px 留白（Windows / Linux）**：`.tabbar-macpad` 是给 macOS
  红绿灯让位的占位块（窗口用 `titleBarStyle: Overlay`，不留位置会压住第一个
  标签页），但一直无条件渲染，其他平台那里什么都没有，就成了一块白留的空。
  现在按 `isMacDesktop()` 门控。
- **Android 恢复发布且已签名**：没有签名密钥时 CI 会静默退回 debug 构建
  （998 MB、四 ABI、带 debuginfo），v0.6.0 一度把它当下载发了出去。现在
  签名链路接通，拿不到密钥就让构建失败，不再降级。
- **iOS 最低系统版本 14.0 → 15.0**：Xcode 27 拒绝构建 14.0 目标，硬失败
  而非警告，没有"继续支持 14.0"这个选项。
- **发布前架构断言**：NSIS 解包验内部可执行文件、MSI 读 Template、deb 读
  control 的 Architecture、AppImage 验 ELF，任一不符就不发布。
- **Release 标题与正文由 tag 推导**：原先写死在 workflow 里，容易在下个版本
  发出上个版本的说明。

## v0.6.0 — 从"能读 PDF"到"读完并且用起来"

这一版把 SoloPDF 和主流阅读器逐项对比后缺的东西补齐了，同时没有动
"高亮即笔记"这条主线——所有新标注一样落进 `.annotations.md`。

### 阅读

- **旋转**：整档或单页，随文档记住
- **版式**：单页 / 双页对开（可让封面单独成页）× 连续滚动 / 单屏翻页
- **裁边**：自动检测白边（采样若干页取最保守值）+ 四边手动微调；
  只影响显示，不改文件。移动端读双栏论文的关键
- **自动滚动**（PDF 与图书模式都有）与**阅读时屏幕常亮**
- **朗读**：系统语音，按句朗读、跟随高亮、自动翻页；引擎拒绝时会说明原因，
  而不是静默跑完整本书
- **书签**：⌘D 或工具栏 ☆，侧栏成组管理

### 标注

- 新类型：**下划线 / 删除线 / 波浪线 / 便签图钉 / 框选截图**
- 截图存进 `<文档名>.annotations.assets/`，伴生 MD 里用 `![](…)` 引用——
  SoloMD、GitHub、任何 Markdown 阅读器都直接显示图
- **导出带标准 PDF 注释的副本**：Preview / Acrobat / 福昕终于也能看到你的高亮
  （原文件永不修改）
- 侧栏支持按类型 / 颜色 / `#标签` / 关键词筛选，按页码或时间排序

### 文档工具（全部写新文件，源文件只读）

- 页面管理：旋转 / 删除 / 提取 / 重排
- 合并、拆分（按范围或每 N 页）
- PDF → 图片、图片 → PDF、压缩（重采样内嵌图片）
- 手写签名与日期戳，在页面预览上拖放定位
- 设置 / 移除打开密码（AES-256；移除需要知道密码，本程序不做破解）

### 找东西

- **书架**取代欢迎页：封面网格、阅读进度、收藏、标签、排序；
  桌面可添加文件夹扫描，手机上书架本身就是文件管理器
- **全库搜索**：先搜伴生批注（即时），再搜正文（按需建索引，可中断）
- **离线词典**：内置 CC-CEDICT 12 万词条（4MB，gzip 分片按需加载），
  中文按最长前缀匹配；macOS/iOS 可直接唤起系统词典
- **阅读统计**：时长、连续天数、每本进度——只存本机，可导出/清空

### 新格式

- **MOBI / AZW3（KF8）**：自研解析器，处理了 trailing-entry 与 KF8 边界
- **CBZ / CBR 漫画**：专用阅读器，单页/双页、日漫右起翻页、按需解码
- **DjVu**：pure-Rust 解码（djvu-rs，MIT——参考实现 DjVuLibre 是 GPL，
  上不了 App Store）

### 平台

- **Android**：新增工程、构建脚本与 CI；`content://` URI 通过 JNI
  读进应用自己的目录，open-with 与 `solopdf://` 深链都可用
- **iOS 修复**：文件选择器与"用 SoloPDF 打开"给的都是临时路径，
  重启即失效——现在一律导入到应用自己的 Library 目录，按内容哈希去重，
  阅读进度与批注跟着走
- 移动端与桌面端分别设计：手机上面板走底部 sheet、44pt 触控目标、
  快捷键提示自动隐藏；桌面保留键盘优先与多选拖拽

### 工程

- `solopdf-doc` 原生驱动 + CLI 新子命令（annotate / to-images / search /
  dict / doc …），MCP 新增 6 个工具（其中 4 个写门控）
- 修掉一个隐蔽坑：pdf.js 会用**它自己解析到的** `@napi-rs/canvas` 打
  Path2D 补丁，pnpm 下与本包依赖不是同一份原生模块，任何带字体的页面
  都会在 `paintChar` 崩掉——看起来像 PDF 损坏。CLI 与 MCP 现在都从
  pdf.js 的解析根取 canvas
- `scripts/check-i18n.mjs`：四语言键完整性 + 占位符一致性，进 CI
- 13 项 pdfops Rust 测试 + 3 项 DjVu 测试 + core 单测，全部进 CI

### 已知限制

- CBR 只在真实 RAR 归档上做了 API 级验证（本机没有 RAR 打包器可造样本）
- MOBI 的 HUFF/CDIC 压缩与 DRM 文件不支持，会明确提示而不是显示乱码
- Android release 包需要你自己的 keystore；Play Console 账号也需你注册
- **iOS 最低系统版本提到 15.0**：Xcode 27 已经拒绝构建 14.0 目标（"the range of
  supported deployment target versions is 15.0 to 27.0.x"），不是警告而是硬失败，
  所以这是被工具链推着走的，不是主动取舍
