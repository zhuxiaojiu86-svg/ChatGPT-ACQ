/*
 * ChatGPT-ACQ — passive read-only iOS response observer for Shadowrocket.
 *
 * Strictly observe-only: ALWAYS returns $done({}) so original responses pass
 * through byte-for-byte untouched. Never stores raw response bodies, prompts,
 * chat messages, cookies, credentials, authorization headers, or query strings.
 */
"use strict";

// BEGIN GENERATED OBSERVER CONFIG
/* Shared local observer configuration engine for runtime and report controller. */
function createChatGptObserverConfig(store) {
  "use strict";

  var KEY = "chatgpt.acq.config.v1";
  var RULE_LIMIT = 30;
  var ITEM_LIMIT = 300;
  var RECENT_LIMIT = 20;
  var DEFAULT_REVISION = "defaults-observe-v2";
  var DEFAULT_PROFILE = "balanced-observe";
  var READ_ERROR = "本地配置存储暂未就绪，本次保持响应原样并跳过写入。";
  var CONFIG_ERROR = "本地观察配置格式异常，当前暂停记录；请恢复默认后重新编辑。";
  var WRITE_ERROR = "保存结果未通过回读核对，请刷新页面查看当前配置。";
  var REVISION_ERROR = "配置已变化，本次未保存；页面已载入最新规则，请重新编辑。";
  var RULE_FIELDS = ["id", "action", "field", "match", "pattern", "label", "enabled"];
  var RECORD_FIELDS = ["schemaVersion", "revision", "updatedAt", "customized", "enabled", "profile", "rules"];

  function profiles() {
    return [
      {
        id: "strict-sku-only",
        title: "仅严格商品 ID（低噪声）",
        description: "只记录包含明确商品 ID / SKU 字段（如 product_id、sku、store_product_id）的 JSON 对象，关闭价格/套餐启发式提取。",
        allowHeuristic: false,
        allowTokenScan: false
      },
      {
        id: "balanced-observe",
        title: "标准平衡观察（默认）",
        description: "记录明确商品 ID 及结构化订阅定价对象（要求显式套餐字段配合价格或币种周期），过滤常见账单明细噪声。",
        allowHeuristic: true,
        allowTokenScan: false
      },
      {
        id: "broad-discovery",
        title: "宽泛发现模式（含非 JSON 文本扫描）",
        description: "在标准 JSON 提取之外，对响应文本副本解码转义点并扫描 com.openai.* / chatgpt.* 等候选编号，适合排查新接口。",
        allowHeuristic: true,
        allowTokenScan: true
      }
    ];
  }

  function findProfile(profileId) {
    var list = profiles();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === profileId) return list[i];
    }
    return null;
  }

  function hasFields(value, fields, allowExtra) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    return (allowExtra || Object.keys(value).length === fields.length) && fields.every(function (field) {
      return Object.prototype.hasOwnProperty.call(value, field);
    });
  }

  function hasControlChars(value) {
    return /[\x00-\x1f\x7f]/.test(value);
  }

  function validPattern(value, match) {
    if (typeof value !== "string") return false;
    if (value !== value.trim()) return false;
    var minLen = match === "prefix" ? 2 : 1;
    return value.length >= minLen && value.length <= 160 && !hasControlChars(value);
  }

  function validLabel(value) {
    return typeof value === "string" && value.length <= 40 && !hasControlChars(value);
  }

  function validTime(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$(?![\s\S])/.test(value) &&
      isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  }

  function invalidRules(error) {
    return { ok: false, rules: [], error: error };
  }

  function validateRules(value) {
    if (!Array.isArray(value) || value.length > RULE_LIMIT) {
      return invalidRules("规则列表最多保存 " + RULE_LIMIT + " 条。");
    }
    var rules = [];
    var ids = Object.create(null);
    var keys = Object.create(null);
    for (var index = 0; index < value.length; index += 1) {
      var rule = value[index];
      if (!hasFields(rule, RULE_FIELDS) ||
          typeof rule.id !== "string" || !/^[a-z][a-z0-9-]{0,39}$(?![\s\S])/.test(rule.id) ||
          (rule.action !== "highlight" && rule.action !== "ignore") ||
          (rule.field !== "productId" && rule.field !== "plan") ||
          (rule.match !== "exact" && rule.match !== "prefix") ||
          !validPattern(rule.pattern, rule.match) ||
          !validLabel(rule.label) ||
          typeof rule.enabled !== "boolean") {
        return invalidRules("规则字段不合法：匹配文本需为 1–160 字符（前缀至少 2 字符），标签不超过 40 字符且不含控制字符。");
      }
      if (ids[rule.id]) return invalidRules("规则标识重复，请刷新页面后重试。");
      var dedupe = rule.field + ":" + rule.match + ":" + rule.pattern.toLowerCase();
      if (keys[dedupe]) return invalidRules("相同字段与匹配方式的规则已存在，请直接编辑已有规则。");
      ids[rule.id] = true;
      keys[dedupe] = true;
      rules.push({
        id: rule.id,
        action: rule.action,
        field: rule.field,
        match: rule.match,
        pattern: rule.pattern,
        label: rule.label.trim(),
        enabled: rule.enabled
      });
    }
    return { ok: true, rules: rules, error: "" };
  }

  function randomHex(length) {
    var value = "";
    for (var index = 0; index < length; index += 1) value += Math.floor(Math.random() * 16).toString(16);
    return value;
  }

  function newId() {
    return "rule-" + randomHex(16);
  }

  function configState(status, revision, updatedAt, customized, enabled, profile, rules, error) {
    return {
      status: status,
      revision: revision,
      updatedAt: updatedAt,
      customized: customized,
      enabled: enabled,
      profile: profile,
      rules: rules,
      error: error,
      limit: RULE_LIMIT
    };
  }

  function failedState(status) {
    return configState(status, status, "", false, false, "", [], status === "invalid" ? CONFIG_ERROR : READ_ERROR);
  }

  function read() {
    var raw;
    try {
      if (!store || typeof store.read !== "function") return failedState("unavailable");
      raw = store.read(KEY);
    } catch (error) {
      return failedState("unavailable");
    }
    if (raw === null || typeof raw === "undefined" || raw === "") {
      return configState("default", DEFAULT_REVISION, "", false, true, DEFAULT_PROFILE, [], "");
    }
    try {
      if (typeof raw !== "string") return failedState("invalid");
      var saved = JSON.parse(raw);
      if (!hasFields(saved, RECORD_FIELDS, true) || saved.schemaVersion !== 1 ||
          typeof saved.revision !== "string" || !/^[a-f0-9]{48}$(?![\s\S])/.test(saved.revision) ||
          !validTime(saved.updatedAt) || typeof saved.customized !== "boolean" ||
          typeof saved.enabled !== "boolean" || !findProfile(saved.profile)) {
        return failedState("invalid");
      }
      var checked = validateRules(saved.rules);
      if (!checked.ok) return failedState("invalid");
      if (!saved.customized && (saved.enabled !== true || saved.profile !== DEFAULT_PROFILE || checked.rules.length !== 0)) {
        return failedState("invalid");
      }
      return configState(
        saved.customized ? "custom" : "default",
        saved.revision,
        saved.updatedAt,
        saved.customized,
        saved.customized ? saved.enabled : true,
        saved.customized ? saved.profile : DEFAULT_PROFILE,
        saved.customized ? checked.rules : [],
        ""
      );
    } catch (error) {
      return failedState("invalid");
    }
  }

  function saveResult(status, error, config) {
    return { ok: status === 200, status: status, error: error, config: config };
  }

  function save(expectedRevision, next, restore) {
    var current = read();
    if (current.status === "unavailable") return saveResult(503, READ_ERROR, current);
    if (typeof expectedRevision !== "string" || expectedRevision !== current.revision) {
      return saveResult(409, REVISION_ERROR, current);
    }
    if (current.status === "invalid" && restore !== true) return saveResult(400, CONFIG_ERROR, current);

    var nextEnabled = true;
    var nextProfile = DEFAULT_PROFILE;
    var checked = { ok: true, rules: [], error: "" };
    if (restore !== true) {
      if (!next || typeof next !== "object" || typeof next.enabled !== "boolean" || !findProfile(next.profile)) {
        return saveResult(400, "观察开关或模式未识别，请刷新管理页后重试。", current);
      }
      nextEnabled = next.enabled;
      nextProfile = next.profile;
      checked = validateRules(next.rules);
      if (!checked.ok) return saveResult(400, checked.error, current);
    }

    try {
      if (!store || typeof store.write !== "function") return saveResult(503, WRITE_ERROR, current);
    } catch (error) {
      return saveResult(503, WRITE_ERROR, current);
    }

    var revision = randomHex(48);
    if (revision === current.revision) {
      revision = revision.slice(0, 47) + ((parseInt(revision.charAt(47), 16) + 1) % 16).toString(16);
    }
    var saved = {
      schemaVersion: 1,
      revision: revision,
      updatedAt: new Date().toISOString(),
      customized: restore !== true,
      enabled: nextEnabled,
      profile: nextProfile,
      rules: checked.rules
    };
    var written = false;
    try {
      written = store.write(JSON.stringify(saved), KEY);
    } catch (error) {
      written = false;
    }
    var verified = read();
    if (!written ||
        verified.status !== (saved.customized ? "custom" : "default") ||
        verified.revision !== saved.revision ||
        verified.updatedAt !== saved.updatedAt ||
        verified.customized !== saved.customized ||
        verified.enabled !== saved.enabled ||
        verified.profile !== saved.profile ||
        JSON.stringify(verified.rules) !== JSON.stringify(saved.rules)) {
      return saveResult(503, WRITE_ERROR, verified);
    }
    return saveResult(200, "", verified);
  }

  function applyProfile(expectedRevision, profileId) {
    var current = read();
    if (current.status === "unavailable") return saveResult(503, READ_ERROR, current);
    if (typeof expectedRevision !== "string" || expectedRevision !== current.revision) {
      return saveResult(409, REVISION_ERROR, current);
    }
    if (current.status === "invalid") return saveResult(400, CONFIG_ERROR, current);
    if (!findProfile(profileId)) return saveResult(400, "观察模式不存在，请刷新管理页后重试。", current);
    return save(expectedRevision, {
      enabled: current.enabled,
      profile: profileId,
      rules: current.rules
    }, false);
  }

  function setEnabled(expectedRevision, enabled) {
    var current = read();
    if (current.status === "unavailable") return saveResult(503, READ_ERROR, current);
    if (typeof expectedRevision !== "string" || expectedRevision !== current.revision) {
      return saveResult(409, REVISION_ERROR, current);
    }
    if (current.status === "invalid") return saveResult(400, CONFIG_ERROR, current);
    if (typeof enabled !== "boolean") return saveResult(400, "开关状态未识别，请刷新管理页后重试。", current);
    return save(expectedRevision, {
      enabled: enabled,
      profile: current.profile,
      rules: current.rules
    }, false);
  }

  function bestFieldRule(value, field, rules) {
    if (typeof value !== "string" || !value) return null;
    var lowered = value.toLowerCase();
    var prefixMatch = null;
    for (var i = 0; i < rules.length; i += 1) {
      var rule = rules[i];
      if (!rule.enabled || rule.field !== field) continue;
      var pat = rule.pattern.toLowerCase();
      if (rule.match === "exact" && lowered === pat) return rule;
      if (rule.match === "prefix" && lowered.indexOf(pat) === 0 &&
          (!prefixMatch || pat.length > prefixMatch.pattern.length)) {
        prefixMatch = rule;
      }
    }
    return prefixMatch;
  }

  // Evaluate classification/filter rules: productId match beats plan match; exact beats longest prefix.
  function evaluateItem(item, state) {
    if (!item || !state || (state.status !== "default" && state.status !== "custom") || !Array.isArray(state.rules)) {
      return { ignored: false, action: "", label: "", ruleId: "" };
    }
    var byProduct = bestFieldRule(item.productId, "productId", state.rules);
    var byPlan = bestFieldRule(item.plan, "plan", state.rules);
    var winner = null;
    if (byProduct && byPlan) {
      if (byProduct.match === "exact" || byPlan.match !== "exact") winner = byProduct;
      else winner = byPlan;
    } else {
      winner = byProduct || byPlan;
    }
    if (!winner) return { ignored: false, action: "", label: "", ruleId: "" };
    return {
      ignored: winner.action === "ignore",
      action: winner.action,
      label: winner.action === "highlight" ? (winner.label || "已标记") : (winner.label || "已过滤"),
      ruleId: winner.id
    };
  }

  return {
    key: KEY,
    ruleLimit: RULE_LIMIT,
    itemLimit: ITEM_LIMIT,
    recentLimit: RECENT_LIMIT,
    defaultProfile: DEFAULT_PROFILE,
    profiles: profiles,
    findProfile: findProfile,
    validateRules: validateRules,
    newId: newId,
    read: read,
    save: save,
    applyProfile: applyProfile,
    setEnabled: setEnabled,
    evaluateItem: evaluateItem
  };
}
// END GENERATED OBSERVER CONFIG

