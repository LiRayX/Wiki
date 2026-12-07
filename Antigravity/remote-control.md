# Antigravity 远程控制（Remote Control）指南

Antigravity 支持从外部浏览器或移动端远程查看、接管与操作本地运行的对话和任务。

---

## 1. 接入方式

### 方式一：官方网页版（Web）
- **入口地址**：<https://antigravity.google.com/remote>
- 登录同一 Google 账号后，即可在网页端查看已注册的本地 Antigravity 实例、实时跟踪任务进度并继续发送指令。

### 方式二：iOS 移动端（MultiGravity App）
- **客户端**：在 iOS **App Store** 搜索并安装 **MultiGravity**。
- 适合在手机端随时查看长耗时任务状态、审批权限请求或下发后续指令。

---

## 2. 本地启用与配对（`agy` CLI）

除在 Antigravity IDE 界面中开启远程连接外，也可通过 `agy` CLI 管理远程控制守护进程或单次会话：

```bash
# 1) 注册并启动后台 remote-control 守护进程（推荐）
agy remote-control start

# 可选：自定义在 Remote Control 中显示的实例名称，或设为仅当前登录会话有效
agy remote-control start --name my-dev-box
agy remote-control start --session

# 2) 查看守护进程状态
agy remote-control status

# 3) 停止并注销守护进程
agy remote-control stop

# 4) 仅对单次 CLI 会话开启远程连接
agy --remote-control
```

---

## 3. WSL 环境关键注意事项（重要）

> [!IMPORTANT]
> **如果 Antigravity 运行在 WSL 中，必须在 WSL 内部进行配对与启动，不要在 Windows 宿主机侧配对！**

- **原因**：Windows 宿主机与 WSL 拥有各自独立的 `~/.gemini` 配置目录、对话记录、文件系统路径以及后台守护进程。如果在 Windows 侧配对，网页版或 MultiGravity 连上的将是 Windows 宿主机的空实例，无法看到或操作你在 WSL 工作区中运行的项目与会话。
- **正确做法**：打开 **WSL 终端**，在 WSL 环境内执行 `agy remote-control start`（或直接在连接了 WSL 工作区的 Antigravity 实例中完成配对）。
- **网络前提**：若 WSL 处于代理环境中，请确保后台守护进程能正常访问外网（参考 [网络代理排查指南](./proxy-troubleshooting.md) 在 `~/.profile` 与 `WSLENV` 中配置代理），否则远程注册与长连接会失败。
