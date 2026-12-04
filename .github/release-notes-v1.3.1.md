# SoloPDF v1.3.1 — 修复 iOS 15.8 白屏与千页大 PDF 性能优化

SoloPDF **v1.3.1** 是一次聚焦**旧设备兼容性**与**超长 PDF 流畅度**的维护更新，直接回应 App Store 用户反馈的两大痛点。

---

### 1. 修复 iOS 15.8 / iPad mini 4 安装后打开白屏
- **降级构建目标至 Safari 15（`['es2020', 'safari15']`）**：自动转换 `pdfjs-dist@5.x`（主线程与 Web Worker）中的 ES2022 类静态初始化块（`static { ... }`），彻底解决 Safari 15.6 / iOS 15.8 解析期 `SyntaxError` 导致的白屏问题。
- **补齐旧版 WebKit 运行时 Polyfill**：在 `shims.js` 中新增 `Array.prototype.toSorted` / `toReversed` / `toSpliced` 与 `AbortSignal.timeout` / `AbortSignal.any`。

### 2. 千页大 PDF 打开、滚动与翻页性能全面优化
- **按需分段加载**：关闭 `pdf.js` 的 `autoFetch`（`disableAutoFetch: true`），打开 1000+ 页超大 PDF 不再一次性通过 IPC 全量拉取整个文件。
- **消除打开时的千页后台全量扫页**：超过 200 页的大文档不再在打开瞬间并发逐页扫描全部附件与注释，避免堵死 PDF Worker（文档级附件与当前页回形针照常即时可用，手动导入注释仍支持全量扫描）。
- **核心渲染热路径降维与内存回收**：
  - 修复缩放/旋转时 `invalidateRendered` 的 $O(N^2)$ 扫描瓶颈，改为 $O(1)$ 仅处理活跃页。
  - `currentPage()` 与 `visibleRows()` 改为二分查找 $O(\log N)$，`update()` 与单页模式翻页改为 $O(1)$。
  - 离屏页与缩略图释放时立即调用 `page.cleanup()` 回收解码图像与操作列表内存，显著降低 iPad / 桌面端翻阅千页书籍时的内存占用与卡顿。
- **超大目录懒解析**：超过 80 条目录的书籍同步建树，点击目录项时再解析目标位置，消除打开时的大量 Worker 往返阻塞。