(function () {
  var VERSION = "chatgpt-acq-v0.2.0";
  var STORE_KEY = "chatgpt.acq.observations.v1";
  var MAX_BODY_LENGTH = 2000000;
  var MAX_EVENT_COUNT = 9007199254740991;

  var ALLOWED_HOSTS = {
    "api.openai.com": true,
    "chatgpt.com": true,
    "ios.chat.openai.com": true
  };

  var VALID_PARSE_MODES = {
    "json": true,
    "token": true,
    "json+token": true,
    "non-json": true,
    "none": true
  };

  var PRODUCT_KEYS = [
    "product_id", "productId", "sku",
    "store_product_id", "storeProductId",
    "apple_product_id", "appleProductId",
    "ios_product_id", "iosProductId",
    "app_store_product_id", "appStoreProductId",
    "iap_product_id", "iapProductId",
    "offer_id", "offerId", "price_id", "priceId"
  ];
  var PLAN_KEYS = [
    "plan_id", "planId", "plan_type", "planType",
    "subscription_plan", "subscriptionPlan",
    "tier", "plan_name", "planName",
    "entitlement_id", "entitlementId",
    "package_id", "packageId"
  ];
  var DISPLAY_NAME_KEYS = ["display_name", "displayName", "title", "name"];
  var PRICE_KEYS = [
    "display_price", "displayPrice",
    "localized_price", "localizedPrice",
    "formatted_price", "formattedPrice",
    "price", "unit_amount", "unitAmount",
    "price_amount", "priceAmount", "amount"
  ];
  var NESTED_PRICE_KEYS = [
    "formatted", "display_price", "displayPrice",
    "localized_price", "localizedPrice",
    "amount", "unit_amount", "unitAmount", "value"
  ];
  var CURRENCY_KEYS = [
    "currency", "currency_code", "currencyCode",
    "price_currency", "priceCurrency"
  ];
  var PERIOD_KEYS = [
    "billing_period", "billingPeriod",
    "subscription_period", "subscriptionPeriod",
    "billing_interval", "billingInterval",
    "interval", "period", "duration"
  ];
  var COUNTRY_KEYS = [
    "storefront", "storefront_country", "storefrontCountry",
    "country_code", "countryCode", "country", "region", "market"
  ];

  function passThrough() {
    $done({});
  }

  function extractHostAndPath(requestUrl) {
    var match = /^https:\/\/([^\/?#]+)(\/[^?#]*)?/i.exec(requestUrl);
    if (!match) return null;
    return {
      host: match[1].toLowerCase(),
      pathname: match[2] || "/"
    };
  }

  function isSensitive(text) {
    if (!text) return false;
    return /^(?:sk-|sess-|ghp_|pk_live_|rk_live_|whsec_)/i.test(text) ||
      /^Bearer\s+/i.test(text) ||
      /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(text) ||
      /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text);
  }

  function safeScalar(value, maxLen) {
    if (value === null || typeof value === "undefined") return "";
    if (typeof value !== "string" && typeof value !== "number") return "";
    var text = String(value).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, maxLen || 120);
    if (!text || isSensitive(text)) return "";
    return text;
  }

  function pick(obj, keys, maxLen) {
    for (var i = 0; i < keys.length; i += 1) {
      if (obj && Object.prototype.hasOwnProperty.call(obj, keys[i])) {
        var value = safeScalar(obj[keys[i]], maxLen);
        if (value) return value;
      }
    }
    return "";
  }

  function safeRoute(pathname) {
    var clean = String(pathname || "/").replace(/\/+$/, "") || "/";
    if (clean === "/") return "/";
    var segments = clean.slice(1).split("/").filter(Boolean);
    var out = [];
    for (var i = 0; i < segments.length && out.length < 4; i += 1) {
      var seg = segments[i];
      var looksLikeId =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) ||
        /^[0-9a-f]{8,}$/i.test(seg) ||
        /^(?:sub|cs|cus|inv|in|org|user|usr|sess|pi|pm|ch|evt|acct|tok|key|pay|req)[_-][A-Za-z0-9_-]{3,}$/i.test(seg) ||
        /\d{6,}/.test(seg) ||
        (seg.length > 24 && /\d/.test(seg)) ||
        !/^[A-Za-z][A-Za-z0-9._-]{0,29}$/.test(seg);
      out.push(looksLikeId ? ":id" : seg.toLowerCase());
    }
    return out.length ? "/" + out.join("/") : "[其他匹配路径]";
  }

  function priorCount(value) {
    var number = Number(value);
    return isFinite(number) && number > 0 ? Math.floor(number) : 0;
  }

  function validTime(value) {
    return typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
      isFinite(Date.parse(value));
  }

  function responseStatus(bodyType, candidateCount, addedCount, omittedCount) {
    if (bodyType === "non-text") return "non-text";
    if (bodyType === "oversized") return "oversized";
    if (addedCount > 0) return "new-items";
    if (omittedCount > 0) return "limit-reached";
    return candidateCount > 0 ? "known-items" : "no-items";
  }

  function sanitizeOldEvent(row, itemLimit) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    if (!validTime(row.at)) return null;
    if (typeof row.host !== "string" || !ALLOWED_HOSTS[row.host]) return null;
    if (typeof row.route !== "string" || !row.route || row.route.length > 140) return null;
    if (row.bodyType !== "text" && row.bodyType !== "non-text" && row.bodyType !== "oversized") return null;
    if (!VALID_PARSE_MODES[row.parseMode]) return null;

    function bounded(value, max) {
      if (typeof value !== "number" || !isFinite(value)) return null;
      return Math.max(0, Math.min(max, Math.floor(value)));
    }
    var candidateCount = bounded(row.candidateCount, MAX_EVENT_COUNT);
    if (candidateCount === null) return null;
    var addedCount = bounded(row.addedCount, Math.min(itemLimit, candidateCount));
    if (addedCount === null) return null;
    var omittedCount = bounded(row.omittedCount, candidateCount - addedCount);
    if (omittedCount === null) return null;
    var ignoredCount = bounded(typeof row.ignoredCount === "number" ? row.ignoredCount : 0, MAX_EVENT_COUNT);
    if (ignoredCount === null) return null;

    var expectedStatus = row.status === "config-error" ? "config-error" :
      responseStatus(row.bodyType, candidateCount, addedCount, omittedCount);
    if (row.status !== expectedStatus) return null;
    return {
      at: row.at,
      host: row.host,
      route: row.route,
      bodyType: row.bodyType,
      parseMode: row.parseMode,
      status: row.status,
      candidateCount: candidateCount,
      addedCount: addedCount,
      omittedCount: omittedCount,
      ignoredCount: ignoredCount
    };
  }

  function stripXssi(text) {
    var trimmed = text.replace(/^\uFEFF/, "").trim();
    if (trimmed.indexOf(")]}'") === 0) {
      trimmed = trimmed.replace(/^\)\]\}'(?:,)?\s*/, "");
    }
    return trimmed;
  }

  function walkJson(node, out, depth, allowHeuristic) {
    if (!node || depth > 10 || out.length >= 120) return;
    if (Array.isArray(node)) {
      for (var a = 0; a < node.length; a += 1) {
        walkJson(node[a], out, depth + 1, allowHeuristic);
      }
      return;
    }
    if (typeof node !== "object") return;

    var productId = pick(node, PRODUCT_KEYS, 120);
    var explicitPlan = pick(node, PLAN_KEYS, 80);
    var price = pick(node, PRICE_KEYS, 40);
    var currency = pick(node, CURRENCY_KEYS, 16);
    if (!price && node.price && typeof node.price === "object" && !Array.isArray(node.price)) {
      price = pick(node.price, NESTED_PRICE_KEYS, 40);
      if (!currency) currency = pick(node.price, CURRENCY_KEYS, 16);
    }
    var period = pick(node, PERIOD_KEYS, 40);
    var country = pick(node, COUNTRY_KEYS, 24);

    var shouldRecord = !!productId ||
      (allowHeuristic && !!explicitPlan && (!!price || (!!period && !!currency)));

    if (shouldRecord) {
      var plan = explicitPlan || pick(node, DISPLAY_NAME_KEYS, 80);
      out.push({
        source: "json",
        productId: productId,
        plan: plan,
        price: price,
        currency: currency ? currency.toUpperCase() : "",
        period: period,
        storefront: country ? country.toUpperCase() : ""
      });
    }

    var keys = Object.keys(node);
    for (var i = 0; i < keys.length; i += 1) {
      var child = node[keys[i]];
      if (child && typeof child === "object") {
        walkJson(child, out, depth + 1, allowHeuristic);
      }
    }
  }

  function scanDiscoveryTokens(bodyText, out) {
    // Decode escaped dots on a discovery copy only; original response is never modified.
    var decoded = bodyText.replace(/\\u002e|\\x2e|&#0*46;|&#x0*2e;|&period;/gi, ".");
    var regex = /(^|[^A-Za-z0-9._@%\/-])((?:com\.openai\.|com\.chatgpt\.|openai\.ios\.|chatgpt\.ios\.)[A-Za-z0-9._-]{2,120})(?=$|[^A-Za-z0-9._-])/g;
    var assetSuffix = /\.(?:js|mjs|cjs|css|png|jpe?g|gif|svg|webp|ico|json|html?|xml|map|woff2?|ttf|mp3|mp4|wav|pdf)$/i;
    var seen = Object.create(null);
    var match;
    while ((match = regex.exec(decoded)) !== null && out.length < 120) {
      var token = match[2];
      if (!token || token.charAt(token.length - 1) === ".") continue;
      if (assetSuffix.test(token) || /^com\.openai\.com$/i.test(token) || isSensitive(token)) continue;
      if (seen[token]) continue;
      seen[token] = true;
      out.push({
        source: "token",
        productId: token,
        plan: "",
        price: "",
        currency: "",
        period: "",
        storefront: ""
      });
    }
  }

  function buildSignature(item) {
    return [
      item.productId,
      item.plan,
      item.price,
      item.currency,
      item.period,
      item.storefront
    ].join("|");
  }

  var url = typeof $request === "object" && $request && typeof $request.url === "string" ? $request.url : "";
  var parsedUrl = extractHostAndPath(url);
  if (!parsedUrl || !ALLOWED_HOSTS[parsedUrl.host]) {
    passThrough();
    return;
  }
  if (parsedUrl.host === "chatgpt.com" && /^\/chatgpt-acq-report\/?$/i.test(parsedUrl.pathname)) {
    passThrough();
    return;
  }
  if (/(?:^|\/)(?:conversation|conversations|chat\/completions|audio|images|files)(?:\/|$)/i.test(parsedUrl.pathname)) {
    passThrough();
    return;
  }
  var relevant = /(?:billing|subscription|subscriptions|product|products|purchase|purchases|storekit|pricing|plan|plans|entitlement|entitlements|checkout|iap|offer|offers|payment|payments|accounts\/check)/i.test(parsedUrl.pathname);
  if (!relevant) {
    passThrough();
    return;
  }

  try {
    var storage = typeof $persistentStore !== "undefined" ? $persistentStore : null;
    var configEngine = createChatGptObserverConfig(storage);
    var config = configEngine.read();
    var configError = config.status === "invalid" || config.status === "unavailable";

    if (!configError && !config.enabled) {
      console.log("[chatgpt-acq] " + VERSION + " status=paused route=" + safeRoute(parsedUrl.pathname));
      passThrough();
      return;
    }

    var now = new Date().toISOString();
    var saved = {};
    try {
      if (storage && typeof storage.read === "function") {
        saved = JSON.parse(storage.read(STORE_KEY) || "{}");
      }
    } catch (readErr) {
      saved = {};
    }
    if (!saved || saved.schemaVersion !== 1) saved = {};

    var itemLimit = configEngine.itemLimit;
    var recentLimit = configEngine.recentLimit;
    var bySig = Object.create(null);
    var signatures = [];
    var oldItems = Array.isArray(saved.items) ? saved.items : [];
    oldItems.slice(0, itemLimit).forEach(function (row) {
      if (!row || typeof row !== "object") return;
      var cleaned = {
        source: row.source === "token" ? "token" : "json",
        productId: safeScalar(row.productId, 120),
        plan: safeScalar(row.plan, 80),
        price: safeScalar(row.price, 40),
        currency: safeScalar(row.currency, 16).toUpperCase(),
        period: safeScalar(row.period, 40),
        storefront: safeScalar(row.storefront, 24).toUpperCase()
      };
      if (!cleaned.productId && !cleaned.plan) return;
      var sig = buildSignature(cleaned);
      if (bySig[sig]) return;
      bySig[sig] = {
        signature: sig,
        source: cleaned.source,
        productId: cleaned.productId,
        plan: cleaned.plan,
        price: cleaned.price,
        currency: cleaned.currency,
        period: cleaned.period,
        storefront: cleaned.storefront,
        count: priorCount(row.count) || 1,
        firstSeen: validTime(row.firstSeen) ? row.firstSeen : now,
        lastSeen: validTime(row.lastSeen) ? row.lastSeen : now
      };
      signatures.push(sig);
    });

    var recentResponses = [];
    var oldRecent = Array.isArray(saved.recentResponses) ? saved.recentResponses : [];
    oldRecent.slice(-recentLimit).forEach(function (row) {
      var event = sanitizeOldEvent(row, itemLimit);
      if (event) recentResponses.push(event);
    });

    var route = safeRoute(parsedUrl.pathname);
    var body = typeof $response === "object" && $response ? $response.body : undefined;
    var scannedDelta = 0;
    var matchedDelta = 0;
    var nonTextDelta = 0;
    var nonJsonDelta = 0;
    var oversizedDelta = 0;
    var ignoredDelta = 0;
    var truncated = saved.truncated === true;

    var bodyType = typeof body === "string" ? "text" : "non-text";
    var parseMode = "none";
    var status = "no-items";
    var candidateCount = 0;
    var addedCount = 0;
    var omittedCount = 0;

    if (configError) {
      status = "config-error";
    } else if (typeof body !== "string") {
      bodyType = "non-text";
      nonTextDelta = 1;
      status = "non-text";
    } else if (body.length > MAX_BODY_LENGTH) {
      bodyType = "oversized";
      scannedDelta = 1;
      oversizedDelta = 1;
      status = "oversized";
    } else {
      scannedDelta = 1;
      var profile = configEngine.findProfile(config.profile) || configEngine.profiles()[1];
      var rawFound = [];
      var cleanedText = stripXssi(body);
      var parsedOk = false;
      if (cleanedText && (cleanedText.charAt(0) === "{" || cleanedText.charAt(0) === "[")) {
        try {
          var parsedJson = JSON.parse(cleanedText);
          parsedOk = true;
          parseMode = "json";
          walkJson(parsedJson, rawFound, 0, profile.allowHeuristic);
        } catch (jsonErr) {
          parsedOk = false;
        }
      }
      if (!parsedOk) {
        parseMode = "non-json";
        nonJsonDelta = 1;
      }
      if (profile.allowTokenScan) {
        var beforeToken = rawFound.length;
        scanDiscoveryTokens(body, rawFound);
        if (parsedOk && rawFound.length > beforeToken) parseMode = "json+token";
        else if (!parsedOk) parseMode = "token";
      }

      var responseUnique = Object.create(null);
      for (var r = 0; r < rawFound.length; r += 1) {
        var cand = rawFound[r];
        var verdict = configEngine.evaluateItem(cand, config);
        if (verdict.ignored) {
          ignoredDelta += 1;
          continue;
        }
        var sigKey = buildSignature(cand);
        if (responseUnique[sigKey]) continue;
        responseUnique[sigKey] = true;
        candidateCount += 1;

        if (bySig[sigKey]) {
          bySig[sigKey].count += 1;
          bySig[sigKey].lastSeen = now;
        } else if (signatures.length >= itemLimit) {
          truncated = true;
          omittedCount += 1;
        } else {
          bySig[sigKey] = {
            signature: sigKey,
            source: cand.source,
            productId: cand.productId,
            plan: cand.plan,
            price: cand.price,
            currency: cand.currency,
            period: cand.period,
            storefront: cand.storefront,
            count: 1,
            firstSeen: now,
            lastSeen: now
          };
          signatures.push(sigKey);
          addedCount += 1;
        }
      }

      if (candidateCount > 0) matchedDelta = 1;
      status = responseStatus(bodyType, candidateCount, addedCount, omittedCount);
    }

    recentResponses.push({
      at: now,
      host: parsedUrl.host,
      route: route,
      bodyType: bodyType,
      parseMode: parseMode,
      status: status,
      candidateCount: candidateCount,
      addedCount: addedCount,
      omittedCount: omittedCount,
      ignoredCount: ignoredDelta
    });

    var state = {
      schemaVersion: 1,
      version: VERSION,
      profile: config.profile || "",
      configRevision: config.revision,
      updatedAt: now,
      scannedResponses: priorCount(saved.scannedResponses) + scannedDelta,
      matchedResponses: priorCount(saved.matchedResponses) + matchedDelta,
      nonTextResponses: priorCount(saved.nonTextResponses) + nonTextDelta,
      nonJsonResponses: priorCount(saved.nonJsonResponses) + nonJsonDelta,
      oversizedResponses: priorCount(saved.oversizedResponses) + oversizedDelta,
      ignoredHits: priorCount(saved.ignoredHits) + ignoredDelta,
      limit: itemLimit,
      truncated: truncated,
      recentResponses: recentResponses.slice(-recentLimit),
      items: signatures.sort().map(function (sig) { return bySig[sig]; })
    };

    var stored = false;
    try {
      if (storage && typeof storage.write === "function") {
        stored = !!storage.write(JSON.stringify(state), STORE_KEY);
      }
    } catch (writeErr) {
      stored = false;
    }

    console.log("[chatgpt-acq] " + VERSION + " profile=" + (config.profile || "none") +
      " route=" + route + " parse=" + parseMode + " status=" + status +
      " candidates=" + candidateCount + " added=" + addedCount +
      " omitted=" + omittedCount + " ignored=" + ignoredDelta +
      " saved=" + (stored ? "yes" : "no"));
  } catch (e) {
    console.log("[chatgpt-acq] observation error; passing response through unchanged");
  }

  passThrough();
})();
