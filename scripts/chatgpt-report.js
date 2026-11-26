/*
 * ChatGPT-ACQ — local zero-JS report and configuration controller.
 * Open https://chatgpt.com/chatgpt-acq-report in Safari while Shadowrocket is active.
 */
"use strict";

(function () {
  var ROOT = "https://chatgpt.com/chatgpt-acq-report";
  var VERSION = "v0.2.0";
  var COLLECTOR_VERSION = "chatgpt-acq-v0.2.0";
  var OBS_KEY = "chatgpt.acq.observations.v1";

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

  var url = typeof $request === "object" && $request && typeof $request.url === "string" ? $request.url : "";
  if (!/^https:\/\/chatgpt\.com\/chatgpt-acq-report\/?(?:\?|$)/i.test(url)) {
    $done({});
    return;
  }

  var headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-ChatGPT-ACQ-Version": VERSION,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action " + ROOT
  };

  function query(name) {
    var qIndex = url.indexOf("?");
    if (qIndex < 0) return null;
    var pieces = url.slice(qIndex + 1).split("#")[0].split("&");
    for (var i = 0; i < pieces.length; i += 1) {
      var at = pieces[i].indexOf("=");
      try {
        var key = decodeURIComponent((at < 0 ? pieces[i] : pieces[i].slice(0, at)).replace(/\+/g, " "));
        if (key === name) {
          return decodeURIComponent((at < 0 ? "" : pieces[i].slice(at + 1)).replace(/\+/g, " "));
        }
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  function requestHeader(name) {
    var source = $request.headers;
    if (!source || typeof source !== "object") return undefined;
    var names = Object.keys(source).filter(function (key) { return key.toLowerCase() === name; });
    if (!names.length) return undefined;
    return names.length === 1 && typeof source[names[0]] === "string" ? source[names[0]] : null;
  }

  function problem(code, message) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    $done({ response: { status: code, headers: headers, body: JSON.stringify({ error: message }) } });
  }

  function parseForm(value) {
    var out = Object.create(null);
    var allowed = ["action", "revision", "id", "profile", "enabled", "ruleAction", "field", "match", "pattern", "label"];
    if (!value) return { ok: false, error: "表单正文为空，请重新提交。" };
    var parts = value.split("&");
    for (var i = 0; i < parts.length; i += 1) {
      var at = parts[i].indexOf("=");
      var key;
      var val;
      try {
        key = decodeURIComponent((at < 0 ? parts[i] : parts[i].slice(0, at)).replace(/\+/g, " "));
        val = decodeURIComponent((at < 0 ? "" : parts[i].slice(at + 1)).replace(/\+/g, " "));
      } catch (error) {
        return { ok: false, error: "表单编码异常，请重新填写后提交。" };
      }
      if (allowed.indexOf(key) === -1 || Object.prototype.hasOwnProperty.call(out, key)) {
        return { ok: false, error: "表单字段重复或未识别，请重新打开报告页。" };
      }
      out[key] = val;
    }
    return { ok: true, fields: out };
  }

  var method = typeof $request.method === "undefined" ? "GET" : String($request.method).toUpperCase();
  if ((method !== "GET" && method !== "POST") ||
      (method === "GET" && (query("action") !== null || query("clear") !== null))) {
    headers.Allow = "GET, POST";
    problem(405, "配置变更与记录清空请使用本页按钮通过 POST 表单提交。");
    return;
  }

  var exportJSON = method === "GET" && query("format") === "json";
  var storage = typeof $persistentStore !== "undefined" ? $persistentStore : null;
  var storageAvailable = !!(storage && typeof storage.read === "function");
  var engine = createChatGptObserverConfig(storage);
  var config = engine.read();
  var profileCatalog = engine.profiles();

  var responseStatus = 200;
  var actionError = "";
  var formDraft = null;

  function hasExactKeys(obj, keys) {
    return Object.keys(obj).length === keys.length && keys.every(function (k) {
      return Object.prototype.hasOwnProperty.call(obj, k);
    });
  }

  function handlePost(fields) {
    if (fields.action === "clear") {
      if (!hasExactKeys(fields, ["action"])) {
        return { ok: false, status: 400, error: "清空表单字段未识别，请重新打开报告页。" };
      }
      if (!storage || typeof storage.write !== "function" || typeof storage.read !== "function") {
        return { ok: false, status: 503, error: "本地存储接口暂未就绪，未能清空记录。" };
      }
      var cleared = false;
      try {
        cleared = !!storage.write("{}", OBS_KEY) && storage.read(OBS_KEY) === "{}";
      } catch (error) {
        cleared = false;
      }
      if (!cleared) return { ok: false, status: 503, error: "记录清空未通过回读核对，请刷新页面核实。" };
      return { ok: true, notice: "cleared" };
    }

    if (fields.action === "profile") {
      if (!hasExactKeys(fields, ["action", "revision", "profile"])) {
        return { ok: false, status: 400, error: "模式表单字段未识别，请重新打开报告页。" };
      }
      var profileRes = engine.applyProfile(fields.revision, fields.profile);
      return profileRes.ok ? { ok: true, notice: "profile" } : profileRes;
    }

    if (fields.action === "toggle") {
      if (!hasExactKeys(fields, ["action", "revision", "enabled"]) ||
          (fields.enabled !== "1" && fields.enabled !== "0")) {
        return { ok: false, status: 400, error: "开关表单字段未识别，请重新打开报告页。" };
      }
      var nextEnabled = fields.enabled === "1";
      var toggleRes = engine.setEnabled(fields.revision, nextEnabled);
      return toggleRes.ok ? { ok: true, notice: nextEnabled ? "resumed" : "paused" } : toggleRes;
    }

    if (fields.action === "reset") {
      if (!hasExactKeys(fields, ["action", "revision"])) {
        return { ok: false, status: 400, error: "恢复默认表单字段未识别，请重新打开报告页。" };
      }
      var resetRes = engine.save(fields.revision, null, true);
      return resetRes.ok ? { ok: true, notice: "reset" } : resetRes;
    }

    if (fields.action === "delete" || fields.action === "upsert") {
      if (fields.revision !== config.revision) {
        return { ok: false, status: 409, error: "配置已变化，本次未保存；页面已载入最新规则，请重新编辑。" };
      }
      if (config.status !== "default" && config.status !== "custom") {
        return {
          ok: false,
          status: config.status === "unavailable" ? 503 : 409,
          error: "当前本地配置未就绪，请先恢复默认后再编辑规则。"
        };
      }
      var id = fields.id || "";
      var rules = config.rules.slice();
      var index = -1;
      rules.forEach(function (rule, pos) { if (rule.id === id) index = pos; });
      if (id && index === -1) {
        return { ok: false, status: 400, error: "这条规则已不存在，请刷新页面后重试。" };
      }
      if (fields.action === "delete") {
        if (index === -1) return { ok: false, status: 400, error: "请从已有规则的删除按钮提交。" };
        rules.splice(index, 1);
        var delRes = engine.save(fields.revision, { enabled: config.enabled, profile: config.profile, rules: rules }, false);
        return delRes.ok ? { ok: true, notice: "deleted" } : delRes;
      }

      formDraft = {
        id: id,
        action: fields.ruleAction || "",
        field: fields.field || "",
        match: fields.match || "",
        pattern: typeof fields.pattern === "string" ? fields.pattern.trim() : "",
        label: typeof fields.label === "string" ? fields.label.trim() : "",
        enabled: fields.enabled === "1"
      };
      if (typeof fields.enabled !== "undefined" && fields.enabled !== "1") {
        return { ok: false, status: 400, error: "启用状态未识别，请重新勾选后保存。" };
      }
      var nextRule = {
        id: id || engine.newId(),
        action: formDraft.action,
        field: formDraft.field,
        match: formDraft.match,
        pattern: formDraft.pattern,
        label: formDraft.label,
        enabled: formDraft.enabled
      };
      if (index < 0) rules.push(nextRule); else rules[index] = nextRule;
      var saveRes = engine.save(fields.revision, { enabled: config.enabled, profile: config.profile, rules: rules }, false);
      return saveRes.ok ? { ok: true, notice: "saved" } : saveRes;
    }

    return { ok: false, status: 400, error: "表单操作未识别，请重新打开报告页。" };
  }

  if (method === "POST") {
    // Only these request metadata fields are read; cookies and authorization are never accessed.
    var origin = requestHeader("origin");
    var fetchSite = requestHeader("sec-fetch-site");
    if (typeof origin !== "string" || origin.toLowerCase() !== "https://chatgpt.com" ||
        (typeof fetchSite !== "undefined" && (typeof fetchSite !== "string" || fetchSite.toLowerCase() !== "same-origin"))) {
      problem(403, "请从本机 ChatGPT-ACQ 报告页提交修改，并保持 Shadowrocket 模块开启。");
      return;
    }
    var contentType = requestHeader("content-type");
    if (typeof contentType !== "string" ||
        !/^application\/x-www-form-urlencoded(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(contentType)) {
      problem(415, "保存请求需要使用页面内的原生表单格式。");
      return;
    }
    var body = $request.body;
    if (typeof body !== "string") {
      problem(400, "未收到表单正文；请确认模块中报告脚本已启用 requires-body=1。");
      return;
    }
    try {
      if (body.length > 20000 || encodeURIComponent(body).replace(/%[0-9A-F]{2}/g, "x").length > 20000) {
        problem(413, "本次表单超过 20KB，请分条保存规则。");
        return;
      }
    } catch (error) {
      problem(400, "表单编码异常，请重新填写后提交。");
      return;
    }
    var parsed = parseForm(body);
    if (!parsed.ok) {
      problem(400, parsed.error);
      return;
    }
    var outcome = handlePost(parsed.fields);
    if (outcome.ok) {
      headers.Location = ROOT + "?notice=" + outcome.notice;
      $done({ response: { status: 303, headers: headers, body: "" } });
      return;
    }
    responseStatus = outcome.status || 400;
    actionError = outcome.error || "操作未能完成，请重试。";
    config = engine.read();
    if (responseStatus === 409) formDraft = null;
  }

  function loadObservations() {
    if (!storageAvailable) return {};
    try {
      var raw = storage.read(OBS_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && parsed.schemaVersion === 1 ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function text(value, maxLen) {
    return typeof value === "string" ? value.slice(0, maxLen || 120) : "";
  }

  function count(value) {
    var num = Number(value);
    return isFinite(num) && num > 0 ? Math.floor(num) : 0;
  }

  var EVENT_STATUS_LABELS = {
    "new-items": "发现并录入新候选",
    "known-items": "收到响应，与已有候选重复",
    "no-items": "收到响应，未发现商品元数据",
    "limit-reached": "发现新候选，已达 300 条上限",
    "non-text": "收到非文本响应",
    "oversized": "响应超过 2MB 安全上限已跳过",
    "config-error": "本地配置异常，本次跳过写入"
  };

  var ALLOWED_HOSTS = {
    "api.openai.com": true,
    "chatgpt.com": true,
    "ios.chat.openai.com": true
  };

  function sanitizeItems(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    return rawItems.slice(0, engine.itemLimit).filter(function (item) {
      return item && typeof item === "object" && (typeof item.productId === "string" || typeof item.plan === "string");
    }).map(function (item) {
      var normalized = {
        source: item.source === "token" ? "token" : "json",
        productId: text(item.productId, 120),
        plan: text(item.plan, 80),
        price: text(item.price, 40),
        currency: text(item.currency, 16),
        period: text(item.period, 40),
        storefront: text(item.storefront, 24),
        count: count(item.count) || 1,
        firstSeen: text(item.firstSeen, 32),
        lastSeen: text(item.lastSeen, 32)
      };
      var verdict = engine.evaluateItem(normalized, config);
      normalized.ruleAction = verdict.action;
      normalized.ruleLabel = verdict.label;
      return normalized;
    });
  }

  function sanitizeRecent(rawRecent) {
    if (!Array.isArray(rawRecent)) return [];
    return rawRecent.slice(-engine.recentLimit).filter(function (ev) {
      return ev && typeof ev === "object" &&
        typeof ev.at === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(ev.at) &&
        Object.prototype.hasOwnProperty.call(EVENT_STATUS_LABELS, ev.status);
    }).map(function (ev) {
      return {
        at: ev.at,
        host: ALLOWED_HOSTS[ev.host] ? ev.host : "[未知主机]",
        route: text(ev.route, 140) || "[其他匹配路径]",
        bodyType: ev.bodyType === "non-text" || ev.bodyType === "oversized" ? ev.bodyType : "text",
        parseMode: text(ev.parseMode, 20) || "none",
        status: ev.status,
        candidateCount: count(ev.candidateCount),
        addedCount: count(ev.addedCount),
        omittedCount: count(ev.omittedCount),
        ignoredCount: count(ev.ignoredCount)
      };
    });
  }

  var obsRaw = loadObservations();
  var items = sanitizeItems(obsRaw.items);
  var recentResponses = sanitizeRecent(obsRaw.recentResponses);
  var report = {
    schemaVersion: 1,
    mode: "observe-only",
    reportVersion: VERSION,
    storageAvailable: storageAvailable,
    config: {
      status: config.status,
      revision: config.revision,
      updatedAt: config.updatedAt,
      customized: config.customized,
      enabled: config.enabled,
      profile: config.profile,
      limit: config.limit,
      error: config.error,
      rules: config.rules
    },
    observations: {
      version: text(obsRaw.version, 32),
      profile: text(obsRaw.profile, 32),
      configRevision: text(obsRaw.configRevision, 64),
      updatedAt: text(obsRaw.updatedAt, 32),
      scannedResponses: count(obsRaw.scannedResponses),
      matchedResponses: count(obsRaw.matchedResponses),
      nonTextResponses: count(obsRaw.nonTextResponses),
      nonJsonResponses: count(obsRaw.nonJsonResponses),
      oversizedResponses: count(obsRaw.oversizedResponses),
      ignoredHits: count(obsRaw.ignoredHits),
      limit: engine.itemLimit,
      truncated: obsRaw.truncated === true,
      recentResponses: recentResponses,
      items: items
    }
  };

  console.log("[chatgpt-report] " + VERSION + " " + (exportJSON ? "json" : "html") +
    " storage=" + (storageAvailable ? "ready" : "unavailable") + " items=" + items.length);

  if (exportJSON) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    headers["Content-Disposition"] = 'attachment; filename="chatgpt-acq-report.json"';
    $done({ response: { status: 200, headers: headers, body: JSON.stringify(report, null, 2) } });
    return;
  }

  function escape(value) {
    return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  var validConfig = config.status === "default" || config.status === "custom";
  var writable = !!(storageAvailable && typeof storage.write === "function" && config.status !== "unavailable");
  var enabledRuleCount = config.rules.filter(function (r) { return r.enabled; }).length;
  var notices = {
    profile: "观察模式已保存到本机；下一次匹配的订阅/定价响应会使用新模式。",
    paused: "已暂停被动记录；后续响应仍原样透传且不再写入本地存储。",
    resumed: "已恢复被动只读观察；进入 ChatGPT App 订阅页后刷新此页查看记录。",
    saved: "分类/过滤规则已保存到本机。",
    deleted: "规则已删除；已采集的商品观察记录保持原样。",
    reset: "已恢复默认观察配置（标准平衡观察，清空自定义规则）；已采集记录保持原样。",
    cleared: "已清空本工具的观察记录与诊断事件；本地模式和规则配置保持原样。"
  };
  var noticeKey = query("notice");
  var noticeText = method === "GET" && Object.prototype.hasOwnProperty.call(notices, noticeKey) ? notices[noticeKey] : "";

  var prefillField = query("field");
  var prefillPattern = query("pattern");
  var newRule = {
    id: "",
    action: "highlight",
    field: prefillField === "plan" ? "plan" : "productId",
    match: "exact",
    pattern: typeof prefillPattern === "string" ? prefillPattern.trim().slice(0, 160) : "",
    label: "",
    enabled: true
  };
  var orphanDraft = formDraft && formDraft.id && !config.rules.some(function (r) { return r.id === formDraft.id; });
  if (orphanDraft) {
    newRule = {
      id: "",
      action: formDraft.action,
      field: formDraft.field,
      match: formDraft.match,
      pattern: formDraft.pattern,
      label: formDraft.label,
      enabled: formDraft.enabled
    };
  }

  var candidateTokens = Object.create(null);
  items.forEach(function (it) {
    if (it.productId) candidateTokens[it.productId] = true;
    if (it.plan) candidateTokens[it.plan] = true;
  });

  function revisionInput() {
    return '<input type="hidden" name="revision" value="' + escape(config.revision) + '">';
  }

  function renderProfileCards() {
    return '<section id="profiles"><h2>观察模式与开关</h2>' +
      '<p>当前采集开关：<strong>' + (validConfig ? (config.enabled ? "运行中（只读观察）" : "已暂停") : "配置异常") + '</strong>' +
      ' · 配置保存时间（UTC）：' + escape(config.updatedAt || "内建默认值") + '</p>' +
      '<form class="inline-form" method="post" action="' + ROOT + '">' + revisionInput() +
      '<input type="hidden" name="enabled" value="' + (config.enabled ? "0" : "1") + '">' +
      '<button type="submit" name="action" value="toggle"' + (!writable || !validConfig ? " disabled" : "") + '>' +
      (config.enabled ? "暂停观察记录" : "恢复观察记录") + '</button></form>' +
      '<div class="grid">' + profileCatalog.map(function (p) {
        var active = validConfig && config.profile === p.id;
        return '<form class="card-form" method="post" action="' + ROOT + '"><fieldset' + (!writable || !validConfig ? " disabled" : "") + '>' +
          '<legend>' + escape(p.title) + '</legend>' + revisionInput() +
          '<input type="hidden" name="profile" value="' + escape(p.id) + '">' +
          '<p class="note">' + escape(p.description) + '</p>' +
          (active ? '<p class="state">当前模式一致</p>' : "") +
          '<button class="primary" type="submit" name="action" value="profile">应用此模式</button>' +
          '</fieldset></form>';
      }).join("") + '</div></section>';
  }

  function renderRuleForm(rule, isNew) {
    var draft = formDraft && formDraft.id === rule.id ? formDraft : rule;
    var disabled = !writable || !validConfig || (isNew && config.rules.length >= engine.ruleLimit);
    return '<form class="rule" method="post" action="' + ROOT + '"' + (isNew ? ' id="new-rule"' : "") + '>' +
      '<fieldset' + (disabled ? " disabled" : "") + '><legend>' + (isNew ? "新增分类 / 过滤规则" : "编辑规则") + '</legend>' +
      revisionInput() + '<input type="hidden" name="id" value="' + escape(rule.id) + '">' +
      '<div class="fields">' +
      '<label>动作<select name="ruleAction" required>' +
      '<option value="highlight"' + (draft.action === "highlight" ? " selected" : "") + '>高亮标记（highlight）</option>' +
      '<option value="ignore"' + (draft.action === "ignore" ? " selected" : "") + '>采集过滤（ignore）</option></select></label>' +
      '<label>目标字段<select name="field" required>' +
      '<option value="productId"' + (draft.field === "productId" ? " selected" : "") + '>Product ID</option>' +
      '<option value="plan"' + (draft.field === "plan" ? " selected" : "") + '>Plan 名称/标识</option></select></label>' +
      '<label>匹配方式<select name="match" required>' +
      '<option value="exact"' + (draft.match === "exact" ? " selected" : "") + '>精确匹配（exact）</option>' +
      '<option value="prefix"' + (draft.match === "prefix" ? " selected" : "") + '>前缀匹配（prefix）</option></select></label>' +
      '<label class="check"><input type="checkbox" name="enabled" value="1"' + (draft.enabled ? " checked" : "") + '>启用这条规则</label>' +
      '<label>匹配文本<input name="pattern" type="text" list="observed-candidates" required maxlength="160" autocomplete="off" autocapitalize="none" spellcheck="false" value="' +
      escape(draft.pattern) + '" placeholder="例如 com.openai. 或 plus"></label>' +
      '<label>标签备注（可选）<input name="label" type="text" maxlength="40" autocomplete="off" value="' +
      escape(draft.label) + '" placeholder="例如 iOS Plus 候选"></label>' +
      '</div><div class="actions">' +
      '<button class="primary" type="submit" name="action" value="upsert">' + (isNew ? "添加并保存" : "保存修改") + '</button>' +
      (isNew ? "" : '<button class="delete" type="submit" name="action" value="delete" formnovalidate>删除规则</button>') +
      '</div></fieldset></form>';
  }

  function renderRuleEditor() {
    var parts = [
      '<section id="rule-editor"><h2>本地分类与过滤规则</h2>',
      '<p>规则仅用于报告高亮标记或屏蔽采集噪声，<strong>不改写任何网络请求或响应</strong>。精确规则优先于最长前缀；Product ID 规则优先于 Plan 规则。</p>',
      '<p><strong>当前启用 ' + enabledRuleCount + ' 条 / 共 ' + config.rules.length + ' 条</strong>（上限 ' + engine.ruleLimit + ' 条）。</p>'
    ];
    if (!validConfig) parts.push('<p class="error" role="alert">' + escape(config.error) + '</p>');
    if (!writable) parts.push('<p class="error">本地存储写入接口暂未就绪，表单操作已停用。</p>');
    parts.push('<datalist id="observed-candidates">' + Object.keys(candidateTokens).sort().map(function (tok) {
      return '<option value="' + escape(tok) + '"></option>';
    }).join("") + '</datalist>');
    config.rules.forEach(function (rule) { parts.push(renderRuleForm(rule, false)); });
    if (orphanDraft) parts.push('<p class="note">上次填写的规则已保留在新增框中，请核对后重新提交。</p>');
    parts.push(renderRuleForm(newRule, true));
    parts.push('<form class="reset" method="post" action="' + ROOT + '">' + revisionInput() +
      '<button type="submit" name="action" value="reset"' + (!writable ? " disabled" : "") + '>恢复默认观察配置</button></form>');
    parts.push('<p class="note">恢复默认会切回标准平衡观察并清空自定义规则，不删除已采集的商品与事件记录。</p></section>');
    return parts.join("");
  }

  function renderItemsTable() {
    if (!items.length) {
      return '<p>尚未观察到可识别的商品元数据。请核对诊断计数变化；注意 Apple StoreKit 原生目录可能不经过代理。</p>';
    }
    var rows = items.map(function (item) {
      var badge = item.ruleAction === "highlight" ? '<span class="tag">' + escape(item.ruleLabel) + '</span> ' :
        item.ruleAction === "ignore" ? '<span class="tag muted-tag">' + escape(item.ruleLabel) + '</span> ' : "";
      var linkField = item.productId ? "productId" : "plan";
      var linkVal = item.productId || item.plan;
      var quickLink = linkVal ?
        '<a href="' + ROOT + '?field=' + linkField + '&amp;pattern=' + escape(encodeURIComponent(linkVal)) + '#new-rule">用作规则</a>' : "—";
      var priceCell = (item.price || "—") + (item.currency ? " " + item.currency : "");
      return '<tr><td>' + badge + '<code>' + escape(item.productId || "—") + '</code></td>' +
        '<td>' + escape(item.plan || "—") + '</td>' +
        '<td>' + escape(priceCell) + '</td>' +
        '<td>' + escape(item.period || "—") + '</td>' +
        '<td>' + escape(item.storefront || "—") + '</td>' +
        '<td><code>' + escape(item.source) + '</code></td>' +
        '<td>' + item.count + '</td>' +
        '<td>' + escape(item.lastSeen || "—") + '</td>' +
        '<td>' + quickLink + '</td></tr>';
    }).join("");
    return '<div class="scroll"><table><thead><tr><th>Product ID</th><th>Plan</th><th>Price</th><th>周期</th><th>地区</th><th>来源</th><th>次数</th><th>最近出现（UTC）</th><th>快捷操作</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderEventsTable() {
    if (!recentResponses.length) {
      return '<p>尚无逐次响应记录。若操作 App 订阅页后此处仍为空，请排查 Shadowrocket HTTPS 解密、根证书信任、hostname 列表及 UDP 443 拦截规则。</p>';
    }
    var rows = recentResponses.slice().reverse().map(function (ev) {
      return '<tr><td>' + escape(ev.at) + '</td>' +
        '<td><code>' + escape(ev.host) + '</code></td>' +
        '<td><code>' + escape(ev.route) + '</code></td>' +
        '<td><code>' + escape(ev.parseMode) + '</code></td>' +
        '<td>' + escape(EVENT_STATUS_LABELS[ev.status] || ev.status) + '</td>' +
        '<td>' + ev.candidateCount + ' / +' + ev.addedCount + ' / 丢' + ev.omittedCount + ' / 滤' + ev.ignoredCount + '</td></tr>';
    }).join("");
    return '<div class="scroll"><table><thead><tr><th>时间（UTC）</th><th>主机</th><th>脱敏路径</th><th>解析方式</th><th>本次结果</th><th>候选 / 新增 / 超限 / 过滤</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  var latestEvent = recentResponses.length ? recentResponses[recentResponses.length - 1] : null;
  var versionNote = report.observations.version === COLLECTOR_VERSION ?
    "记录来自本版采集脚本（" + COLLECTOR_VERSION + "）。" :
    report.observations.version ? "旧版采集记录（" + report.observations.version + "）。" : "尚未产生本版采集记录。";

  var html = [
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>ChatGPT-ACQ 本地观察报告</title>',
    '<style>*{box-sizing:border-box}body{font:15px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;max-width:980px;margin:20px auto;padding:0 16px;color:#1c2737;background:#f5f7fa}',
    'section{background:#fff;border:1px solid #dde3ec;border-radius:12px;padding:18px;margin:16px 0}h1{font-size:23px;margin:0 0 8px}h2{font-size:19px;margin-top:0}',
    'code{overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,monospace;font-size:13px}a{color:#1259be}',
    'table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:8px;border-bottom:1px solid #e5eaf0;text-align:left;vertical-align:top}th{background:#f8fafc}',
    '.scroll{overflow:auto}.note{color:#4b5b70}.badge,.success,.state{background:#e0f4e8;color:#176238;padding:6px 11px;border-radius:8px;display:inline-block}',
    '.warn{background:#fff7e6;border:1px solid #f4d8a8;color:#6e4700;padding:12px;border-radius:10px;margin:14px 0}',
    '.error{background:#fff0ef;color:#9b2420;padding:12px;border-radius:8px;overflow-wrap:anywhere}',
    '.tag{display:inline-block;background:#e6f0ff;color:#1259be;padding:2px 6px;border-radius:5px;font-size:12px;margin-right:4px}',
    '.muted-tag{background:#eef1f5;color:#55657a}',
    '.actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:14px 0}.actions form,.inline-form{margin:8px 0}',
    'button,.actions a{font:inherit;padding:9px 15px;border:0;border-radius:8px;cursor:pointer;text-decoration:none;background:#e4eaf3;color:#1c2737}',
    '.primary{background:#1259be;color:#fff}.delete{background:#fff0ef;color:#9b2420}',
    '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-top:12px}',
    '.card-form{margin:0}.card-form fieldset{height:100%;display:flex;flex-direction:column}fieldset{min-width:0;margin:0;border:1px solid #d7e0ec;border-radius:10px;padding:14px}',
    'legend{font-weight:600;padding:0 6px}.card-form button{width:100%;margin-top:auto}.rule{margin:16px 0}',
    '.fields{display:grid;grid-template-columns:1fr 1fr;gap:12px}.fields label{font-weight:600;min-width:0}',
    'input[type=text],select{font:inherit;width:100%;padding:10px;margin-top:5px;border:1px solid #a7b5c8;border-radius:7px;background:#fff;color:#1c2737}',
    '.check{display:flex;align-items:center;gap:8px;align-self:end;min-height:42px}.check input{width:18px;height:18px}',
    '.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:12px 0}',
    '.stat{background:#f8fafc;border:1px solid #e5eaf0;border-radius:8px;padding:10px}.stat b{display:block;font-size:20px}',
    'button:disabled,fieldset:disabled{opacity:.55;cursor:default}.reset{margin-top:16px}',
    '@media(max-width:600px){body{padding:0 10px}.fields,.grid{grid-template-columns:1fr}}</style>',
    '<h1>ChatGPT-ACQ 本地观察报告</h1>',
    '<p class="badge">本机脚本已接管 · ' + VERSION + ' · 只读观察</p>',
    '<nav class="actions" aria-label="报告操作">',
    '<form method="get" action="' + ROOT + '"><button class="primary" type="submit" name="format" value="json">导出 JSON</button></form>',
    '<a href="' + ROOT + '">刷新报告</a></nav>',
    '<p class="note">此页完全由本机 Shadowrocket 零 JS 生成；不修改任何请求或响应，不保存聊天内容、原始响应正文、Cookie、Authorization 或查询参数。</p>',
    '<div class="warn">重要说明：Apple StoreKit 原生商品目录、收银台报价与扣款由 iOS 系统处理，不一定经过 Shadowrocket；报告记录仅反映代理可见的接口响应元数据，不代表 Apple 最终价格或账号权益。</div>',
    actionError ? '<p class="error" role="alert">' + escape(actionError) + '</p>' : "",
    noticeText ? '<p class="success" role="status">' + escape(noticeText) + '</p>' : "",
    storageAvailable ? "" : '<p class="error">本地存储接口暂未就绪，此页未能读取持久化数据。</p>',
    '<section><h2>采集运行诊断</h2>',
    '<p>' + escape(versionNote) + ' 最近保存时间（UTC）：<code>' + escape(report.observations.updatedAt || "暂无") + '</code></p>',
    '<div class="stats">',
    '<div class="stat"><span>累计商品候选</span><b>' + items.length + ' / ' + engine.itemLimit + '</b></div>',
    '<div class="stat"><span>已扫描文本响应</span><b>' + report.observations.scannedResponses + '</b></div>',
    '<div class="stat"><span>命中商品的响应</span><b>' + report.observations.matchedResponses + '</b></div>',
    '<div class="stat"><span>非 JSON 文本响应</span><b>' + report.observations.nonJsonResponses + '</b></div>',
    '<div class="stat"><span>非文本响应</span><b>' + report.observations.nonTextResponses + '</b></div>',
    '<div class="stat"><span>规则过滤次数</span><b>' + report.observations.ignoredHits + '</b></div>',
    '</div>',
    latestEvent ? '<p><strong>最近一条事件：</strong>' + escape(EVENT_STATUS_LABELS[latestEvent.status] || latestEvent.status) +
      '（<code>' + escape(latestEvent.host + latestEvent.route) + '</code>，识别 ' + latestEvent.candidateCount + '，新增 ' + latestEvent.addedCount + '）</p>' : "",
    report.observations.truncated ? '<p class="note">观察清单已达 ' + engine.itemLimit + ' 条上限，清空记录后可继续收集新候选。</p>' : "",
    '</section>',
    renderProfileCards(),
    renderRuleEditor(),
    '<section><h2>已观察到的商品元数据（' + items.length + '）</h2>',
    renderItemsTable(),
    '</section>',
    '<section><h2>最近 ' + engine.recentLimit + ' 次响应诊断</h2>',
    renderEventsTable(),
    '</section>',
    '<section><h2>清理本地记录</h2>',
    '<form method="post" action="' + ROOT + '"><button class="delete" type="submit" name="action" value="clear"' + (!writable ? " disabled" : "") + '>清空已采集的商品与事件记录</button></form>',
    '<p class="note">清空操作仅删除观察数据键 <code>' + OBS_KEY + '</code>，保留上方的观察模式与自定义规则配置。</p></section>',
    '</html>'
  ].join("");

  $done({ response: { status: responseStatus, headers: headers, body: html } });
})();
