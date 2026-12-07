# Antigravity (AGY) 网络代理问题排查指南

本文基于 **Windows 宿主机（Clash Verge / Mihomo，混合端口 `7897`） + WSL2（Ubuntu 22.04）** 的真实踩坑与修复经历整理，适用于 Antigravity IDE / CLI、Sidecar / MCP 服务以及同类 AI 编码工具链（如 Codex CLI）的网络代理排查。

---

## 一、常见现象与根因速查

| 现象 | 常见报错示例 | 根本原因 | 对应章节 |
| :--- | :--- | :--- | :--- |
| 终端 `curl` 正常，IDE/后台进程报错 | `403 unsupported_country`、OAuth 交换失败、连接超时 | 后台以**非交互式登录 Shell** 启动，未加载 `~/.bashrc` 中的代理变量 | [二、非交互式 Shell 环境变量失效](#二非交互式-shell-环境变量失效) |
| WSL2 无法连接宿主机代理端口 | `Connection refused (127.0.0.1:7897)` | WSL2 默认 NAT 模式下 `127.0.0.1` 不指向 Windows 宿主机 | [三、WSL2 与宿主机网络互通](#三wsl2-与宿主机网络互通) |
| 简单请求正常，长对话/流式输出中断 | `stream disconnected before completion`、`error decoding response body`、偶发 TLS 超时 | 代理节点长连接不稳（如部分 `VMess over WebSocket` 节点存在冷连接 TLS 超时） | [四、流式断流与节点协议分流](#四流式断流与节点协议分流) |
| 本地 Sidecar / MCP / 面板无法通信 | Sidecar 启动超时、本地 HTTP 请求 502/超时 | `NO_PROXY` 未正确排除 `localhost` / `127.0.0.1` / 内网网段 | [二、非交互式 Shell 环境变量失效](#二非交互式-shell-环境变量失效) |
| 切换节点后依然报旧错误 | 仍走旧节点或继续超时 | 已运行进程仍复用旧 Socket 连接池 | [五、四步标准化排查流程](#五四步标准化排查流程) |

> **注意区分服务端限流**：若报错明确为服务端容量或配额限制（例如 `Selected model is at capacity`、`429 Too Many Requests`），属于服务端负载或配额问题，更换代理节点无法解决。

---

## 二、非交互式 Shell 环境变量失效

### 1. 问题原理
在 WSL2 环境下，桌面端（Antigravity IDE、VS Code Remote、Codex Desktop 等）拉起后台 `app-server` / `language-server` 时，通常启动的是 **Non-interactive Login Shell**（非交互式登录 Shell）或直接继承父进程环境。

- `~/.bashrc` **仅在交互式 Shell 中执行**，桌面端拉起的后台进程会直接跳过 `~/.bashrc`；
- 若仅在 `~/.bashrc` 中配置 `export https_proxy=...`，就会出现「自己打开终端测试完全正常，但 IDE/后台 OAuth 或 API 调用报 `403 unsupported_country` / 超时」的典型问题。

### 2. 解决方案：`~/.profile` 兜底 + `WSLENV` 透传

1. **在 `~/.profile` 中加入带守卫的代理配置**（登录 Shell 必然加载）：

```bash
# Proxy for non-interactive login shells (e.g. IDE / app-server launched from Windows).
# Avoids missing proxy env and failing OAuth token exchange with 403 unsupported_country.
if [ -z "${HTTPS_PROXY:-}" ] && [ -z "${https_proxy:-}" ]; then
    export http_proxy="http://127.0.0.1:7897"
    export https_proxy="$http_proxy"
    export all_proxy="socks5://127.0.0.1:7897"
    export HTTP_PROXY="$http_proxy"
    export HTTPS_PROXY="$https_proxy"
    export ALL_PROXY="$all_proxy"
    export no_proxy="localhost,127.0.0.1,::1,*.local,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
    export NO_PROXY="$no_proxy"
fi
```

2. **关键细节**：
   - **大小写全量导出**：不同语言运行时读取偏好不同（如部分 Go/Node/Python 库只认小写 `https_proxy`，部分只认大写 `HTTPS_PROXY`），建议成对导出。
   - **必须配置 `NO_PROXY`**：Antigravity 的 Sidecar UI、MCP Server 和本地语言服务依赖 `127.0.0.1` / `localhost` 通信；若未排除回环地址和内网网段，本地 RPC 会误打入代理导致 502 或超时。
   - **Windows `WSLENV` 透传**（可选辅助）：在 Windows 环境变量中设置 `WSLENV=HTTP_PROXY/u:HTTPS_PROXY/u:NO_PROXY/u`，可将 Windows 侧的代理变量直接透传至 WSL 进程。

---

## 三、WSL2 与宿主机网络互通

### 推荐方案：启用 WSL2 `mirrored` 镜像网络模式

在 Windows `C:\Users\<你的用户名>\.wslconfig` 中配置：

```ini
[wsl2]
networkingMode=mirrored
```

配置后重启 WSL（PowerShell 执行 `wsl --shutdown`）：
- WSL2 与 Windows 宿主机共享 `127.0.0.1` 回环地址；
- 宿主机 Clash Verge 监听 `127.0.0.1:7897` 时，WSL2 内直接访问 `http://127.0.0.1:7897` 即可，无需开启 `Allow LAN` 或拼接动态网关 IP。

> 若因系统版本限制必须使用传统 NAT 模式，则需在代理客户端开启 `Allow LAN`（允许局域网连接），并在 WSL 中将代理地址指向宿主机 IP（通常为 `/etc/resolv.conf` 中的 `nameserver`）。

---

## 四、流式断流与节点协议分流

### 1. 实战排查发现
在一次实际排查中，代理端口 `127.0.0.1:7897` 看似可用，但 CLI / IDE 频繁出现：
- `stream disconnected before completion`
- `error decoding response body`
- 偶发模型列表拉取超时、TLS 握手超时

对原节点（`VMess over WebSocket`）进行独立冷连接探测后发现：**连续 8 次冷连接请求中 7 次成功、1 次在 4 秒处发生 TLS 握手超时**。这类间歇性抖动在普通网页浏览中不易察觉，但在 AI 工具的长流式响应（SSE / gRPC）中会直接导致任务中断。

### 2. 解决策略：按域名独立分流到高稳节点
不要让所有 AI 流量混用通用规则或低质量中转节点，建议在 Clash Verge / Mihomo 中配置专属分流：
1. **将 AI 服务域名（Google / Antigravity / OpenAI 等）分流到独立策略组**；
2. **优先选择长连接稳定、抗丢包能力强的协议与低延迟地区节点**（例如将 `VMess over WebSocket` 更换为 `AnyTLS` 等更稳定的协议，并选择低延迟的新加坡/日本/美西优质线路）；
3. **保留通用流量策略不变**，避免影响日常网页或大文件下载带宽。

### 3. 配套 Clash Verge 全局扩展脚本
仓库已提供可直接使用的 Clash Verge Rev 全局扩展脚本：[`scripts/clash-verge-ai-routing.js`](./scripts/clash-verge-ai-routing.js)。
- 自动从订阅中筛选美国节点（排除新加坡干扰），生成 **`🇺🇸 AI-US-AUTO`**（`fallback` 自动容灾）与 **`Antigravity`**（`select` 手动优选）两个策略组；
- 精准分流 Antigravity 域名与进程（`Antigravity` / `agy`）、ChatGPT / OpenAI、Google / Gemini 以及支付风控域名（Stripe / Cloudflare 等）；
- 对命中规则的 UDP 流量额外附带 `REJECT` 兜底，防止美国节点不支持 UDP 时意外回落到直连或其它地区规则。

---

## 五、四步标准化排查流程

遇到 Antigravity 网络异常时，按以下顺序逐项定位，通常 2 分钟内可锁定根因：

### Step 1：验证非交互式 Login Shell 是否拿到代理变量
```bash
bash -lc 'env | grep -iE "proxy|no_proxy"'
```
- 确认输出中同时包含 `http_proxy`、`https_proxy`、`HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY`。
- 若为空，说明 `~/.profile` 未正确配置或未生效。

### Step 2：验证代理端口连通性与回环直连
```bash
# 1. 测试通过代理访问外网（观察 HTTP 状态码与首包耗时）
curl -I -sS -m 5 -x http://127.0.0.1:7897 https://www.google.com | head -n 5

# 2. 验证 localhost 不走代理（应瞬间返回，不经过 7897）
curl -v --noproxy '*' http://127.0.0.1:7897 2>&1 | head -n 10
```

### Step 3：连续冷连接探测（排查间歇性 TLS 抖动）
单次 `curl` 成功不能代表长流式稳定，建议连续做 8~10 次冷连接计时探测：
```bash
for i in $(seq 1 8); do
  curl -sS -o /dev/null -m 6 -x http://127.0.0.1:7897 \
    -w "try=$i code=%{http_code} tls=%{time_appconnect}s total=%{time_total}s\n" \
    https://generativelanguage.googleapis.com || echo "try=$i FAILED"
done
```
- 若出现某次 `FAILED`、`code=000` 或 `tls` 耗时突增到数秒，说明当前代理节点存在冷连接抖动，应立即切换节点或协议。

### Step 4：重载代理后重启客户端连接池
修改 Clash Verge 节点/分流规则并重载配置后：
- 在代理客户端的「连接（Connections）」面板确认目标域名已实际命中新节点；
- **关闭并重新打开 Antigravity / 后台进程 / 终端会话**，避免旧进程继续复用已建立在旧节点上的 keep-alive socket。
