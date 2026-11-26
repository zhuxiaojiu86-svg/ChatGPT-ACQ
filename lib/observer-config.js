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
