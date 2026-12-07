# Antigravity 远程控制（Remote Control）指南

本文基于本机（WSL2 + systemd）实战配置整理，介绍从外部浏览器或 iOS 移动端远程查看、接管与操作本地 Antigravity 的两种主流方案。

---

## 1. 方案对比

| 方案 | 客户端入口 | 本地组件 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **官方 Remote Control** | 网页版 <https://antigravity.google.com/remote> | `agy remote-control` 守护进程或 IDE 内置连接 | 跨平台浏览器直接访问，零额外组件 |
| **MultiGravity（本机主力方案）** | iOS App Store 搜索 **MultiGravity** | **`mgy`** 网关服务（`mgy.service`） | 手机端原生体验、支持局域网直连 + Cloudflare HTTPS 隧道、断线重连与任务期间防休眠 |

---

## 2. 方案一：官方网页版（Remote Control）

- **访问地址**：<https://antigravity.google.com/remote>
- 在 Antigravity IDE 中开启远程连接，或在运行 Antigravity 的终端环境中通过 `agy` CLI 管理守护进程：

```bash
# 注册并启动后台 remote-control 守护进程
agy remote-control start

# 可选：自定义实例名，或设为仅当前登录会话有效
agy remote-control start --name my-dev-box
agy remote-control start --session

# 查看状态 / 停止并注销
agy remote-control status
agy remote-control stop

# 仅对单次 CLI 会话开启远程连接
agy --remote-control
```

---

## 3. 方案二：iOS MultiGravity App + `mgy` 网关（本机实战）

本机实际采用 **MultiGravity (`mgy`)** 作为常驻远程网关，配合 iOS 端 **MultiGravity** App 使用。

### 3.1 注册为后台常驻服务
建议在 WSL 中开启 `systemd`，通过 `mgy service install` 将网关注册为 `systemd` 用户级后台服务（`mgy.service`）：
- 后台以 `mgy run -qr=false` 方式运行（默认监听 `58900` 端口），支持局域网直连与 Cloudflare HTTPS 隧道；
- 任务运行期间会自动通过 `systemd-inhibit` 防止主机休眠。

常用服务管理命令：
```bash
# 安装 / 查看状态 / 查看日志 / 重启后台服务
mgy service install
mgy service status
mgy service logs
mgy service restart

# 检查并更新 mgy 网关版本
mgy update
```

### 3.2 手机端扫码配对与设备管理
在 iOS App Store 安装 **MultiGravity** 后，在终端执行配对命令并用手机扫码：

```bash
# 生成新的配对二维码或配对链接（也可配合 -open / -png / -copy / -uri）
mgy pair

# 查看已配对的移动设备（在线/离线）
mgy list

# 吊销指定设备或全部设备的配对凭证
mgy clear <device-id>
mgy clear all

# 查看或配置 Cloudflare 隧道 / 局域网安全策略
mgy cloudflare status
mgy lan status
```

---

## 4. WSL 环境关键注意事项（必看）

> [!IMPORTANT]
> **如果 Antigravity 运行在 WSL 中，无论使用官方 Remote Control 还是 MultiGravity (`mgy`)，配对与服务部署都必须在 WSL 内部完成，切勿在 Windows 宿主机侧配对！**

1. **为什么必须在 WSL 内部配对**：
   - Windows 宿主机与 WSL 拥有各自独立的 `~/.gemini` 数据目录、工作区路径与 Language Server 进程。
   - 如果在 Windows 侧配对或启动 `mgy`，手机/网页端连上的将是 Windows 宿主机的实例，无法看到或操作你在 WSL 中运行的项目与对话。
2. **WSL 下保持后台常驻**：
   - 确保 `/etc/wsl.conf` 已启用 `systemd=true`，并使用 `mgy service install` 将 `mgy.service` 安装在 WSL 的 `systemd --user` 下，这样关闭终端窗口后服务仍可稳定运行。
3. **代理与隧道连通性**：
   - `mgy` 后台服务（如 Cloudflare 隧道）与 `agy remote-control` 均以非交互式后台进程运行，若处于代理环境，请先按 [网络代理排查指南](./proxy-troubleshooting.md) 在 `~/.profile` 与 `WSLENV` 中配好环境变量，避免注册或隧道建连失败。
