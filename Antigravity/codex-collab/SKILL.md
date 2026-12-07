---
name: codex-collab
description: >-
  与本地 Codex（GPT-6.2-Astra、GPT-6.2-Sol、GPT-6.1-Terra 等模型）开展跨智能体合作协同，
  支持共享 Blackboard 黑板联合攻坚、Orchestrator 并行分发、会话续接/分叉（resume/fork）与动态升降级调度
  （Astra 负责合作攻坚与交叉把关，Sol 负责主力执行）。当用户要求与 Codex 协同工作、调用 6.2 Sol 或 6.2 Astra、
  开展跨模型联合设计/会商评审或委派编码验证任务时激活。
---

# Codex Collaboration（AGY × Codex 合作协同）

本技能遵循 **「AGY 原生编排为主 + 极薄 CLI 垫片为桥 + 开放纯文本协议对齐」** 的设计理念：
- **编排层零造轮子**：并发扇出、异步等待唤醒（Reactive Wakeup）、工作区读写以及大型任务面板，直接使用 AGY 原生能力（并行后台 `run_command`、`read_file` / `write_file`、`run_workflow` 或官方 `/swarm`）。
- **原子桥接层**：仅用薄脚本 [codex-run](./scripts/codex-run) 屏蔽环境差异（自动寻址最新 `codex` 二进制、防止 `~/.codex/config.toml` 的全局 `xhigh` 误烧 `Sol` 配额、处理黑板只读沙箱挂载、提取 `thread_id`）。

---

## 1. 模型分工与分层路由策略

受限于 ChatGPT Codex 的 5 小时窗口与周配额，**将 80%+ 的编码与测试迭代交给 `Sol`，把 `Astra` 的高阶推理集中在「前置定标、卡点破局、终审把关」三个高杠杆节点**：

| 档位 | `-m` 参数 | 默认 `-e` (Effort) | 默认 `-s` 权限 | 适用职责 |
| :--- | :--- | :--- | :--- | :--- |
| **S0 快速侦察** | `sol` (`gpt-6.2-sol`) | `low`（只读时自动） | `read-only` | 仓库盘点、日志/报错提取、快速检索校验 |
| **S1 标准执行** | `sol` (`gpt-6.2-sol`) | `medium`（默认） | `workspace-write` | **主力执行**：明确规格编码、单测编写、构建报错修复、分片改造 |
| **S2 深度执行** | `sol` (`gpt-6.2-sol`) | `high` | `workspace-write` | 接口已定但局部逻辑复杂的模块实现 |
| **A1 联合把关** | `astra` (`gpt-6.2-astra`) | `high` | `read-only` | 方案可行性会商、高风险 `git diff` 独立对抗式审查 |
| **A2 合作攻坚** | `astra` (`gpt-6.2-astra`) | `xhigh`（默认） | `read-only` | **主力攻坚**：算法/数值机理设计、疑难 Bug 根因定位、解救卡壳的 `Sol` |
| **V1 视觉辅助** | `terra` (`gpt-6.1-terra`) | `medium` | `read-only` | 配合 `-i <图片>` 分析收敛曲线图、矩阵结构图或界面截图 |

---

## 2. 原子调用方式（`scripts/codex-run`）

记 `CODEX_RUN="$HOME/.gemini/config/skills/codex-collab/scripts/codex-run"`。**必须显式传入 `-C <工作区路径>`**；长任务在 `run_command` 中设置合理的 `NotificationTimeoutSeconds` 后即可结束当前回合或并行处理其他工作，等待系统自动唤醒。

```bash
# 1) Sol 标准执行（首行输出含 thread=<UUID> 与缓存 Token 统计）
"$CODEX_RUN" -C "$REPO" -m sol "在 src/foo.py 实现 X 并运行 pytest tests/test_foo.py"

# 2) 多轮续接同一线程（高命中复用 Prompt Cache，也可临时切 -m astra 原地接管）
"$CODEX_RUN" resume "$THREAD_ID" -C "$REPO" -m sol "补充空输入边界用例并重跑测试"

# 3) 卡壳升级救援：分叉 Sol 线程给 Astra 只读诊断（零上下文丢失）
"$CODEX_RUN" fork "$SOL_TID" -C "$REPO" -m astra -e xhigh -s read-only \
  "分析前两轮失败的根本原因，给出最小确定性修复方案，不要改文件"
```

> 多行复杂指令直接通过 `<<'EOF'` 标准输入传给 `"$CODEX_RUN" -C "$REPO" ...`，避免 Shell 转义问题。

---

## 3. 协同模式选择与升级触发器

1. **常规明确任务（Direct `Sol`）**：直接派 `Sol (medium)` 执行并跑验证，AGY 检查 `git diff` 收口，不唤醒 `Astra`。
2. **多模块并行（AGY Native Fan-out）**：子任务写边界互不重叠时，AGY 在**同一回合并行发起多条后台 `run_command`**（每条指令声明严格的文件写边界；若需改同一目录做竞争方案对比，加 `--worktree`）。
3. **复杂难题联合攻坚（Open Blackboard）**：
   - 在工作树外建共享目录 `board_dir=$(mktemp -d "${XDG_STATE_HOME:-$HOME/.local/state}/agent-collaboration/board.XXXXXXXX")`，维护纯 Markdown 文件（`brief.md` + 各自笔记），与 `~/.codex/skills/blackboard` 100% 互通（外部交互式会话也可随时加入）。
   - 调 `Astra` 参与黑板时传 `-b "$board_dir" -s read-only`（脚本会自动将黑板设为可写挂载点，同时让 `$REPO` 保持内核级只读），产出方案后再交由 `Sol (-b "$board_dir" -s workspace-write)` 落地。
4. **重型工程混编（`/swarm` × Codex）**：若用户开启了官方 `/swarm`，以 `/swarm` 原生消息板和 `workspace: "share"` 为控制面，让特定 worker 调用 `codex-run` 引入 `Astra` 攻坚/终审或 `Sol` 执行。
5. **动态升级铁律（2 败即升档）**：`Sol` 对同一错误连续 **2 轮验证未过**、或出现数值收敛/性能异常时，立即停止重试，用 `fork "$SOL_TID" -m astra` 升档破局后再交回 `Sol`。

开放黑板模板、并行边界写法与 `/swarm` 混编细节见 [collaboration-patterns.md](./references/collaboration-patterns.md)。

---

## 4. 安全与集群红线

- **单写者铁律**：同一工作树下禁止两个 `workspace-write` 任务触碰重叠文件；`Astra` 规划与审查默认保持 `-s read-only`。
- **GPU 集群 Slurm 合批规则**：委派涉及 `cluster-ssh` 的 `gpu` 目标任务时，必须将该规则写入提示词——**严禁并发 `Sol` 各自执行 `sbatch`**；各子代理仅准备脚本与配置，最终汇总到同一个批处理脚本用**一次 `sbatch`** 顺序执行并保留独立日志与退出码。
