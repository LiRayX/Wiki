# PPTX Preview（Antigravity 2.0）

适用于 Antigravity 2.0 的 **MCP App** 插件，可注册为默认的 **`.pptx` 文件预览器**，并提供侧边/全屏 PowerPoint 预览与可视化元素批注体验。

## 工作原理

- **默认 `.pptx` 文件预览器（`file` 入口）**：在对话中点击任意 `.pptx` 文件（`file://` 链接、Overview → Documents、文件树或 `Ctrl/Cmd+P`），都会自动在带有插件图标的单一 PPTX Preview 标签页中打开。
- **全屏浏览入口（`global` 入口）**：随时可通过左侧边栏的 **Plugins → PPTX Preview** 打开；智能体仅在需要读取文本大纲或处理大于 10 MiB 的文件时调用 `preview_pptx`（已移除 `aux_pane` 入口，避免与默认 `file` 预览器产生重复标签页）。

## 核心特性

- **原生零依赖 OOXML 渲染**：支持形状、渐变、箭头/连接线、文本样式、表格、内嵌图片、图表与演讲者备注。
- **可选 LibreOffice 高精度渲染**：若本机已安装 `soffice` + `pdftoppm`，支持一键切换 150 DPI PNG 渲染。
- **可视化元素与区域批注（`A`）**：单击任意元素或拖拽框选区域添加修改建议，支持直接发送给智能体或通过带标签的 `updateModelContext` 上下文胶囊附加到输入框。
- **效率工具**：缩略图导航、网格总览（`G`）、演讲者备注（`N`）、幻灯片内全文检索（`Ctrl+F`）、缩放（`+`/`-`/`0`）、全屏演示模式（`F`）、拖拽导入以及实时自动重载（Live Auto-Reload）。
- **导出与 WSL 宿主机联动**：支持浏览器/宿主原生下载（`.pptx`），以及在 WSL 环境下将当前演示文稿复制到 Windows 剪贴板（`CF_HDROP`）或保存到桌面/下载目录。

## AGY 适配说明（v1.2.0）

- 统一 `plugin.json`、`mcp/package.json`、`server.mjs` 与 `app.js` 版本号为 `1.2.0`。
- 适配最新 AGY 并发上限（单 App 最多 24 个并发 `tools/call`），将媒体加载并发从 `3` 提升至 `8`。
- `updateModelContext` 批注附加支持 `com.google.antigravity/ui` 的 `label`/`description` 元数据，对话框胶囊展示更清晰。
- 更新文档说明，与实际 `file` + `global` 双入口保持一致；仓库版本 `mcp_config.json` 使用通用的 `node` 命令以便跨环境复用。
