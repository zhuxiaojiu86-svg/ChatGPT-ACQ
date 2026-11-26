# ChatGPT-ACQ iOS

一个面向 **iOS 官方 ChatGPT App** 的 Shadowrocket 被动只读观察模块，参考了 [crhywun/g1-acq](https://github.com/crhywun/g1-acq) 的工程组织、诊断建模与零 JS 本机报告架构，并独立编写实现。

## 当前版本：v0.2.0

### 核心特性（相对 v0.1.0 的主要升级）
- **标准 Shadowrocket `.sgmodule` 语法**：修复 `[Script]` 写法（`type=`、`pattern=`、`requires-body=1,max-size=0`），补充 `[Rule]` 拦截 `UDP 443` 促使 HTTP/3 (QUIC) 回退 TCP。
- **收敛拦截范围 + 严格原样透传**：模块正则仅匹配订阅/账单/商品/定价/权益/账户检查相关路径，避免缓冲 SSE 对话流；脚本在任何分支均严格调用 `$done({})`，绝不修改原始响应正文。
- **三档本机观察模式**：
  - `strict-sku-only`（仅严格商品 ID，低噪声）
  - `balanced-observe`（标准平衡观察，默认，避免通用 `name`+`amount` 账单误报）
  - `broad-discovery`（宽泛发现模式，支持非 JSON 文本与转义点 `\u002e` 候选 token 扫描）
- **零前端 JS 的加固本机报告页**：
  - 修复 v0.1.0 前端 Blob 导出 JSON 实体转义损坏问题，改为服务端 `GET ?format=json` 附件下载。
  - 完整安全响应头（`CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`）。
  - 原生 HTML POST 表单 + `Origin` / `Sec-Fetch-Site` / `Content-Type` / 20KB 大小限制 + 48 位修订号防并发覆盖 + `303 See Other` 防刷新重复提交。
  - 支持一键切换观察模式、暂停/恢复记录、管理本地分类高亮（`highlight`）与降噪过滤（`ignore`）规则（最多 30 条）、恢复默认配置及独立清空采集记录。
- **逐次响应诊断与严格脱敏**：记录文本/非文本/非 JSON/超限/过滤计数及最近 20 次响应状态；路径动态 ID（UUID、`sub_*`、`cs_*`、`cus_*` 等）自动脱敏为 `:id`，自动过滤 API Key / JWT / 邮箱等敏感值。
- **离线构建校验与自动化测试**：共享配置引擎 [lib/observer-config.js](lib/observer-config.js) 通过 [tools/build-scripts.cjs](tools/build-scripts.cjs) 同步嵌入脚本，配合 Node.js 内置测试套件离线验证。

---

## 安装与使用（Shadowrocket / 小火箭）

模块安装地址（固定引用 `@v0.2.0`）：

```text
https://cdn.jsdelivr.net/gh/zhuxiaojiu86-svg/ChatGPT-ACQ@v0.2.0/ChatGPT-ACQ.sgmodule
```

1. 在 Shadowrocket 的 **配置 → 模块 → `+`** 中添加上方地址并启用 **ChatGPT-ACQ iOS**（若 Fork 到其他仓库，请同步修改 [ChatGPT-ACQ.sgmodule](ChatGPT-ACQ.sgmodule) 中的脚本地址与标签）。
2. 在当前配置的 **HTTPS 解密** 中开启解密，安装并信任 Shadowrocket 根证书，确认 hostname 列表已追加 `api.openai.com`、`chatgpt.com`、`ios.chat.openai.com`。
3. 重新连接 Shadowrocket，打开官方 ChatGPT iOS App 并进入订阅 / 升级 / 账单相关页面。
4. 在 Safari 打开 `https://chatgpt.com/chatgpt-acq-report` 查看诊断计数、观察结果与规则管理；点击 **导出 JSON** 可直接下载 `chatgpt-acq-report.json`。

### 排错顺序
1. 打开报告页确认顶部出现 **本机脚本已接管 · v0.2.0 · 只读观察**。若看到普通网页或 404，先检查模块启用状态、VPN 连接、HTTPS 解密开关、根证书信任及 `chatgpt.com` hostname。
2. 浏览 ChatGPT App 订阅页后刷新报告，核对 **采集运行诊断**：
   - 计数增长且最新事件为 `no-items` / `non-json`：说明已解密到流量，但响应中未出现匹配字段，可尝试切换到 **宽泛发现模式** 后再测。
   - 计数完全未变：说明对应流量未经过匹配规则（可能走 StoreKit 原生通道、HTTP/3 未回退或目标域名不同）。

---

## 本地存储与隐私边界

| 本地键 | 内容 |
|---|---|
| `chatgpt.acq.observations.v1` | schema 1 观察数据：响应诊断计数、最近 20 条脱敏事件、最多 300 条去重商品元数据 |
| `chatgpt.acq.config.v1` | schema 1 本地配置：观察开关、观察模式、修订号、最多 30 条分类/过滤规则 |

- **严格只读**：脚本永不改写任何请求或响应，不修改价格或账号权益。
- **数据最小化**：不保存原始响应正文、聊天记录、Prompt、Cookie、Authorization 头或完整 query URL；报告 POST 仅校验 `Origin`、`Sec-Fetch-Site`、`Content-Type` 与表单正文。
- **设备影响**：`[Rule]` 中的 `UDP 443` 拦截作用于当前配置下的全局流量，会影响其他 App 的 HTTP/3 行为。
- **StoreKit 限制**：Apple StoreKit 原生商品目录与付款面板由系统直接处理，不一定经过代理；未观察到数据不等于不存在订阅商品。

---

## 文件结构

```text
ChatGPT-ACQ-iOS/
├── ChatGPT-ACQ.sgmodule          # Shadowrocket 模块入口
├── README.md                     # 安装、使用与排错说明
├── config/
│   ├── products.json             # 空白商品观察目录模板（无猜测 ID）
│   └── rules.json                # 规则 schema 参考模板
├── lib/
│   └── observer-config.js        # 共享本地配置与规则评估引擎（唯一源）
├── scripts/
│   ├── chatgpt-acq.js            # 被动只读观察脚本（含嵌入配置引擎）
│   └── chatgpt-report.js         # 零 JS 本机报告与规则管理脚本（含嵌入配置引擎）
├── tools/
│   └── build-scripts.cjs         # 同步共享引擎到两个脚本并校验一致性
└── tests/
    ├── observer.test.cjs         # 模块、透传、提取、脱敏与诊断单测
    └── report-controller.test.cjs # 报告页、JSON 导出、CSRF/安全与 CRUD 单测
```

---

## 离线验证（Node.js 18+）

修改 [lib/observer-config.js](lib/observer-config.js) 或脚本后，在项目根目录执行：

```sh
node tools/build-scripts.cjs
node tools/build-scripts.cjs --check
node --test tests/*.test.cjs
```
