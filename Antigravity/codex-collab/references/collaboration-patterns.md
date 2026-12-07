# AGY × Codex 开放协同模式参考

本文档提供无私有状态机的三种协同模板，所有文件协议均与 `~/.codex/skills/blackboard` 保持原生兼容。

---

## 1. 开放式 Markdown 黑板（AGY + Astra 攻坚 + Sol 执行）

不依赖任何私有 JSON 状态文件；AGY 直接用 `read_file` / `write_file` 读写黑板，Codex 通过 `-b "$BOARD_DIR"` 挂载同一目录，用户在终端或 IDE 打开的独立会话也可随时加入。

### 目录约定
```bash
BOARD_DIR=$(mktemp -d "${XDG_STATE_HOME:-$HOME/.local/state}/agent-collaboration/board.XXXXXXXX")
```
- `brief.md`：任务目标、目标仓库绝对路径、基线 Git commit、约束与验收命令（由 AGY 初始化维护）。
- `agy.md` / `astra.md` / `sol.md`（双节点对等会商时亦可用 `a.md` / `b.md`）：**各角色仅写自己的笔记文件**，行动前先读 `brief.md` 与同伴最新笔记。

### 三步闭环范式
1. **AGY 建板并同步背景**：用 `write_file` 写入 `$BOARD_DIR/brief.md` 与 `$BOARD_DIR/agy.md`。
2. **Astra 只读攻坚与方案定标**（目标仓内核级只读，黑板可写）：
   ```bash
   "$HOME/.gemini/config/skills/codex-collab/scripts/codex-run" \
     -C "$REPO" -b "$BOARD_DIR" -m astra -e xhigh -s read-only <<EOF
   阅读 $BOARD_DIR/brief.md 与 agy.md，只读核查 $REPO 相关代码。
   在 $BOARD_DIR/astra.md 中写明根因推导、不变量约束、精确修改文件清单与验收步骤。
   EOF
   ```
   *(记下首行返回的 `ASTRA_TID`，后续如需追问或终审，直接 `codex-run resume "$ASTRA_TID" -C "$REPO" -b "$BOARD_DIR" -m astra -e high -s read-only "..."`)*
3. **Sol 按方案高速施工与测试**：
   ```bash
   "$HOME/.gemini/config/skills/codex-collab/scripts/codex-run" \
     -C "$REPO" -b "$BOARD_DIR" -m sol -e medium -s workspace-write <<EOF
   阅读 $BOARD_DIR/brief.md 与 astra.md 的方案，仅修改约定的目标文件，运行验收测试，
   并将改动摘要与测试输出写入 $BOARD_DIR/sol.md。
   EOF
   ```

---

## 2. AGY 原生并发扇出（替代自定义线程池）

当任务拆分为多个独立模块时，无需编写中间任务清单文件——**由 AGY 在同一个回复回合内并行发起多个 `run_command` 调用**（`WaitMsBeforeAsync` 设为 `500`~`2000` 使其转入后台并设好 `NotificationTimeoutSeconds`），AGY 会在子任务完成时被系统自动唤醒：

- **同工作树分片并发**：每条命令提示词开头必须显式声明独占写范围（如 `仅允许修改 src/parser/ 下的文件，严禁触碰其他目录`）。
- **竞争实现 / 重叠目录对比**：加上 `--worktree` 参数，让 Codex 自动在受管独立 Git Worktree 中运行并在输出中汇报分支/路径，最后由 AGY 或 `Astra` 择优合入。

---

## 3. 汇入官方 `/swarm` 的异构混编模式

当用户主动输入 `/swarm` 并在需求中点名引入 Codex / `Astra` / `Sol` 时：
- **控制面归 `/swarm`**：Coordinator 先加载 `codex-collab` 技能，使用 `/swarm` 原生消息板（`post_message` / `read_board` / `swarm_wait`）、`@mention` 唤醒和 `workspace: "share"` 隔离副本，**自身不在主线程直接跑长耗时 `codex-run`**。
- **将 Codex 包装为常驻 `/swarm` 代理节点（Proxy Worker）**：
  - **攻坚/把关节点**（如 `name: "astra"`，`workspace: "inherit"`）：在 `brief` 中写明：*“先加载 `codex-collab` 技能；你的分析与评审全部通过 `codex-run -m astra -s read-only` 完成，跨轮被 `@astra` 唤醒时用 `codex-run resume <thread_id>` 延续同一 Codex 会话，并将结论发回消息板。”*
  - **并行施工节点**（如 `name: "sol-solver"`，`workspace: "share"`）：在 `brief` 中写明加载 `codex-collab` 并用 `codex-run -m sol -s workspace-write` 在其独立副本内完成编码、测试与本地提交，完成后发 `[done]` 供合入。
  - 效果：`@astra` / `@sol-*` 在 `/swarm` 侧边栏面板中就像原生集群成员一样支持 `@` 唤醒、空闲零消耗、防卡死监控（`monitor`）和异构模型交叉验证。
