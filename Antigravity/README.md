# Antigravity 实用插件、Skills 与排查指南

本目录收录 Antigravity (AGY) 生态的实用插件、Skills、跨智能体协同方案与网络环境排查手册。

## 目录索引

| 名称 | 类型 | 核心能力 | 入口文档 |
| :--- | :--- | :--- | :--- |
| **AGY Cockpit** (`agy-cockpit/`) | 插件 & Sidecar UI | 监控上下文压缩等级、累计 Token 消耗、5 小时/周模型配额、Git 漂移与两步式 Smart Handoff | [README.md](./agy-cockpit/README.md) |
| **AGY Sidebar Quota** (`agy-sidebar-quota/`) | 侧边栏增强脚本 | 通过本地 CDP 在 Antigravity 左下角侧边栏嵌入 `5h` / `7d` 模型额度与重置倒计时面板（兼容 WSL 底部行布局） | [README.md](./agy-sidebar-quota/README.md) |
| **Codex Collaboration** (`codex-collab/`) | Skill | AGY × Codex 跨智能体协同（`GPT-6.2-Astra` / `Sol` / `Terra` 分层路由、开放黑板、原生并发扇出与官方 `/swarm` 异构混编） | [SKILL.md](./codex-collab/SKILL.md) · [协同模式](./codex-collab/references/collaboration-patterns.md) |
| **PPTX Preview** (`pptx-preview/`) | 插件 & MCP App | 注册为默认 `.pptx` 预览器，提供原生 OOXML 渲染、可视化元素批注、缩略图、演讲者备注、全文检索与演示模式 | [README.md](./pptx-preview/README.md) |
| **Huawei PPTX** (`huawei-pptx/`) | Skill | 生成或改版华为红风格可编辑 `.pptx`，含版式参考与自动校验脚本 | [SKILL.md](./huawei-pptx/SKILL.md) · [版式参考](./huawei-pptx/references/layouts.md) |
| **网络代理排查指南** (`proxy-troubleshooting.md`) | 排查手册 | 解决非交互式登录 Shell 代理失效（`~/.profile` + `WSLENV`）、`NO_PROXY` 回环避坑、流式断流节点分流与四步诊断 | [proxy-troubleshooting.md](./proxy-troubleshooting.md) · [Clash Verge 扩展脚本](./scripts/clash-verge-ai-routing.js) · [多机场合并模板](./scripts/merged-providers-template.yaml) · [多维节点体检脚本](./scripts/check-clash-nodes.py) |
| **远程控制指南** (`remote-control.md`) | 使用指南 | 官方网页版（`antigravity.google.com/remote`）、iOS MultiGravity App、CLI 守护进程管理与 WSL 配对说明 | [remote-control.md](./remote-control.md) |
| **iOS Loon 分流规则集** (`loon/`) | Loon 远程规则 | 与 Clash Verge 扩展脚本 1:1 同步的 Antigravity / WebRTC STUN & TURN / AI / GitHub / 流媒体 / 国内防误判直连规则集 | [README.md](./loon/README.md) |

> 注：`node_modules/` 与 `__pycache__/` 已通过根目录 `.gitignore` 排除。
