# iOS Loon 分流规则集（与 Clash Verge 扩展脚本同步）

本目录将原本挤在 Loon 本地 `[Rule]` 里的分流规则拆分为独立的 `raw.githubusercontent.com` 远程规则集，方便直接通过 GitHub 维护并由 Loon 一键更新，同时与 [`../scripts/clash-verge-ai-routing.js`](../scripts/clash-verge-ai-routing.js) 保持 1:1 策略一致。

## 规则文件与 Raw 订阅链接

| 文件 | 推荐绑定策略 | 说明 | Raw 链接 |
| :--- | :--- | :--- | :--- |
| `Antigravity.list` | `AI-AGY` | Antigravity 核心、API、`jetski-webchannel` 信令、OAuth 及 Google WebRTC STUN/TURN（含 `74.125.247.0/24`、`74.125.250.0/24`） | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Antigravity.list` |
| `GitHub.list` | `GitHub` | GitHub 及 Copilot / GHCR / Pages 域名 | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/GitHub.list` |
| `Streaming.list` | `流媒体` | YouTube / Netflix / Disney+ / Prime Video / HBO / Apple TV+ / Hulu / Twitch / TikTok / Spotify | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Streaming.list` |
| `AI.list` | `AI-AGY` | OpenAI / Claude / Perplexity / Grok / Google 通用 / Stripe / WorkOS 等（与 Antigravity 合并为同一组） | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/AI.list` |
| `Direct.list` | `DIRECT` | Apple APNs 推送、国内高频 App（淘宝/天猫/支付宝/微信/京东/拼多多/美团/小红书/B站/抖音等）及 `.cn` 直连 | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Direct.list` |
| `GeoIPCN.list` | `DIRECT` | `GEOIP,CN` 兜底（放 `[Remote Rule]` 末尾，避免写进本地 `[Rule]` 抢跑并触发海外域名本地解析） | `https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/GeoIPCN.list` |

## 推荐的 `[Proxy Group]`、`[Rule]` 与 `[Remote Rule]` 配置

```ini
[Remote Filter]
# 通用「宽进严出」规则：正向放行日/新/美/韩/台/英全命名格式（换任意订阅均自动生效）；负向剔除香港/澳门/IPv6/公告及实测踩雷节点
优质节点 = NameRegex, FilterKey = "^(?=.*((?i)🇯🇵|日本|川日|东京|大阪|泉日|埼玉|🇸🇬|新加坡|狮城|狮|🇺🇸|美国|美西|美东|波特兰|达拉斯|俄勒冈|凤凰城|费利蒙|硅谷|拉斯维加斯|洛杉矶|圣何塞|圣克拉拉|西雅图|芝加哥|纽约|🇰🇷|韩国|韓|首尔|🇹🇼|台湾|台北|🇬🇧|英国|伦敦|(\b(JP|JPN|Japan|SG|SGP|Singapore|US|USA|KR|KOR|Korea|TW|TWN|Taiwan|UK|GB|GBR|Britain)(\d+)?\b)))(?!.*((?i)🇭🇰|香港|🇲🇴|澳门|(\b(HK|HKG|Hong)\b)|IPv6|日本aws-2|新加坡移动优化|日本电信优化|回国|校园|游戏|🎮|(\b(GAME)\b)|剩余流量|流量重置|套餐到期|官网|更新订阅|更新软件|升级客户端|无法使用|建议|过期)).*$"

[Proxy Group]
# 优质节点精选池（select，单处切换即可全局联动）
⭐ 优质节点 = select,优质节点,img-url = https://raw.githubusercontent.com/Orz-3/mini/master/Color/Available.png
# 业务分流组（AI 与 Antigravity 合并为 AI-AGY，默认全部指向 ⭐ 优质节点）
AI-AGY = select,⭐ 优质节点,🇰🇷 韩国,🇺🇸 美国,🇯🇵 日本,🇸🇬 新加坡,🇹🇼 台湾,🇬🇧 英国,🇨🇦 加拿大,全部节点,img-url = https://raw.githubusercontent.com/Orz-3/mini/master/Color/OpenAI.png
GitHub = select,⭐ 优质节点,🇰🇷 韩国,🇺🇸 美国,🇯🇵 日本,🇸🇬 新加坡,🇭🇰 香港,🇹🇼 台湾,🇬🇧 英国,🇨🇦 加拿大,全部节点,img-url = https://raw.githubusercontent.com/Orz-3/mini/master/Color/Global.png
流媒体 = select,⭐ 优质节点,🇺🇸 美国,🇯🇵 日本,🇸🇬 新加坡,🇭🇰 香港,🇹🇼 台湾,🇰🇷 韩国,🇬🇧 英国,🇨🇦 加拿大,全部节点,img-url = https://raw.githubusercontent.com/Orz-3/mini/master/Color/Streaming.png

