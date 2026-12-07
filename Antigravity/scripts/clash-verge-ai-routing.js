// Clash Verge Rev 全局扩展脚本（Global Extension Script）
// 作用：自动筛选美国节点构建 🇺🇸 AI-US-AUTO（fallback）与 Antigravity（select）策略组，
// 并将 Antigravity、ChatGPT/OpenAI、Google/Gemini 及相关支付/风控域名与进程路由至美国节点，
// 同时拦截未支持 UDP 的场景防止直连或回退泄漏。

function main(config) {
  const US_GROUP = "🇺🇸 AI-US-AUTO";
  const ANTIGRAVITY_GROUP = "Antigravity";
  const LEGACY_GROUP = "🇸🇬 AI-AUTO";
  const TEST_URL = "https://www.gstatic.com/generate_204";

  // 仅以城市命名的节点，可在确认出口后把完整节点名填入这里。
  const US_NODE_NAMES = new Set([
    // "洛杉矶 01",
  ]);
  const US_REGEX = /美国|美國|美西|美东|美東|🇺🇸|(?:^|[^a-z])(?:United[\s_-]*States|USA?|U\.S\.?(?:A\.?)?)(?![a-z])/i;
  const SG_REGEX = /新加坡|狮城|獅城|🇸🇬|(?:^|[^a-z])(?:Singapore|SGP?)(?![a-z])/i;

  const proxies = Array.isArray(config.proxies) ? config.proxies : [];
  const usNodes = [...new Set(proxies
    .map(proxy => proxy?.name)
    .filter(name => typeof name === "string" &&
      !SG_REGEX.test(name) && (US_NODE_NAMES.has(name) || US_REGEX.test(name))))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  // 缺少美国节点时拒绝命中这些规则的连接，订阅仍可加载。
  const usGroup = usNodes.length > 0
    ? {
      name: US_GROUP,
      type: "fallback",
      proxies: usNodes,
      url: TEST_URL,
      "expected-status": "204",
      interval: 120,
      timeout: 5000,
      lazy: false,
      "empty-fallback": "REJECT"
    }
    : { name: US_GROUP, type: "select", proxies: ["REJECT"] };

  const antigravityGroup = {
    name: ANTIGRAVITY_GROUP,
    type: "select",
    proxies: [US_GROUP, ...usNodes]
  };

  const sourceGroups = Array.isArray(config["proxy-groups"]) ? config["proxy-groups"] : [];
  const replacedGroups = new Set([US_GROUP, ANTIGRAVITY_GROUP, LEGACY_GROUP]);
  const groups = [usGroup, antigravityGroup];

  // 旧配置可能仍引用旧组名，将它作为指向美国组的隐藏别名。
  if (sourceGroups.some(group => group?.name === LEGACY_GROUP)) {
    groups.push({ name: LEGACY_GROUP, type: "select", proxies: [US_GROUP], hidden: true });
  }

  const antigravitySuffixes = [
    "antigravity.google",
    "antigravity.google.com"
  ];
  const antigravityHosts = [
    "antigravity-unleash.goog",
    "aicode.googleapis.com",
    "businessaicode.googleapis.com",
    "cloudcode-pa.googleapis.com",
    "daily-cloudcode-pa.googleapis.com",
    "feedback-pa.googleapis.com",
    "firebaselogging-pa.googleapis.com",
    "antigravity-cli-auto-updater-974169037036.us-central1.run.app",
    "antigravity-hub-auto-updater-974169037036.us-central1.run.app"
  ];

  const usSuffixes = [
    // ChatGPT、OpenAI 登录、静态资源、附件与产品页面。
    "chatgpt.com",
    "openai.com",
    "oaistatic.com",
    "oaiusercontent.com",
    "oaistatsig.com",
    "openaimerge.com",
    "sora.com",
    "ct.sendgrid.net",
    "intercom.io",
    "intercomcdn.com",
    "workos.com",
    "workoscdn.com",

    // 礼品卡结账服务、已知零售商、条款与支付依赖。
    "launchgiftcards.com",
    "mycardterms.com",
    "bestbuy.com",
    "stripe.com",
    "stripe.network",
    "link.com",

    // Google Search、Gemini、AI Studio、NotebookLM、Flow 与共享 API。
    "google.com",
    "google.com.sg",
    "googleapis.com",
    "googleusercontent.com",
    "gstatic.com",
    "googleadservices.com",
    "google",
    "goog",
    "gvt1.com",
    "gvt2.com",
    "deepmind.com"
  ];
  const usHosts = [
    "challenges.cloudflare.com",
    "humb.apple.com",
    "o207216.ingest.sentry.io",
    "o33249.ingest.sentry.io",
    "rum.browser-intake-datadoghq.com",
    "workos.imgix.net"
  ];
  const antigravityProcesses = [
    "Antigravity", "Antigravity.exe", "Antigravity IDE", "Antigravity IDE.exe",
    "antigravity-ide", "agy", "agy.exe"
  ];

  const routingRules = [
    ...antigravitySuffixes.map(domain => [`DOMAIN-SUFFIX,${domain}`, ANTIGRAVITY_GROUP]),
    ...antigravityHosts.map(domain => [`DOMAIN,${domain}`, ANTIGRAVITY_GROUP]),
    ...usSuffixes.map(domain => [`DOMAIN-SUFFIX,${domain}`, US_GROUP]),
    ...usHosts.map(domain => [`DOMAIN,${domain}`, US_GROUP]),
    ...antigravityProcesses.map(name => [`PROCESS-NAME,${name}`, ANTIGRAVITY_GROUP])
  ];
  const newRules = routingRules.flatMap(([matcher, group]) => [
    `${matcher},${group}`,
    // 当前美国节点不支持 UDP 时，阻止命中后面的订阅规则。
    `AND,((${matcher}),(NETWORK,UDP)),REJECT`
  ]);

  const sourceRules = Array.isArray(config.rules) ? config.rules : [];
  const generatedRules = new Set(newRules);
  const legacyRules = new Set([
    "chatgpt.com", "openai.com", "oaistatic.com", "oaiusercontent.com",
    "google.com", "google.com.sg", "googleapis.com", "gstatic.com",
    "googleusercontent.com", "googleadservices.com", "gemini.google.com",
    "generativelanguage.googleapis.com", "accounts.google.com"
  ].map(domain => `DOMAIN-SUFFIX,${domain},${LEGACY_GROUP}`));

  config["proxy-groups"] = [
    ...groups,
    ...sourceGroups.filter(group => !replacedGroups.has(group?.name))
  ];
  config.rules = [
    ...newRules,
    ...sourceRules.filter(rule => !generatedRules.has(rule) && !legacyRules.has(rule))
  ];

  console.log(usNodes.length > 0
    ? `[AI-US] 匹配到 ${usNodes.length} 个美国节点`
    : "[AI-US] 未匹配到美国节点，相关连接将被拒绝。请检查节点名称或 US_NODE_NAMES。");

  return config;
}
