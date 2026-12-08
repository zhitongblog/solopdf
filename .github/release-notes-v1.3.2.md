# SoloPDF v1.3.2 — 修复 iPad / iPhone 顶部状态栏与标签栏重叠

SoloPDF **v1.3.2** 是一次面向 iPad / iPhone 体验的快速修复版本：

- **修复 iPad / iPhone 顶部状态栏重叠（Resolves #2）**：顶部标签栏 `.tabbar` 完整适配 `env(safe-area-inset-top/left/right)` 安全区，打开 PDF 后标签页不再与 iPad 左上角日期时间或 iPhone 刘海/灵动岛重叠。
- **优化多标签与横屏安全区**：标签栏支持横向流畅滚动而不挤压标签宽度；工具栏 `.toolbar` 左右内边距同步适配横屏刘海安全区。
