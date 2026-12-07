# AGY Cockpit (`agy-cockpit`)

[![mezura](screenshots/pill.svg)](https://github.com/subamanis/mezura)

跨平台 **Antigravity 插件与 Sidecar UI 面板**，同时支持 **Windows** 与 **Linux**（纯 Node.js 实现，零外部依赖）。

## 概述

随着 Antigravity 对话轮次不断增长，会有两个隐性因素逐渐削弱智能体的表现：
1. **上下文压缩（`CHECKPOINT` 事件）**：每次对话触及模型上下文窗口上限时，Antigravity 会将早期轮次压缩为摘要，仅完整保留最近 10 条用户提示词。多次压缩后，早期的架构约束与调试细节会逐渐被稀释。
2. **Git 仓库漂移（`commits behind HEAD`）**：当你在其他终端、分支或对话中产生了新提交时，旧对话对当前代码库的认知就会落后于最新的 `HEAD`。

**AGY Cockpit** 作为轻量级 Sidecar 面板运行在 Antigravity 内部（支持右侧 `Auxiliary Pane` 与左侧 `Sidebar`）。它实时监控所有项目的上下文窗口占用、压缩健康度等级、累计 Token 消耗（含派生的子智能体）、5 小时/每周模型配额限制以及 Git 漂移状态，并提供**两步式 Smart Handoff（智能交接）**，帮助你在新对话中无缝接续工作。

<p align="center">
  <img src="screenshots/hero.png" alt="AGY Cockpit Sidecar 面板" width="380" />
</p>

## 目录

- [概述](#概述)
- [核心功能](#核心功能)
  - [1. 实时上下文污染度与提示词保留追踪](#1-实时上下文污染度与提示词保留追踪)
  - [2. 总 Token 消耗与子智能体明细](#2-总-token-消耗与子智能体明细)
  - [3. Git / 仓库漂移检测](#3-git--仓库漂移检测)
  - [4. 工作区过滤、实时活动指示、搜索与归档](#4-工作区过滤实时活动指示搜索与归档)
  - [5. 两步式 Smart Handoff 与动态模型选择器](#5-两步式-smart-handoff-与动态模型选择器)
  - [6. Antigravity 契约校验与自检（`--doctor`）](#6-antigravity-契约校验与自检--doctor)
- [安装与更新（Windows & Linux）](#安装与更新windows--linux)
  - [方式 A：让 Antigravity 智能体自动安装（推荐）](#方式-a让-antigravity-智能体自动安装推荐)
  - [方式 B：手动 CLI 安装](#方式-b手动-cli-安装)
  - [拉取新提交后更新](#拉取新提交后更新)
  - [卸载](#卸载)
  - [在 Antigravity 中打开面板](#在-antigravity-中打开面板)
- [性能架构](#性能架构)
- [许可证](#许可证)

---

## 核心功能

### 1. 实时上下文污染度与提示词保留追踪
- **以人为中心的指标**：严格按照**压缩次数（Compacts）**（`"type":"CHECKPOINT"`）与**用户提示词数（User Prompts）**（`"type":"USER_INPUT"`）追踪对话，不暴露晦涩的内部 step 索引。
- **压缩健康度等级**：
  - `0 到 2 次压缩`（且被压缩提示词为 `0`）：**Fresh（清爽）**（`#10b981`）
  - `3 到 5 次压缩`（或 `0 到 2 次` 但已有早期提示词被压缩）：**Warm（温热）**（`#eab308`）
  - `6 到 9 次压缩`：**Heavy（沉重）**（`#f97316`）
  - `10+ 次压缩`：**Polluted（污染）**（`#ef4444`）

<p align="center">
  <img src="screenshots/compaction-tiers.gif" alt="AGY Cockpit 压缩健康度等级（Fresh 到 Polluted）" width="617" />
</p>

- **提示词保留追踪**：每次 Antigravity 压缩仅完整保留最近 10 条用户提示词。当更早的提示词被压缩时，当前置顶卡片会显示 `Prompts: 10 full · M compacted`。
- **动态上下文窗口上限（零硬编码限制）**：
  - 从最新的 `PLANNER_RESPONSE` 中读取 `currentTokens = input_tokens + cache_read_tokens`。
  - 记录每次 `CHECKPOINT` 触发前的 `compactTriggerTokens`，并计算滚动中位数作为 `observedCompactCeiling`。
  - 若未来 Antigravity 调整了模型上下文窗口大小，面板会自动适配；当 `currentTokens` 超过历史观测上限但尚未触发新压缩时，会暂时隐藏旧百分比（显示 `observing new ceiling`），直到观测到下一次压缩。
- **交互式上下文窗口拆解弹窗**：
  - 点击当前置顶卡片上的 **Context window** 进度条（`n / ~m (x%)`），即可按需查看当前活跃窗口（自最近一次 `CHECKPOINT` 压缩起，若未压缩则从对话开始）的详细占用构成，且对后台轮询零开销：
    1. **Base vs Active Turn Growth**：区分初始基础上下文（`System & Rules / Initial Base` 或 `Base + Compaction Summary`，含缓存系统前缀）与当前轮次增长（`+X.Xk tok`）。
    2. **Loaded Skills**：列出当前活跃窗口中读取过的 `SKILL.md` 及技能文件（以及上次压缩前读过的技能）及其精确字节/Token 占用。
    3. **按类别统计工具活动**：将工具调用与输出分组为 `File Reads & Search`、`Terminal & Tasks`、`Code Edits & Writes` 与 `Subagents & MCP`，展示调用次数与体量柱状图。
    4. **Top 5 最重步骤与高频触碰文件**：按 `argBytes + outputBytes`（`O(1)` 识别 `<truncated N bytes>` 标记）排序前 5 大单步开销，并列出最常读写的项目文件。

<p align="center">
  <img src="screenshots/context-breakdown.png" alt="AGY Cockpit 上下文窗口拆解弹窗" width="380" />
</p>

### 2. 总 Token 消耗与子智能体明细
- 追踪对话每一轮的累计 Token 用量：
  - **新输入 Token**（`input_tokens`）
  - **缓存读取 Token**（`cache_read_tokens`）
  - **输出 Token**（`output_tokens`）
- 自动将派生的子智能体对话（`invoke_subagent` / `sender=<uuid>`）关联至父对话，在主列表中隐藏子对话条目，并将其 Token 消耗汇总到父对话卡片上。
- **交互式子智能体胶囊与内联展开（`+X.Xk · N sub ▾`）**：点击胶囊可展开每个子智能体的 `↳` 角色/标题、Token 消耗与实时状态（`Done`、思考动画 `•••`、黄色 `! Waiting permission` 或 `? Waiting answer`）；点击任意子智能体行可直接在 Antigravity 中跳转打开该子对话。
- **子智能体状态自动冒泡**：当后台子智能体正在思考（`•••`）、等待工具授权（`!`）或等待用户回答（`?`）时，状态会自动同步显示在父对话卡片与项目筛选标签上。
- **5 小时 / 每周模型配额环形进度条**：顶部栏展示与当前对话模型家族（`Anthropic Claude`、`Google Gemini`、`OpenAI`）匹配（或全家族最高瓶颈）的实时配额环形图；点击胶囊可刷新实时用量并打开 **Model usage limits** 弹窗，查看各时间窗口（`5-hour`、`Daily`、`Weekly`、`Monthly`）的剩余百分比与重置倒计时。

### 3. Git / 仓库漂移检测
- 自动识别每个对话关联的 Git 仓库根目录，并将对话最后活动时间戳与 `HEAD` 对比（排除该对话内部创建的提交）。
- 展示 `HEAD in sync` 或 `N commits behind HEAD`，并在可展开的 `History & Commits` 抽屉中列出错过的 commit hash、标题与时间。

### 4. 工作区过滤、实时活动指示、搜索与归档
- **置顶当前活跃对话卡片**：将当前工作区的活跃对话固定在顶部，展示实时上下文水位与 Token 明细；点击列表中的任意对话即可在 Antigravity 中切换过去并置顶。
- **项目级筛选标签与状态指示器**：同步 `~/.gemini/config/projects/` 与 `window.sidecar.getWorkspaceUris()`，自动将列表限定在当前活跃项目；支持按项目标签、`Unscoped / General`、`All (N)` 与 `Archived (N)` 切换。标签与卡片会显示思考动画（`•••`）、等待授权/提问（`!` / `?`）以及后台回复完成后的未读蓝点（`●`）。
- **快速新建对话（`+ New`）**：无需离开面板，即可在筛选栏直接于任意项目或通用空间新建对话。
- **对话轮次预览（`You:` / `AI:`）**：在 `Other conversations` 列表中分两行预览你最近一次输入与模型最近一次回复。
- **置顶、重命名、归档与删除**：右键项目标签可新建对话或归档项目；点击卡片右下角齿轮菜单（`⚙`）可 **Pin to top**、**Rename...**、**Copy ID**、**Archive**（可在 `Archived (N)` 恢复）或永久 **Delete**。
- **即时全文搜索与历史提示词**：支持按自定义/自动标题、`USER_INPUT` 提示词及 `Task Overview` 摘要实时过滤。

### 5. 两步式 Smart Handoff 与动态模型选择器
- **第一步（可选聚焦指令、AI 生成与取消）**：点击 **Smart Handoff** 打开可编辑的聚焦输入框（例如指定下一轮重点处理某个子任务，或要求用特定语言生成交接文档），点击 **Generate Handoff Prompt** 后，插件会向当前对话智能体发送 `[AGY Cockpit Smart Handoff]` 请求（不调用任何工具），生成自包含的 `<HANDOFF_PROMPT>`；生成过程中可随时点击 **Cancel** 中止。
- **第二步（审阅、编辑、选模型并启动）**：智能体回复后，提取出的 `<HANDOFF_PROMPT>` 会缓存并加载到编辑器中，供你审阅修改后点击 **Start New Chat** 或 **Copy**。清空文本框（如 `Ctrl+A` + `Backspace`）即可退回第一步重新输入聚焦指令。
- **动态模型与思考档位选择器**：从本地 Antigravity Language Server 自动发现账号可用的全部模型与思考档位，默认预选当前对话配置，并在同一项目与工作区下以所选模型直接开启新对话。

<p align="center">
  <img src="screenshots/smart-handoff.png" alt="Smart Handoff 审阅与动态模型/思考档位选择器" width="535" />
</p>

### 6. Antigravity 契约校验与自检（`--doctor`）
- **Antigravity 升级保护**：运行 `node setup.cjs --doctor`（或 `node setup.cjs --doctor --json`）可校验全部 9 项内部契约（`plugin_installation_sync`、`app_data_dirs`、`transcript_schema`、`annotations_pbtxt`、`projects_registry`、`language_server_binary`、`language_server_live_rpc`、`agentapi_cli`、`sidecar_bridge_and_perf`）。运行中的 Sidecar 在启动或检测到 `language_server` 二进制更新时也会自动复检。
- **底部吸顶告警抽屉**：全部契约通过时完全隐藏；一旦 Antigravity 版本更新导致 RPC、CLI 参数或 transcript 字段变更，面板底部会弹出可折叠的契约异常列表，并提供 **Re-run Doctor** 与 **Copy Fix Prompt**（可直接粘贴给编码智能体修复）。

---

## 安装与更新（Windows & Linux）

需要 **Node.js 18+**，在 **Windows** 与 **Linux** 下开箱即用。

### 方式 A：让 Antigravity 智能体自动安装（推荐）

在任意 Antigravity 对话中粘贴以下提示词：

```text
Install the AGY Cockpit plugin from this repository by running `node setup.cjs` (use BypassSandbox: true so it can write to ~/.gemini/config/plugins/agy-cockpit), verify with `node setup.cjs --check` and `node setup.cjs --doctor`, and give me the AGY Cockpit sidecar pill link.
```

### 方式 B：手动 CLI 安装

在仓库根目录执行（Windows 或 Linux）：

```bash
node setup.cjs
```

校验安装状态与全部契约：

```bash
node setup.cjs --check
node setup.cjs --doctor
```

### 拉取新提交后更新

- **面板内一键更新（`Update` 按钮）**：AGY Cockpit 启动时及每小时会在后台检查 GitHub 更新；有新提交时右上角 **Update** 按钮旁会出现琥珀色圆点，点击即可自动拉取、校验 `server.cjs`、同步至 `~/.gemini/config/plugins/agy-cockpit/` 并热重载。
- **手动 CLI 更新**：

```bash
git pull
node setup.cjs
node setup.cjs --doctor
```

### 卸载

停止 Sidecar 服务并从 `~/.gemini/config/plugins/agy-cockpit` 移除插件：

```bash
node setup.cjs --uninstall
```

### 在 Antigravity 中打开面板

安装完成后，**AGY Cockpit** 会自动启用，可通过以下位置打开：
- 右侧 **Auxiliary Pane**（扩展 / Sidecar 标签页）
- 左侧 **Sidebar**（`Plugins` 区域）
- 对话中的快捷胶囊链接：`[AGY Cockpit](sidecar://agy-cockpit/agy-cockpit/ui.html)`

> [!IMPORTANT]
> **跨机器迁移说明**：
> 在新的 Windows 或 Linux 机器上请始终通过克隆仓库并运行 `node setup.cjs` 安装，**不要**直接拷贝 `~/.gemini/config/plugins/agy-cockpit/` 目录——因为 `setup.cjs` 会将当前主机的 Node.js 可执行文件路径（`process.execPath`）写入 `sidecar.json`，以确保 GUI 启动时能正确定位 `node`。

---

## 性能架构

1. **增量追加式 Transcript 索引**：[`server.cjs`](./sidecars/agy-cockpit/server.cjs) 在内存中缓存每个对话的 `mtimeMs`、`size`、`parsedBytes` 与 `lastLineOffset` 并持久化至 `index_cache.json`，后续轮询仅读取增量尾部，并在 `JSON.parse` 前跳过 `"type":"GENERIC"` 行（热缓存下状态轮询 `< 1 ms`）。
2. **目录与文件 Mtime 门控**：对 `annotations/*.pbtxt` 与 `~/.gemini/config/projects/*.json` 进行 `mtimeMs` 检查，未变更的冷对话零额外磁盘 I/O。
3. **Git Reflog 尾部解析 + `.git/HEAD` Mtime 缓存**：带 1.5 秒 TTL 门控。
4. **持久化二进制符号缓存与尾部诊断**：`diagnostics_cache.json` 按 `language_server` 的 `mtimeMs` 和体积缓存已验证符号，`--doctor` 抽样检查仅读取最后 512 KB。

---

## 许可证

基于 [MIT License](./LICENSE) 开源。
