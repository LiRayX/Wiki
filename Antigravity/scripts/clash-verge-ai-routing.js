// Clash Verge Rev / Mihomo 扩展脚本。用本文件全文替换原脚本，启用规则模式。
function main(config) {
  // 首次选择。填 "QUALITY" 默认选优质节点组，或填下表地区码（如 "US"、"JP"），缺少时默认 REJECT。
  // FIRST 选第一个有静态节点的地区，纯外部订阅选全部地区。已保存的手动选择可能优先。
  // MEDIA 是所有流媒体共用的默认策略，例如 "QUALITY"、"HK" 或 "JP"。
  const DEFAULTS = { AI_AGY: "QUALITY", GitHub: "QUALITY", MEDIA: "QUALITY" };
  const QUALITY_GROUP_NAME = "⭐ 优质节点";
  // 优质节点组采用「宽进严出」策略，切换任意机场订阅均自动生效：
  // 1. 正向放行：对 AI / Antigravity / 流媒体友好的主流地区（顺序同时决定组内默认排序）
  const QUALITY_REGIONS = ["KR", "JP", "SG", "US", "TW", "GB"];
  // 2. 负向黑名单：通用排除（IPv6/回国/校园/游戏）+ 实测踩雷节点（换新机场后可跑 check-clash-nodes 补充）
  const QUALITY_EXCLUDE = /IPv6|回国|校园|游戏|🎮|\bGAME\b|日本aws-2|新加坡移动优化|日本电信优化/i;
  // 3. 高倍率降权：命中此正则的节点仍会保留在优质组，但自动沉底至末尾，避免默认选中误耗流量
  const QUALITY_HIGH_RATE = /(?:[5-9]|[1-9]\d)\s*(?:x|倍)/i;
  // 4. 可选置顶偏好（仅当订阅中存在同名节点时生效，换其他机场自动忽略）
  const QUALITY_PIN_TOP = [
    "韩国", "美国洛杉矶-1", "美国 凤凰城 03", "美国 凤凰城 01", "美国 凤凰城 02", "英国"
  ];
  const NODE_REGION = {
    // 按完整节点名指定地区，优先级最高。确认实际出口后再填写。
    // "香港中转 → 美国 01": "US",
    // "专线 A": "JP",
  };
  const EXTRA_SITES = [
    // 名称填“流媒体”即可补充共用规则。suffixes 包含子域名，hosts 只匹配完整域名。
    // { name: "流媒体", suffixes: ["bilibili.com", "biliapi.net", "bilivideo.com", "hdslb.com", "b23.tv"] },
  ];
  // 仅影响外部 proxy-providers。脚本运行时看不到远程节点，按此表预建地区。
  // 普通 proxies 订阅按实际节点建组，不受此表限制。
  const PROVIDER_REGIONS = ["US", "HK", "TW", "JP", "SG", "KR", "GB", "DE", "CA", "AU"];
  const TEST_URL = "https://www.gstatic.com/generate_204";
  const oldAI = ["🇺🇸 AI-US-AUTO", "🇸🇬 AI-AUTO"];
  const list = value => Array.isArray(value) ? value : [];
  const sourceGroups = list(config["proxy-groups"]);
  const sourceRules = list(config.rules);
  const providers = Object.keys(config["proxy-providers"] || {});
  const names = new Set(list(config.proxies).map(p => p && p.name)
    .filter(n => typeof n === "string" && n.trim() !== ""));

  // 每行依次为地区码、显示名称、中文名及城市、英文名及常见缩写。
  // 英文匹配只在字母边界生效，可以识别 US01、SG_02，避免将 AUS 当成 US。
  const regions = [
    ["US", "🇺🇸 美国", "美国|美國|美西|美东|美東|洛杉矶|洛杉磯|凤凰城|鳳凰城|旧金山|舊金山|圣何塞|聖荷西|西雅图|西雅圖|纽约|紐約|芝加哥|达拉斯|達拉斯|拉斯维加斯|硅谷", "US|USA|U[.]S[.]?(?:A[.]?)?|United[ _-]*States|Los[ _-]*Angeles|Phoenix|San[ _-]*(?:Jose|Francisco)|Seattle|New[ _-]*York|Chicago|Dallas|LAX|PHX|SJC|SFO|NYC"],
    ["HK", "🇭🇰 香港", "香港|港岛|港島|九龙|九龍|新界", "HK|HKG|Hong[ _-]*Kong|Kowloon"],
    ["TW", "🇹🇼 台湾", "台湾|台灣|臺灣|台北|臺北|台中|臺中|高雄|新北", "TW|TWN|Taiwan|Taipei|TPE|Kaohsiung"],
    ["JP", "🇯🇵 日本", "日本|东京|東京|大阪|京都|名古屋|福冈|福岡|横滨|橫濱", "JP|JPN|Japan|Tokyo|Osaka|Kyoto|Nagoya|Fukuoka|NRT|KIX|TYO"],
    ["SG", "🇸🇬 新加坡", "新加坡|狮城|獅城|新国|新國", "SG|SGP|Singapore|SIN"],
    ["KR", "🇰🇷 韩国", "韩国|韓國|南韩|南韓|首尔|首爾|釜山|仁川", "KR|KOR|(?:South[ _-]*)?Korea|Seoul|Busan|Incheon|ICN"],
    ["MO", "🇲🇴 澳门", "澳门|澳門", "MO|MAC|Macao|Macau"],
    ["GB", "🇬🇧 英国", "英国|英國|伦敦|倫敦|曼彻斯特", "UK|GBR|United[ _-]*Kingdom|Britain|England|London|Manchester|LHR"],
    ["DE", "🇩🇪 德国", "德国|德國|法兰克福|法蘭克福|柏林|慕尼黑", "DE|DEU|Germany|Frankfurt|Berlin|Munich|FRA"],
    ["CA", "🇨🇦 加拿大", "加拿大|温哥华|溫哥華|多伦多|多倫多|蒙特利尔|蒙特利爾", "CA|CAN|Canada|Vancouver|Toronto|Montreal|YVR|YYZ"],
    ["AU", "🇦🇺 澳大利亚", "澳大利亚|澳大利亞|澳洲|悉尼|雪梨|墨尔本|墨爾本", "AU|AUS|Australia|Sydney|Melbourne|SYD|MEL"],
    ["FR", "🇫🇷 法国", "法国|法國|巴黎|马赛|馬賽", "FR|France|Paris|Marseille|CDG"],
    ["NL", "🇳🇱 荷兰", "荷兰|荷蘭|阿姆斯特丹", "NL|NLD|Netherlands|Holland|Amsterdam|AMS"],
    ["IN", "🇮🇳 印度", "印度(?!尼)|孟买|孟買|新德里|班加罗尔", "IND|India|Mumbai|Delhi|Bangalore"],
    ["ID", "🇮🇩 印度尼西亚", "印尼|印度尼西亚|印度尼西亞|雅加达|雅加達", "IDN|Indonesia|Jakarta"],
    ["MY", "🇲🇾 马来西亚", "马来西亚|馬來西亞|大马|大馬|吉隆坡", "MY|MYS|Malaysia|Kuala[ _-]*Lumpur"],
    ["TH", "🇹🇭 泰国", "泰国|泰國|曼谷", "TH|THA|Thailand|Bangkok|BKK"],
    ["VN", "🇻🇳 越南", "越南|胡志明|河内|河內", "VN|VNM|Viet[ _-]*Nam|Hanoi|Ho[ _-]*Chi[ _-]*Minh"],
    ["PH", "🇵🇭 菲律宾", "菲律宾|菲律賓|马尼拉|馬尼拉", "PH|PHL|Philippines|Manila"],
    ["NZ", "🇳🇿 新西兰", "新西兰|新西蘭|纽西兰|紐西蘭|奥克兰|奧克蘭", "NZ|NZL|New[ _-]*Zealand|Auckland"],
    ["RU", "🇷🇺 俄罗斯", "俄罗斯|俄羅斯|莫斯科|圣彼得堡|海参崴", "RU|RUS|Russia|Moscow|Vladivostok"],
    ["TR", "🇹🇷 土耳其", "土耳其|伊斯坦布尔|伊斯坦堡", "TR|TUR|Turkey|Türkiye|Istanbul"],
    ["CH", "🇨🇭 瑞士", "瑞士|苏黎世|蘇黎世|日内瓦|日內瓦", "CH|CHE|Switzerland|Zurich|Geneva"],
    ["SE", "🇸🇪 瑞典", "瑞典|斯德哥尔摩|斯德哥爾摩", "SE|SWE|Sweden|Stockholm"],
    ["FI", "🇫🇮 芬兰", "芬兰|芬蘭|赫尔辛基|赫爾辛基", "FI|FIN|Finland|Helsinki"],
    ["NO", "🇳🇴 挪威", "挪威|奥斯陆|奧斯陸", "NOR|Norway|Oslo"],
    ["DK", "🇩🇰 丹麦", "丹麦|丹麥|哥本哈根", "DK|DNK|Denmark|Copenhagen"],
    ["IT", "🇮🇹 意大利", "意大利|義大利|米兰|米蘭|罗马(?!尼)|羅馬(?!尼)", "ITA|Italy|Milan|Rome"],
    ["ES", "🇪🇸 西班牙", "西班牙|马德里|馬德里|巴塞罗那|巴塞隆納", "ES|ESP|Spain|Madrid|Barcelona"],
    ["PT", "🇵🇹 葡萄牙", "葡萄牙|里斯本", "PT|PRT|Portugal|Lisbon"],
    ["PL", "🇵🇱 波兰", "波兰|波蘭|华沙|華沙", "PL|POL|Poland|Warsaw"],
    ["IE", "🇮🇪 爱尔兰", "爱尔兰|愛爾蘭|都柏林", "IE|IRL|Ireland|Dublin"],
    ["AT", "🇦🇹 奥地利", "奥地利|奧地利|维也纳|維也納", "AUT|Austria|Vienna"],
    ["BE", "🇧🇪 比利时", "比利时|比利時|布鲁塞尔|布魯塞爾", "BEL|Belgium|Brussels"],
    ["UA", "🇺🇦 乌克兰", "乌克兰|烏克蘭|基辅|基輔", "UA|UKR|Ukraine|Kyiv|Kiev"],
    ["AE", "🇦🇪 阿联酋", "阿联酋|阿聯酋|迪拜|杜拜|阿布扎比", "AE|UAE|Dubai|Abu[ _-]*Dhabi|United[ _-]*Arab[ _-]*Emirates"],
    ["IL", "🇮🇱 以色列", "以色列|特拉维夫|特拉維夫", "IL|ISR|Israel|Tel[ _-]*Aviv"],
    ["BR", "🇧🇷 巴西", "巴西|圣保罗|聖保羅|里约热内卢", "BR|BRA|Brazil|Sao[ _-]*Paulo|São[ _-]*Paulo"],
    ["AR", "🇦🇷 阿根廷", "阿根廷|布宜诺斯艾利斯", "AR|ARG|Argentina|Buenos[ _-]*Aires"],
    ["MX", "🇲🇽 墨西哥", "墨西哥", "MX|MEX|Mexico"],
    ["ZA", "🇿🇦 南非", "南非|约翰内斯堡|開普敦|开普敦", "ZA|ZAF|South[ _-]*Africa|Johannesburg|Cape[ _-]*Town"],
    ["CN", "🇨🇳 中国大陆", "中国大陆|中國大陸|大陆|大陸|内地|內地|北京|上海|广州|廣州|深圳", "CN(?!2(?:[^0-9]|$))|CHN|Mainland[ _-]*China|Beijing|Shanghai|Guangzhou|Shenzhen"]
  ].map(([code, label, local, english]) => {
    let pattern = label.split(" ")[0] + "|" + local + "|(?:^|[^a-z])(?:" + english + ")(?![a-z])";
    // 避免把 50GB、No.01、Made in 等常见字样当成地区码。
    if (["GB", "IN", "ID", "NO", "IT", "AT", "BE"].includes(code)) {
      pattern += "|(?:^|\\[|【|\\()" + code + "(?![a-z.])";
    }
    return { code, label, pattern, match: new RegExp(pattern, "i"), nodes: [] };
  });

  const other = { code: "OTHER", label: "其他 / 待确认", nodes: [] };
  const byCode = new Map(regions.concat(other).map(r => [r.code, r]));
  // 表外地区如带有旗帜，按旗帜和两字母地区码建组。
  for (const name of names) {
    for (const flag of name.match(/(?:\uD83C[\uDDE6-\uDDFF]){2}/g) || []) {
      const code = String.fromCharCode(flag.charCodeAt(1) - 0xDDE6 + 65, flag.charCodeAt(3) - 0xDDE6 + 65);
      if (byCode.has(code)) continue;
      const region = { code, label: flag + " " + code, pattern: flag, match: new RegExp(flag), nodes: [] };
      byCode.set(code, region);
      regions.push(region);
    }
  }
  const info = /剩[余餘]流量|流量剩[余餘]|流量重置|下次重置|重置时[间間]|重置時間|到期时[间間]|到期時間|套餐到期|有效期至|官[网網]地址|订阅地址|訂閱地址|建议.*更新.*订阅|更新订阅|更新软件|升级客户端|无法使用|只有新加坡|直连地址|TG群|返佣|Traffic Left|Expire Date|Reset Date/i;
  const reserved = /^(?:DIRECT|REJECT|REJECT-DROP|PASS|COMPATIBLE|GLOBAL|MATCH)$/i;
  const udpDisabled = new Set(list(config.proxies)
    .filter(p => p && typeof p.name === "string" && p.udp === false)
    .map(p => p.name));
  const fixed = new Map(Object.entries(NODE_REGION).filter(([, code]) => byCode.has(code)));
  const sortKey = n => n.toLowerCase().replace(/[0-9]+/g, s => s.padStart(10, "0"));
  const sorted = Array.from(names).filter(n => !reserved.test(n) && !info.test(n))
    .map(name => ({ name, key: sortKey(name) }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

  const nodeRegion = new Map();
  for (const { name } of sorted) {
    let matches = regions.filter(r => r.match.test(name));
    // 兼容 "🇨🇳 台湾01" / "🇨🇳 香港01" 这类带国旗的港台澳节点，避免与 CN 冲突落入待确认。
    if (matches.length === 2 && matches.some(r => r.code === "CN") &&
        matches.some(r => ["TW", "HK", "MO"].includes(r.code))) {
      matches = matches.filter(r => r.code !== "CN");
    }
    const region = fixed.has(name) ? byCode.get(fixed.get(name)) : matches.length === 1 ? matches[0] : other;
    region.nodes.push(name);
    nodeRegion.set(name, region.code);
  }

  // 地区内依次回退。网站组还直接列出全部节点，固定节点时各网站互不影响。
  const unique = values => Array.from(new Set(values));
  // 用配套的 UDP 规则识别网站组，避免误删订阅中本来就叫 AI、GitHub 的组。
  const udpGuard = matcher => "AND,((" + matcher + "),(NETWORK,UDP)),REJECT";
  const guarded = new Set();
  sourceRules.forEach((rule, i) => {
    const split = typeof rule === "string" ? rule.lastIndexOf(",") : -1;
    if (split > 0 && sourceRules[i + 1] === udpGuard(rule.slice(0, split))) {
      guarded.add(rule.slice(split + 1));
    }
  });
  // 旧版组名只用于迁移。新建组直接使用国家或网站名称。
  function shortName(name) {
    const label = String(name).replace(/ \(\d+\)$/, "");
    if (label === "全部地区 · 自动") return "全部节点";
    return label.replace(/^地区 · /, "").replace(/ · 选区$/, "");
  }
  function generated(g) {
    if (g.name === "Antigravity" && oldAI.includes(list(g.proxies)[0])) return true;
    if (g["empty-fallback"] !== "REJECT") return false;
    const label = shortName(g.name);
    if (g.type === "select") {
      if (label === QUALITY_GROUP_NAME) return true;
      return list(g.proxies).includes("REJECT") && guarded.has(g.name);
    }
    return g.type === "fallback" && g.url === TEST_URL && g["expected-status"] === "204" &&
      g.interval === 120 && g.timeout === 5000 && g.lazy === true &&
      (label === "全部节点" || label === other.label || /^(?:\uD83C[\uDDE6-\uDDFF]){2} /.test(label));
  }
  const previousSites = new Set();
  const previousNames = new Map(), renamed = new Map();
  const keep = sourceGroups.filter(g => {
    if (!g || oldAI.includes(g.name)) return false;
    if (!generated(g)) return true;
    if (g.type === "select") previousSites.add(g.name);
    previousNames.set(shortName(g.name), g.name);
    return false;
  });
  const used = new Set([...names, ...keep.map(g => g.name)]);
  function groupName(base) {
    let name = base;
    for (let i = 2; used.has(name); ++i) name = base + " (" + i + ")";
    used.add(name);
    const old = previousNames.get(base);
    if (old && old !== name && !names.has(old)) renamed.set(old, name);
    return name;
  }
  const regionGroups = [], choices = [], nodes = [], active = new Map();
  const remote = providers.length > 0;
  const available = regions.concat(other).filter(r => r.nodes.length ||
    (remote && (r === other || PROVIDER_REGIONS.includes(r.code) || Object.values(NODE_REGION).includes(r.code))));
  const restrictions = "(?i:" + info.source + "|" + reserved.source + ")";
  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function providerOptions(region) {
    if (!remote) return {};
    const opts = { use: providers.slice(), "exclude-filter": "(?i:" + info.source + ")" };
    if (!region) return opts;
    const include = [], exclude = [];
    fixed.forEach((code, name) => (region.code === code ? include : exclude).push(escape(name)));
    // 外部集合的地区筛选在 Mihomo 内执行。多地区名称仍可在网站组中单独选。
    const others = (region === other ? available : regions)
      .filter(r => r !== region && r !== other).map(r => r.pattern);
    const skip = exclude.length ? "^(?:" + exclude.join("|") + ")$|" : "";
    const forced = include.length ? "^(?:" + include.join("|") + ")$|" : "";
    const deny = others.length ? "(?!.*(?i:" + others.join("|") + "))" : "";
    const match = region === other ? ".*" : ".*(?i:" + region.pattern + ")";
    opts.filter = forced + "^" + deny + match;
    opts["exclude-filter"] = skip + restrictions;
    return opts;
  }
  function addFallback(label, entries, region) {
    const name = groupName(label);
    regionGroups.push({
      name, type: "fallback", proxies: entries.slice(), ...providerOptions(region),
      url: TEST_URL, "expected-status": "204", interval: 120, timeout: 5000,
      lazy: true, "empty-fallback": "REJECT"
    });
    return name;
  }
  let first = "";
  for (const region of available) {
    const name = addFallback(region.label, region.nodes, region);
    if (!first && region.nodes.length) first = name;
    choices.push(name);
    active.set(region.code, name);
    for (const node of region.nodes) nodes.push(node);
  }
  if (!first && remote) first = addFallback("全部节点", []);

  const qualityRegionRank = new Map(QUALITY_REGIONS.map((c, i) => [c, i]));
  const pinRank = new Map(QUALITY_PIN_TOP.map((n, i) => [n, i]));
  const qualityNodes = sorted
    .map(item => item.name)
    .filter(n => qualityRegionRank.has(nodeRegion.get(n)) && !udpDisabled.has(n) && !QUALITY_EXCLUDE.test(n))
    .sort((a, b) => {
      const pa = pinRank.has(a) ? pinRank.get(a) : 1e9;
      const pb = pinRank.has(b) ? pinRank.get(b) : 1e9;
      if (pa !== pb) return pa - pb;
      const ha = QUALITY_HIGH_RATE.test(a) ? 1 : 0;
      const hb = QUALITY_HIGH_RATE.test(b) ? 1 : 0;
      if (ha !== hb) return ha - hb;
      const ra = qualityRegionRank.get(nodeRegion.get(a));
      const rb = qualityRegionRank.get(nodeRegion.get(b));
      if (ra !== rb) return ra - rb;
      return 0;
    });
  const qualityName = groupName(QUALITY_GROUP_NAME);
  const qualityPatterns = QUALITY_REGIONS.map(c => byCode.get(c)).filter(Boolean).map(r => r.pattern);
  const nonQualityDeny = ["HK", "MO", "CN"].map(c => byCode.get(c)).filter(Boolean).map(r => r.pattern);
  const qualityProviderOpts = remote ? {
    use: providers.slice(),
    filter: "(?i:" + qualityPatterns.join("|") + ")",
    "exclude-filter": "(?i:" + QUALITY_EXCLUDE.source + "|" + nonQualityDeny.join("|") + "|" + info.source + "|" + reserved.source + ")"
  } : {};
  const qualityGroup = {
    name: qualityName,
    type: "select",
    proxies: qualityNodes.length ? qualityNodes.slice() : (remote ? [] : unique([...choices, ...nodes, "REJECT"])),
    ...qualityProviderOpts,
    "empty-fallback": "REJECT"
  };

  const sites = [];
  function site(label, preferred) {
    const name = groupName(label);
    const initial = (preferred === "QUALITY" ? qualityName : preferred === "FIRST" ? first : active.get(preferred)) || qualityName || "REJECT";
    sites.push({
      name, type: "select", proxies: unique([initial, qualityName, ...choices, ...nodes, "REJECT"]),
      ...providerOptions(), "empty-fallback": "REJECT"
    });
    return name;
  }
  const aiAgy = site("AI-AGY", DEFAULTS.AI_AGY);
  const github = site("GitHub", DEFAULTS.GitHub);
  const media = site("流媒体", DEFAULTS.MEDIA);
  for (const oldSite of ["AI", "Antigravity"]) {
    const old = previousNames.get(oldSite);
    if (old && previousSites.has(old) && old !== aiAgy && !names.has(old)) {
      renamed.set(old, aiAgy);
    }
  }
  const rules = [], replaced = new Set();
  function addRules(group, type, values) {
    for (const value of list(values)) {
      const matcher = type + "," + value;
      const rule = matcher + "," + group;
      const guard = udpGuard(matcher);
      replaced.add(rule);
      if (group === aiAgy) {
        for (const old of [...oldAI, "AI", "Antigravity"]) replaced.add(matcher + "," + old);
      }
      // 相同匹配条件只保留排在前面的站点，便于将某个 AI 网站单独拆组。
      if (replaced.has(guard)) continue;
      // 不支持 UDP 时阻止流量落入订阅的后续规则。
      rules.push(rule, guard);
      replaced.add(guard);
    }
  }

  // 先匹配 Antigravity / WebRTC STUN & TURN（合并到 AI-AGY 组），再匹配 GitHub / 流媒体，确保 AGY 内访问 GitHub 仍走 GitHub 组。
  addRules(aiAgy, "DOMAIN-SUFFIX", ["antigravity.google", "antigravity.google.com"]);
  addRules(aiAgy, "DOMAIN", [
    "antigravity-unleash.goog", "aicode.googleapis.com", "businessaicode.googleapis.com",
    "cloudcode-pa.googleapis.com", "daily-cloudcode-pa.googleapis.com",
    "feedback-pa.googleapis.com", "firebaselogging-pa.googleapis.com",
    "jetski-webchannel.googleapis.com", "turn.goog", "stun.l.google.com",
    "antigravity-cli-auto-updater-974169037036.us-central1.run.app",
    "antigravity-hub-auto-updater-974169037036.us-central1.run.app"
  ]);
  // WSL2 TPROXY 转发的 Google STUN/TURN 裸 IP 流量同步跟随 AI-AGY 组。
  for (const cidr of ["74.125.247.0/24", "74.125.250.0/24"]) {
    const rule = "IP-CIDR," + cidr + "," + aiAgy + ",no-resolve";
    rules.push(rule);
    replaced.add(rule);
    replaced.add("IP-CIDR," + cidr + ",Antigravity,no-resolve");
    replaced.add("IP-CIDR," + cidr + ",AI,no-resolve");
  }
  addRules(github, "DOMAIN-SUFFIX", [
    "github.com", "githubusercontent.com", "githubassets.com", "github.io",
    "github.dev", "githubapp.com", "githubcopilot.com", "githubnext.com",
    "githubstatus.com", "githubuniverse.com", "github.blog", "github.community",
    "githubpreview.dev", "ghcr.io", "gh.io", "git.io"
  ]);
  // 流媒体专属域名先于 AGY 进程及 Google 通用规则。共享 CDN 只匹配已知的专用主机。
  // 域名参考 https://github.com/v2fly/domain-list-community/tree/master/data
  // 及 https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Clash/AppleTV
  const streaming = [
    {
      name: "YouTube",
      suffixes: [
        "youtube.com", "youtu.be", "yt.be", "youtube-nocookie.com", "googlevideo.com",
        "ytimg.com", "youtubekids.com", "youtubegaming.com", "youtubeeducation.com",
        "youtube.tv", "youtubei.googleapis.com", "youtube.googleapis.com",
        "youtubeembeddedplayer.googleapis.com", "youtubeanalytics.googleapis.com",
        "youtubereporting.googleapis.com", "youtube-ui.l.google.com", "wide-youtube.l.google.com",
        "youtube.com.hk", "youtube.com.tw", "youtube.com.sg", "youtube.co.jp", "youtube.co.kr",
        "youtube.co.uk", "youtube.de", "youtube.fr", "youtube.ca", "youtube.com.au"
      ],
      hosts: [
        "yt3.ggpht.com", "yt4.ggpht.com", "yt3.googleusercontent.com",
        "youtube.l.google.com", "video.google.com"
      ]
    },
    {
      name: "Netflix",
      suffixes: [
        "netflix.com", "netflix.net", "netflix.ca", "nflxvideo.net", "nflxso.net",
        "nflxext.com", "nflximg.com", "nflximg.net", "nflxsearch.net", "netflix.com.edgesuite.net"
      ]
    },
    {
      name: "Disney+",
      suffixes: [
        "disneyplus.com", "disney-plus.net", "disneystreaming.com", "disneysubscription.com",
        "streamingdisney.net", "dssott.com", "dssedge.com", "bamgrid.com", "bamtech.net"
      ]
    },
    {
      name: "Prime Video",
      suffixes: [
        "primevideo.com", "prime-video.com", "primevideo.tv", "amazonvideo.com",
        "aiv-cdn.net", "pv-cdn.net", "prod.service.minerva.devices.a2z.com"
      ],
      hosts: [
        "d1v5ir2lpwr8os.cloudfront.net", "d22qjgkvxw22r6.cloudfront.net",
        "d25xi40x97liuc.cloudfront.net", "d27xxe7juh1us6.cloudfront.net", "dmqdd6hw24ucf.cloudfront.net"
      ]
    },
    {
      name: "HBO Max",
      suffixes: [
        "max.com", "discomax.com", "hbomax.com", "hbomax.eu", "hbomaxcdn.com",
        "hbo.com", "hbonow.com", "hbogo.com", "hbogoasia.com", "hboprod.com",
        "hbomax-images.warnermediacdn.com", "hbomaxdash.s.llnwi.net"
      ]
    },
    {
      name: "Apple TV+",
      suffixes: ["tv.apple.com"],
      hosts: [
        "uts-api.itunes.apple.com", "play-edge.itunes.apple.com", "np-edge.itunes.apple.com",
        "hls.itunes.apple.com", "hls-amt.itunes.apple.com", "tv.applemusic.com"
      ]
    },
    {
      name: "Hulu",
      suffixes: [
        "hulu.com", "hulu.jp", "hulu.tv", "huluim.com", "huluapp.com",
        "hulustream.com", "huluplus.com", "huluad.com"
      ],
      hosts: ["hulu.playback.edge.bamgrid.com"]
    },
    {
      name: "Twitch",
      suffixes: ["twitch.tv", "twitchcdn.net", "twitchsvc.net", "ext-twitch.tv", "ttvnw.net", "jtvnw.net"]
    },
    {
      name: "TikTok",
      suffixes: [
        "tiktok.com", "tiktokv.com", "tiktokv.us", "tiktokv.eu", "tiktokvapp.com",
        "tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokstaticb.com",
        "tiktokrow-cdn.com", "tiktokeu-cdn.com", "tiktok-row.net", "tik-tokapi.com",
        "ttlivecdn.com", "ttwstatic.com", "muscdn.com", "tiktokcdn.com.akamaized.net"
      ]
    },
    {
      name: "Spotify",
      suffixes: [
        "spotify.com", "spotifycdn.com", "spotifycdn.net", "scdn.co", "pscdn.co",
        "spoti.fi", "spotify.link", "spotify.com.edgesuite.net"
      ],
      hosts: [
        "audio-ak-spotify-com.akamaized.net", "audio4-ak-spotify-com.akamaized.net",
        "heads-ak-spotify-com.akamaized.net", "heads4-ak-spotify-com.akamaized.net", "spotify.map.fastly.net"
      ]
    }
  ];

  // 内置平台全部指向同一组。同步迁移旧脚本生成的独立组及其引用。
  const platforms = new Map([["流媒体", media], ["YouTube Music", media]]);
  for (const item of streaming) platforms.set(item.name, media);
  for (const [label, old] of previousNames) {
    if (platforms.has(label) && previousSites.has(old) && old !== media && !names.has(old)) {
      renamed.set(old, media);
    }
  }
  const entries = EXTRA_SITES.concat(streaming);
  for (const item of entries) {
    if (!item.name || (!list(item.hosts).length && !list(item.suffixes).length)) continue;
    if (!platforms.has(item.name)) {
      platforms.set(item.name, site(item.name, item.region || "FIRST"));
    }
    addRules(platforms.get(item.name), "DOMAIN", item.hosts);
  }
  for (const item of entries) {
    if (platforms.has(item.name)) addRules(platforms.get(item.name), "DOMAIN-SUFFIX", item.suffixes);
  }
  // 明确的 AI 网站与 AGY 进程统一走 AI-AGY 组，位于流媒体之后、通用 Google 规则之前。
  addRules(aiAgy, "DOMAIN-SUFFIX", [
    "chatgpt.com", "openai.com", "oaistatic.com", "oaiusercontent.com",
    "oaistatsig.com", "openaimerge.com", "sora.com", "anthropic.com", "claude.ai",
    "claude.com", "claudeusercontent.com", "perplexity.ai", "grok.com", "x.ai"
  ]);
  addRules(aiAgy, "PROCESS-NAME", [
    "Antigravity", "Antigravity.exe", "Antigravity IDE", "Antigravity IDE.exe",
    "antigravity-ide", "antigravity-ide.exe", "agy", "agy.exe"
  ]);
  // 沿用原脚本的 Google、登录、结账与共享资源范围。
  addRules(aiAgy, "DOMAIN-SUFFIX", [
    "ct.sendgrid.net",
    "intercom.io", "intercomcdn.com", "workos.com", "workoscdn.com",
    "launchgiftcards.com", "mycardterms.com", "bestbuy.com", "stripe.com",
    "stripe.network", "link.com", "google.com", "google.com.sg", "googleapis.com",
    "googleusercontent.com", "gstatic.com", "googleadservices.com", "google", "goog",
    "gvt1.com", "gvt2.com", "deepmind.com"
  ]);
  addRules(aiAgy, "DOMAIN", [
    "challenges.cloudflare.com", "humb.apple.com", "o207216.ingest.sentry.io",
    "o33249.ingest.sentry.io", "rum.browser-intake-datadoghq.com", "workos.imgix.net"
  ]);

  // 兼容旧脚本。其他订阅组、规则及最终 MATCH 保持原来的顺序。
  for (const domain of ["gemini.google.com", "generativelanguage.googleapis.com", "accounts.google.com"]) {
    replaced.add("DOMAIN-SUFFIX," + domain + "," + oldAI[1]);
  }
  const aliases = [];
  for (const old of oldAI) {
    if (names.has(old)) continue;
    if (sourceGroups.some(g => g && (g.name === old || list(g.proxies).includes(old))) ||
        sourceRules.some(rule => typeof rule === "string" && rule.split(",").includes(old))) {
      aliases.push({ name: old, type: "select", proxies: [aiAgy], hidden: true });
    }
  }
  // 重跑时清理已改名或删除的自定义网站留下的成对规则。
  for (let i = 0; i < sourceRules.length; ++i) {
    const rule = sourceRules[i];
    const split = typeof rule === "string" ? rule.lastIndexOf(",") : -1;
    if (split > 0 && previousSites.has(rule.slice(split + 1)) &&
        sourceRules[i + 1] === udpGuard(rule.slice(0, split))) {
      ++i;
    } else if (!replaced.has(rule)) {
      // 只替换规则的目标组，不修改匹配内容。
      const target = split > 0 ? rule.replace(/,no-resolve$/, "") : "";
      const pos = target.lastIndexOf(",") + 1;
      const next = renamed.get(target.slice(pos));
      rules.push(next ? rule.slice(0, pos) + next + rule.slice(target.length) : rule);
    }
  }
  // 让订阅默认 MATCH 主组（如三毛机场2.0）首位也接入 ⭐ 优质节点，实现单处切换全局联动。
  const matchRule = sourceRules.find(r => typeof r === "string" && /^MATCH,/i.test(r));
  const matchGroup = matchRule ? matchRule.split(",")[1].trim() : "";
  for (const group of keep) {
    if (list(group.proxies).some(n => renamed.has(n))) {
      group.proxies = unique(group.proxies.map(n => renamed.get(n) || n));
    }
    if (group.type === "select" && group.name === matchGroup) {
      group.proxies = unique([qualityName, ...list(group.proxies)]);
    }
    const selected = group["default-selected"];
    if (renamed.has(selected)) group["default-selected"] = renamed.get(selected);
  }
  config["proxy-groups"] = [qualityGroup, ...sites, ...regionGroups, ...aliases, ...keep];
  config.rules = rules;
  if (typeof console !== "undefined" && console.log) {
    console.log("[地区分流] 优质节点 " + qualityNodes.length + "，静态节点 " + nodes.length +
      "，其中待确认 " + other.nodes.length + "，外部代理集合 " + providers.length + "。");
  }
  return config;
}
