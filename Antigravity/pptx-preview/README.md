# PPTX Preview（Antigravity 2.0）

适用于 Antigravity 2.0 的 **MCP App** 插件，可注册为系统默认的 **`.pptx` 文件预览器**，并提供侧边栏面板与全屏 PowerPoint 预览体验。

## 工作原理

- **默认 `.pptx` 文件预览器（`file` 入口）**：在对话中点击任意 `.pptx` 文件（`file://` 链接、Overview → Documents、文件树或 `Ctrl/Cmd+P`），都会自动在带有插件图标的 PPTX Preview 标签页中打开。
- **自动唤起侧边面板（`aux_pane` 入口）**：让智能体预览 `.pptx`（或刚生成 `.pptx` 文件后）会调用 `preview_pptx`，自动在对话旁打开或刷新侧边预览面板。
- **全屏视图（`global` 入口）**：随时可通过左侧边栏的 **Plugins → PPTX Preview** 打开。

## 核心特性

- 原生零依赖 OOXML 渲染（支持形状、渐变、箭头/连接线、文本样式、表格、内嵌图片、图表与演讲者备注）。
- 若本机已安装 LibreOffice（`soffice` + `pdftoppm`），支持一键切换 150 DPI PNG 高精度渲染。
- 支持缩略图导航、网格总览（`G`）、演讲者备注（`N`）、幻灯片内全文检索（`Ctrl+F`）、缩放（`+`/`-`/`0`）、全屏演示模式（`F`）、拖拽导入以及本地路径打开时的实时自动重载（Live Auto-Reload）。
