# AGY Sidebar Quota（Antigravity 侧边栏额度监控）

在 Windows 版 Antigravity 桌面客户端左下角侧边栏中嵌入轻量级 **Model quota / 模型额度** 面板，实时显示各模型组的 **5h（5 小时）** 与 **7d（每周）** 剩余额度百分比及重置倒计时，同时附带 `Alt+W` 快捷打开项目文件树的能力。

## 核心特性

- **原生无侵入式挂载**：挂载在左侧边栏 `Settings` 栏正上方，自动继承 Antigravity 明暗主题配色、字体与等宽数字对齐（`tabular-nums`），剩余额度 ≤ 10% 时自动高亮警示。
- **双窗口额度展示**：同时展示 `5h` 与 `7d` 两个配额窗口的百分比与重置倒计时，悬停单元格可查看精确重置时间；支持每 60 秒自动刷新、窗口唤醒刷新以及手动点击 `↻` 刷新。
- **中英文自适应**：根据界面语言自动切换「模型额度 / Model quota」等文案。
- **自动保活与快捷方式修复**：后台进程 `quota.mjs` 持续监听 Antigravity 窗口，在页面重载或应用更新覆盖快捷方式时自动重新注入与修复启动参数。
- **快捷打开文件树**：在项目对话页按 `Alt+W` 可快速展开 Overview 面板并切换到文件树视图。

## 目录结构

| 文件 | 说明 |
| :--- | :--- |
| `sidebar.js` | 注入到 Antigravity 渲染进程的前端脚本，负责发现 `cloudCodeService`、渲染额度表格与维护 DOM 挂载 |
| `quota.mjs` | Node.js 后台守护进程，通过本地 `DevToolsActivePort`（CDP）注入脚本并监控快捷方式变动 |
| `manage.ps1` | Windows PowerShell 管理脚本，支持安装、启动、状态检查、快捷方式修复与彻底卸载 |

## 工作原理

1. `manage.ps1 -Action Install` 会将脚本安装至 `%APPDATA%\AgySidebarQuota`，为 Antigravity 快捷方式补充 `--remote-debugging-port=0` 参数（仅绑定本地回环端口并写入 `%APPDATA%\Antigravity\DevToolsActivePort`），并配置开机自启。
2. `quota.mjs` 读取 `DevToolsActivePort` 连接到 Antigravity 桌面页面，通过 CDP 的 `Page.addScriptToEvaluateOnNewDocument` 与 `Runtime.evaluate` 注入 `sidebar.js`。
3. `sidebar.js` 从侧边栏 React Fiber 上下文中定位内置 `cloudCodeService.retrieveUserQuotaSummary`，定期拉取配额并渲染到侧边栏底部。

## 环境要求

- Windows 版 Antigravity 桌面客户端
- **Node.js 22.13+**（支持内置 `WebSocket` 与 `URL.parse`；`manage.ps1` 会自动探测系统 Node 或 Codex Runtime 内置 Node）

## 安装与管理

在 Windows PowerShell 中进入本目录后执行：

```powershell
# 安装并启动后台守护进程（如 Antigravity 已在无调试端口状态下运行，请重启一次 Antigravity）
powershell -ExecutionPolicy Bypass -File .\manage.ps1 -Action Install

# 查看注入与额度读取状态
powershell -ExecutionPolicy Bypass -File .\manage.ps1 -Action Status

# 手动启动 / 重载后台进程
powershell -ExecutionPolicy Bypass -File .\manage.ps1 -Action Start

# 彻底卸载并恢复原始快捷方式
powershell -ExecutionPolicy Bypass -File .\manage.ps1 -Action Uninstall
```

> 若系统 Node 未在默认路径下，可通过 `-NodePath "C:\path\to\node.exe"` 显式指定。

## 更新记录

### 2026-12-12
- **适配 Antigravity 本地页面改用 `http://127.0.0.1` 协议**：更新 `quota.mjs` 的 `listDesktopPages()` 过滤逻辑，同时允许 `http:` 与 `https:` 协议并兼容回环主机名（`127.0.0.1` / `localhost` / `[::1]`），解决新版 Antigravity 升级后因仅匹配 `https:` 导致脚本未注入的问题。

### 2026-12-09
- **修复新版侧边栏横向行布局导致的面板挤压与数字重叠**：新版 Antigravity 将 `[data-testid="settings-button"]` 与 `WSL` 状态标签放入同一横向 Flex 容器（`div.flex.items-center.min-w-0`）。新增 `findMountAnchor()`，在挂载前自动向上跳过横向 `flex` / `inline-flex`（`row*`）容器，确保 `#agy-sidebar-quota` 始终完整插入到侧边栏底部纵向容器（`flex-col`）中、位于 Settings 整行正上方。
- **样式与对齐优化**：为面板添加 `align-self: stretch` 并调整水平外边距与 Settings 按钮左对齐，防止标题行折行挤压刷新按钮。