[Rule]
# 仅保留 FINAL 兜底，所有分流交由下方 [Remote Rule] 按顺序匹配
FINAL,⭐ 优质节点

[Remote Rule]
# 1. 自维护业务分流（与电脑端 Clash Verge 1:1 同步，AI 与 Antigravity 共用 AI-AGY）
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Antigravity.list, policy=AI-AGY, tag=Antigravity, enabled=true
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/GitHub.list, policy=GitHub, tag=GitHub, enabled=true
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Streaming.list, policy=流媒体, tag=流媒体, enabled=true
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/AI.list, policy=AI-AGY, tag=AI, enabled=true

# 2. 第三方业务分流
https://rule.kelee.one/Loon/Telegram.lsr, policy=⭐ 优质节点, tag=Telegram, enabled=true
https://kelee.one/Tool/Loon/Lsr/TikTok.lsr, policy=流媒体, tag=TikTok, enabled=true
https://kelee.one/Tool/Loon/Lsr/AI.lsr, policy=AI-AGY, tag=AI (KeLee), enabled=true
https://kelee.one/Tool/Loon/Lsr/SpeedtestInternational.lsr, policy=⭐ 优质节点, tag=Speedtest Intl, enabled=true

# 3. 局域网与国内直连（全部托管在 raw.githubusercontent.com，避免 Cloudflare 校验拦截导致规则为空）
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/Direct.list, policy=DIRECT, tag=Direct (CN & Apple), enabled=true
https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/Lan/Lan.list, policy=DIRECT, tag=LAN, enabled=true
https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/China/China_Domain.list, policy=DIRECT, tag=China Domain, enabled=true
https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/ChinaMax/ChinaMax_No_IPv6.list, policy=DIRECT, tag=China IP, enabled=true
https://raw.githubusercontent.com/LiRayX/Wiki/main/Antigravity/loon/GeoIPCN.list, policy=DIRECT, tag=GEOIP CN, enabled=true
```

## iOS Loon 关键防踩坑清单

1. **防 WebRTC 卡 Connecting**：`[General]` 中必须设置 `disable-stun = false`、`allow-udp-proxy = true`，且节点订阅开启 `udp=true`；国家 `fallback` 组建议 `interval = 120, max-timeout = 2000`（避免 500ms 过严阈值频繁切节点断流）。
2. **防淘宝等国内 App 误判海外 IP**：
   - 务必启用 `Direct.list` + `China_Domain.list`（**先按域名直连**，不能只靠 `GEOIP,CN`，否则阿里系海外/Anycast CDN 易漏网落入 `FINAL`）。
   - 关闭会劫持全部 DNS 到海外代理的 `Prevent_DNS_Leaks.lpx`（`enabled=false`）；国内域名走系统/国内 DNS，海外规则命中的域名由代理节点远端解析，兼顾不误判与无 DNS 泄漏。
   - 不要把 `GEOIP,CN` 写进本地 `[Rule]`，必须放在 `[Remote Rule]` 最末尾（即本仓库 `GeoIPCN.list`）。
3. **多机场本地合并与格式转换（零第三方转换站）**：
   - 在 Loon `[Remote Proxy]` 同时开启多条 `enabled=true` 订阅即可自动聚合到同一个 `⭐ 优质节点` 及国家 `fallback` 组。
   - 若某机场自带的 Loon 模板有语法问题（例如 V2Board 输出空 `flow=` / 缺引号 UUID 导致解析为 0 节点），可在订阅链接后加 `&flag=shadowrocket` 并在该行加上 `parser-enabled=true`，即可由 `[General]` 中自带的 `sub-store-parser.loon.min.js` 在本机直接完成标准转换（无需经过任何在线转换服务）。
4. **安全提醒**：本目录仅托管公开规则集，**切勿把含机场订阅 Token 或 MitM CA 私钥的完整 `.conf` 提交到公开仓库**。
