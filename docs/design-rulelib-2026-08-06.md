# 可导入导出规则库（Rule Library）v1 — 系统设计 + 任务分解

> 架构师：高见远（software-architect）
> 状态：设计稿 v1.0（纯设计，未改动任何代码）
> 适用范围：Tauri v2（Rust）+ React 18 + TS + Vite + Tailwind + SheetJS(xlsx) + Tesseract.js + Vitest
> 上游输入：`docs/prd-rulelib-2026-08-06.md`、已锁定决策（团队讨论）、`docs/system_design.md`（沿用分层与 `dm.` 前缀约定）
> 代码根目录：`/Users/tangzhengzhang/Documents/脱敏工具`

---

## §0 显式回答 PRD §6 全部 7 个待确认问题

| 问题 | 最终结论 | 落地方式 |
|------|----------|----------|
| **Q1 复杂 mask 等价性（关键）** | **方案 A：扩展策略保真**（非近似、非混合 JS）。把现有 `MaskStrategy` 从 6 值扩展到 **10 值**，新增 4 个专用策略 `keepDomain` / `keepSegmentsFront` / `maskAmount` / `maskName`，用纯数据完整复刻现有"智能保留"观感。最终映射见 §3.1 等价表。 | §2.1 + §3.1。引擎解释器调用既有 `mask.ts`/`replace.ts` 实现做保真，不退回"写死 JS 掩码函数"。 |
| **Q2 "replace" 语义冲突（关键）** | **方案 B：保留随机假数据**。在 `RuleDef` 增加 `fakeKind` 字段；`strategy='replace'` 时若 `fakeKind` 存在则复用 `replace.ts` 的 `replaceIdCard/replacePhone/...` 生成器，否则用固定串 `replaceWith`（默认 `[已脱敏]`）。 | §3.1 数据模型 + §3.3 `applyStrategy`。 |
| **Q3 Office/PDF 元数据范围** | v1 覆盖 **docx/xlsx/pptx**（OOXML：core.xml/app.xml/批注作者/修订者 `lastModifiedBy`）+ **PDF 元数据**（Info 字典/XMP）尽力支持；**扫描版纯图片 PDF 不入本期**。 | OOXML 走 Tauri Rust `zip` crate 命令解压改写（**前端 npm 零新增**）；PDF 走 Rust 端字节/串级**原地空白化**（**不引入 pdf-lib**；若需稳健 PDF 改写，pdf-lib 列为后续可选例外，见 §6）。路径与风险见 §2.1.3 / §3.4 / §10。 |
| **Q4 导入冲突 UI** | v1 **静默按 id 合并 + toast「已更新 N 条 / 新增 M 条」**；完整 Diff 视图列为 P2，不在本期。 | §3.3 `importLibrary` 返回 `{updated, added}`。 |
| **Q5 内置库升级机制** | 内置库随包发布、只读、**随应用更新被覆盖**（用户无法改其内容 → 无数据丢失风险）；用户库/导入库（`custom`/导入命名空间）存应用数据目录 `.json`，升级**始终保留**。 | §3.2 `RuleLibrary.builtin` + §8.3 升级约定。 |
| **Q6 与 selectedTypes/customRules 集成** | ①废弃 `selectedTypes` 勾选模型，改"激活库"模型；②首次 v1 启动把 localStorage 旧 `customRules` 迁移为初始 `custom` 用户库，`activeLibraries` 默认 = `[general]` +（有自定义规则则加 `custom`）；③`columnRules.ts` 本期**维持代码常量**，不数据化。 | §2.1.4 迁移步骤 + §8.2 迁移脚本要点。 |
| **Q7 跨库 id 冲突** | 导入库**必须携带自身唯一库 id**；若与现有库 id 冲突，自动加前缀/重命名生成唯一 id（如 `imported.<id>` 或 `<id>_2`），避免覆盖；规则级按 id 合并（同名更新、新追加）。 | §3.3 `importLibrary` + §8.4 命名空间约定。 |

---

# Part A：系统设计

## 1. 实现方案（Implementation Approach）

### 1.1 核心难点分析

| 难点 | 现状 | 关键对策 |
|------|------|----------|
| 规则全数据化（P0-1） | `rules.ts` 写死 `Rule[]`（含 `mask`/`replace` JS 函数）；`types.ts#Rule/CustomRule` 携带函数无法序列化 | 收敛为纯 JSON `RuleDef`；`Rule`/`CustomRule` 标记 `@deprecated`（仅迁移期用）；新增 `MaskStrategy` 解释器 `applyStrategy(rule, match)`，用策略枚举 + 参数表达一切掩码/替换行为，复用 `mask.ts`/`replace.ts` 作底层实现。 |
| 复杂 mask 保真（Q1） | 邮箱/金额/IP/姓名现有"智能保留"无法被 6 原策略等价表达 | 扩展 4 专用策略（§3.1），逐条规则→策略等价映射，零 JS 掩码函数保留。 |
| 多库结构 + 激活并集（P0-2） | 现 `masker.ts#resolveRules` 基于 `selectedTypes + customRules`，无"库"概念 | 新增 `libraryManager.ts`：`resolveActiveRules(activeLibraries)` 合并 builtin（静态导入）+ 用户/导入库（应用数据目录），返回按 `priority` 排序、仅 `enabled` 的 `ResolvedRule[]`；`maskText/collectSpans` 改为消费 `ResolvedRule[]`。 |
| 内置库随包 + 用户库存盘（P0-3/Q5） | 无库文件；自定义仅存 localStorage | builtin 四库 JSON 放 `src/rules/builtin/`（Vite `resolveJsonModule` 静态导入）；用户/导入库存为应用数据目录 `rulelib.<libId>.json`（经 Tauri `app_data_dir` 命令 + `@tauri-apps/plugin-fs` 读写）；激活状态存 localStorage `dm.activeLibraries`。 |
| 导入按 id 合并（P0-3/Q4/Q7） | 无导入能力 | `importLibrary`：校验库 id 冲突→重命名；遍历 rules 按 id 合并（更新/追加）；落盘；返回 `{updated, added}` 供 toast。 |
| Office 元数据脱敏（P1-3/Q3） | 无；文件模式只做正文正则脱敏 | 新增 Tauri Rust 命令 `strip_document_metadata`：OOXML 用 `zip` crate 解压改写 `core.xml/app.xml`+批注/修订作者；PDF 字节/串级原地空白化 Info/XMP。前端 `officeMeta.ts` 薄封装。 |
| 迁移兼容（Q6） | 旧 `selectedTypes`/`customRules` 在 localStorage | 首次启动迁移脚本：旧 `customRules` → `custom` 用户库文件；`activeLibraries` 默认 `[general]`+（有自定义则加 `custom`）；置 `dm.migrated.v1` 标志；旧 key 保留但不再读取。 |

### 1.2 架构模式

沿用现有 **引擎纯函数（Model）+ 组件（View/ViewModel）** 分层，把"库驱动"作为引擎层新增能力，沿 `engine/lib/context/components/Tauri` 分层落地：

```
┌──────────────────────────────────────────────────────────┐
│ View 层（组件）                                             │
│ TextMode / FileMode / LibraryManager(新,替 RuleManager) /  │
│ DetectPreview / DiffView / HistoryPanel / SafetyBanner     │
├──────────────────────────────────────────────────────────┤
│ ViewModel 层（Context）                                     │
│ AppConfigContext（activeLibraries + 库状态 + 迁移 + 持久化） │
├──────────────────────────────────────────────────────────┤
│ lib 工具层（纯函数 / 轻副作用）                              │
│ storage / history / activityLog / diff / safety / officeMeta │
├──────────────────────────────────────────────────────────┤
│ engine 层（纯函数，可单测）                                 │
│ masker / maskStrategy(新) / libraryManager(新) /           │
│ mask / replace / rules(退化) / customRule(迁移期) /         │
│ types(新模型) / tableUtils / columnRules(维持常量) / ocr    │
├──────────────────────────────────────────────────────────┤
│ Tauri 后端（commands.rs）                                  │
│ read_file / write_file / file_exists /                     │
│ app_data_dir(新) / strip_document_metadata(新, zip crate)  │
└──────────────────────────────────────────────────────────┘
```

设计原则（延续现有 25+ 测试全绿的做法）：
1. **engine/lib 保持纯函数**：不 import React、不碰 DOM，全部可被 Vitest 单测。
2. **增量不破坏策略解释器**：`mask.ts`/`replace.ts` 既有函数保留为底层实现并被单测覆盖；解释器按策略委托它们，减少行为漂移。
3. **`MaskResult` 契约不变**：`{text, count, spans}` 语义保持，调用方零改。

### 1.3 关键技术选型

- **无新增前端 npm 依赖**（与现有栈一致）。OOXML/PDF 元数据改写走 **Rust 侧 `zip` crate**（Cargo.toml 新增，前端零 npm 依赖）。PDF 不引入 pdf-lib（见 §6 权衡）。
- **内置库加载**：`src/rules/builtin/*.json` 经 Vite `resolveJsonModule` 静态 `import`（打包进前端，随包发布、只读）。需确认/开启 `tsconfig.json#compilerOptions.resolveJsonModule: true`。
- **用户/导入库存盘**：Tauri `app_data_dir()` Rust 命令返回目录 + `@tauri-apps/plugin-fs`（已装）读写 `rulelib.<libId>.json`。
- **localStorage**：沿用 `dm.` 前缀，仅存激活状态与标志，绝不存规则内容/敏感数据。
- **`columnRules.ts` 维持代码常量**：本期权识别规则库不数据化，继续被 `tableUtils.guessColModes` 引用。

---

## 2. 文件清单（File List）

图例：★ 新增文件 ｜ ✎ 修改文件 ｜ 🧪 测试文件

### engine 层
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src/engine/types.ts` | ✎ | 删除/弃用 `Rule`（带函数）；新增 `MaskStrategy`(10 值)、`FakeKind`、`RuleDef`、`RuleLibrary`、`LibraryActivation`、`ResolvedRule`、`OfficeMetaField`、`OfficeMetaResult`、`RuleParams`；保留 `MaskSpanDetail`/`MaskResult`/`ColMode`/`BuiltinType`(兼容)/`MaskMode`。 |
| `src/engine/maskStrategy.ts` | ★ | `applyStrategy(rule: ResolvedRule, match: string): string`（按 strategy 分发：maskAll/keepFront/keepEnd/maskMiddle/redact/keepDomain/keepSegmentsFront/maskAmount/maskName/replace）；`applyReplace(rule, match)`（fakeKind→replace.ts，否则 replaceWith）。复用 `mask.ts`/`replace.ts`。 |
| `src/engine/libraryManager.ts` | ★ | `loadBuiltinLibraries()`(静态导入)、`loadUserLibraries()`(应用数据目录)、`resolveActiveRules(active: string[]): ResolvedRule[]`、`exportLibrary(lib)`、`importLibrary(json, opts): {updated, added, libId}`（按 id 合并 + 库 id 冲突重命名）、`mergeRules(existing, incoming)`。 |
| `src/engine/masker.ts` | ✎ | `resolveRules` → `resolveActiveRules(activeLibraries)`；`collectSpans(text, rules)` / `maskText(text, rules, mode)` 改为消费 `ResolvedRule[]`；支持 `captureGroup`（仅对指定捕获组套策略，字面量保留）。 |
| `src/engine/mask.ts` | ✎ | 保留 `maskIdCard/maskBankCard/maskPhone/maskPlate/maskIm/maskName/maskAmount`（被解释器委托）；新增 `maskKeepDomain(s, keepLocalFront)`、`maskByDelimiter(s, delimiter, keepSegmentsFront)`；`SURNAMES2` 保留于此。 |
| `src/engine/replace.ts` | — | 不变（被 `applyReplace` 按 `fakeKind` 复用）。 |
| `src/engine/rules.ts` | ✎ | 删除/弃用硬编码 `RULES`（`Rule[]`）；改为仅导出向后兼容 shim（如需）。库数据全部来自 JSON。 |
| `src/engine/customRule.ts` | ✎ | 标记 `@deprecated`，仅保留为迁移期 adapter（`oldCustomRuleToRuleDef`）；不再被 `masker` 直接消费。 |
| `src/engine/columnRules.ts` | — | **不改**（Q6：维持代码常量）。 |
| `src/engine/__tests__/maskStrategy.test.ts` | 🧪 | 新增：10 策略等价性（尤其 4 新策略 vs 现有 mask 行为）、`fakeKind` 生成、captureGroup。 |
| `src/engine/__tests__/libraryManager.test.ts` | 🧪 | 新增：resolveActiveRules 并集、importLibrary 按 id 合并、库 id 冲突重命名。 |
| `src/engine/__tests__/masker.test.ts` | ✎🧪 | 改写为新签名 `{rules, mode}`；回归 `text/count/spans` 语义不变、captureGroup 行为。 |
| `src/engine/__tests__/mask.test.ts` | ✎🧪 | 追加 `maskKeepDomain`/`maskByDelimiter` 用例。 |

### 内置库数据（随包）
| 文件 | 类型 | 说明 |
|------|------|------|
| `src/rules/builtin/general.json` | ★ | 身份 10 类 + 订单物流客户编码 + 供应商税号(统一社会信用代码) + 合同项目编号 + SQL连接串/密码（含 captureGroup 示例）。 |
| `src/rules/builtin/finance.json` | ★ | 域库：对公账号/联行号/发票代码号码/交易流水号（仅领域专属，身份靠 general）。 |
| `src/rules/builtin/it.json` | ★ | 域库：MAC/内网域名/API Key/Access Token/私钥/工单号。 |
| `src/rules/builtin/hr.json` | ★ | 域库：工号/社保号/公积金账号/入职日期。 |
| `src/rules/builtin/index.ts` | ★ | 静态 `import` 四库 JSON，导出 `BUILTIN_LIBRARIES: RuleLibrary[]`（供 `libraryManager` 使用）。 |
| `tsconfig.json` | ✎ | 确保 `compilerOptions.resolveJsonModule: true`（支持 JSON 静态导入）。 |

### lib 层
| 文件 | 类型 | 说明 |
|------|------|------|
| `src/storage.ts` | ✎ | `STORAGE_KEYS` 新增 `activeLibraries` / `migratedV1`；原 `selectedTypes`/`customRules` 标记弃用。 |
| `src/officeMeta.ts` | ★ | `stripDocumentMetadata(path): Promise<OfficeMetaResult>` 薄封装（invoke Rust 命令 + 格式化返回）。 |
| `src/history.ts` / `src/activityLog.ts` / `src/diff.ts` / `src/safety.ts` | — | 不变（沿用现有）。 |

### context 层
| 文件 | 类型 | 说明 |
|------|------|------|
| `src/context/AppConfigContext.tsx` | ✎ | 废弃 `selectedTypes`/`customRules`，新增 `activeLibraries: string[]` + `libraries`（内存中的用户/导入库摘要）+ `migrateV1()`（首次启动迁移）；`mode`/`colConfigs` 保留。 |

### components 层
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src/components/LibraryManager.tsx` | ★ | 取代 `RuleManager`：库列表（启停开关 + 内置只读置灰）+ 规则明细（按 category 分组）+ 导入/导出按钮 + 单条规则编辑（regex/flags/strategy/各参数/replaceWith/fakeKind/captureGroup/启停/删除，内置禁删禁改）+ 实时预览测试台。 |
| `src/components/RuleManager.tsx` | ✎ | 标记弃用，逐步被 `LibraryManager` 取代（迁移期可保留 import 以免断链）。 |
| `src/components/TextMode.tsx` | ✎ | 接入 `activeLibraries`：脱敏走 `resolveActiveRules(activeLibraries)` → `maskText(text, {rules, mode})`。 |
| `src/components/FileMode.tsx` | ✎ | 同 TextMode 接入激活库；新增"元数据脱敏"分支（调用 `stripDocumentMetadata`）；正文/表格/图片掩码统一走 `ResolvedRule[]`。 |
| `src/App.tsx` | ✎ | 启动时调用 `migrateV1()`；挂载 `LibraryManager`；新增"元数据脱敏"入口。 |

### Tauri 后端
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src-tauri/Cargo.toml` | ✎ | 新增 `zip = "0.6"`（OOXML 解压改写；**本期唯一新增后端依赖**）。 |
| `src-tauri/src/commands.rs` | ✎ | 新增 `app_data_dir() -> String`、`strip_document_metadata(path, out_path?) -> OfficeMetaResult`（OOXML→zip 改写；PDF→字节/串级空白化）。 |
| `src-tauri/src/lib.rs` | ✎ | 注册上述两命令。 |

### 文档与示例
| 文件 | 类型 | 说明 |
|------|------|------|
| `docs/design-rulelib-2026-08-06.md` | ★ | 本设计文档。 |
| `docs/sequence-diagram.mermaid` / `docs/class-diagram.mermaid` | ★ | 抽取图（见文末）。 |
| `docs/README.md` | ★ | 使用文档（含迁移说明、导入导出、元数据脱敏）。 |

---

## 3. 数据结构与接口（Data Structures and Interfaces）

### 3.1 掩码策略枚举（扩展后 10 值）+ RuleDef（含 fakeKind）

```ts
// 掩码/替换策略（10 值；前 6 为原语义，后 4 为 Q1 扩展专用策略，纯数据驱动）
export type MaskStrategy =
  | 'maskAll'            // 整段替换为等长 ★
  | 'keepFront'          // 保留前 keepFront 位，其余 ★
  | 'keepEnd'            // 保留后 keepEnd 位，其余 ★
  | 'maskMiddle'         // 保留前 keepFront 位 + 后 keepEnd 位，中间 ★
  | 'replace'            // replace 模式：fakeKind? 随机假数据 : 固定串 replaceWith（默认 [已脱敏]）
  | 'redact'             // 删除/置空
  | 'keepDomain'         // 保留 @ 之后域名；本地部分保留前 keepLocalFront 位（默认 1），其余 ★（邮箱）
  | 'keepSegmentsFront'  // 按 delimiter（默认 '.'）切分，保留前 keepSegmentsFront 段，其余段逐字符 ★（IP/分层编码）
  | 'maskAmount'         // 保留小数点与全部小数位；整数部分保留首位、其余 ★（金额）
  | 'maskName';          // 复姓表识别：首 1-2 字保留，其余 ★（姓名）

export type FakeKind =
  | 'phone' | 'idcard' | 'bankcard' | 'email'
  | 'name'  | 'ip'     | 'plate'   | 'im'    | 'amount';

export type Domain = 'general' | 'finance' | 'it' | 'hr' | 'custom';

export interface RuleDef {
  id: string;             // 唯一规则 id，带命名空间，如 "gen.idcard" / "fin.taxno" / "custom.rule_xxx"
  name: string;           // 展示名，如 "身份证号"
  domain: Domain;         // 所属域
  category: string;       // 分组标签，如 "身份信息" / "财务单据" / "IT资产" / "人事"
  regex: string;          // 正则源码（字符串，可序列化）
  flags: string;          // 正则 flags，如 "g" / "gi"
  strategy: MaskStrategy; // 掩码/替换策略（见上）
  keepFront?: number;          // keepFront|maskMiddle 保留前 N 位（默认 0）
  keepEnd?: number;            // keepEnd|maskMiddle 保留后 N 位（默认 0）
  keepLocalFront?: number;     // keepDomain 用：本地部分保留前 N 位（默认 1）
  keepSegmentsFront?: number;  // keepSegmentsFront 用：保留前 N 段（默认 0）
  delimiter?: string;          // keepSegmentsFront 用：分隔符（默认 '.'）
  replaceWith?: string;        // strategy=replace 且无 fakeKind 时固定替换串（默认 [已脱敏]）
  fakeKind?: FakeKind;         // strategy=replace 时走随机假数据生成器（复用 replace.ts）
  captureGroup?: number;       // 上下文规则：指定打星的捕获组序号（默认 0 = 整串）
  priority: number;            // 优先级，数值大者优先（去重叠用）
  enabled: boolean;            // 是否启用
  builtin: boolean;            // 是否内置库规则（只读、不可删）
}
```

#### Q1 等价映射表（每条现有规则 → 最终策略）

| 现有规则 | 现有 mask 行为 | 最终策略 | 参数 | 保真说明 |
|---------|---------------|----------|------|----------|
| 身份证 idcard | 前6 + 8★ + 后4 | `maskMiddle` | keepFront=6, keepEnd=4 | 等长 8★，完全等价 |
| 银行卡 bankcard | 全★ 仅留后4 | `keepEnd` | keepEnd=4 | 完全等价 |
| 手机号 phone | 前3 + **** + 后4 | `maskMiddle` | keepFront=3, keepEnd=4 | 完全等价 |
| 车牌 plate | 前1 + ★* | `keepFront` | keepFront=1 | 完全等价 |
| 地址 address | 中文逐个★ | `maskAll` | — | 完全等价（整段变★） |
| QQ/微信 im | 前2 + *** + 后2 | `maskMiddle` | keepFront=2, keepEnd=2 | 近似：中间改为按剩余长度打星（更合理，长度自适应）；超短号观感微差，文档化 |
| 邮箱 email | 首字符 + ★ + 域名 | `keepDomain` | keepLocalFront=1 | 完全等价（保留域名） |
| IP ip | 前两段保留 + *.* | `keepSegmentsFront` | delimiter='.', keepSegmentsFront=2 | 完全等价 |
| 金额 amount | 保留小数/首位 | `maskAmount` | — | 完全等价（保留小数点与小数） |
| 姓名 name | 复姓判首1-2 + ★ | `maskName` | — | 完全等价（复姓表同 mask.ts） |
| SQL连接串/密码 | 捕获组打星 | `maskAll` | captureGroup=2 | 等价（仅对密码捕获组打星，字面量保留） |

> 4 个新专用策略：`keepDomain` / `keepSegmentsFront` / `maskAmount` / `maskName` 完整覆盖"无法被 6 原策略表达"的 4 类，且底层委托既有 `mask.ts` 实现，**无混合 JS 掩码函数**。

### 3.2 RuleLibrary / LibraryActivation

```ts
export interface RuleLibrary {
  format: 'rulelib';        // 格式标识
  version: string;          // schema 版本，如 "1.0"
  id: string;               // 库 id，如 "general" / "finance" / 导入库自定义（须唯一）
  name: string;             // 库展示名，如 "通用规则库"
  author: string;           // 作者/来源，如 "builtin" / "Jason"
  description?: string;
  domain: Domain;
  builtin: boolean;         // 是否随包内置（只读）
  rules: RuleDef[];
}

export interface LibraryActivation {
  activeLibraries: string[];  // 如 ["general", "finance", "custom"]
}
```

**general 库示例（JSON，节选）**
```json
{
  "format": "rulelib", "version": "1.0", "id": "general", "name": "通用规则库",
  "author": "builtin", "description": "身份 10 类 + 订单/税号/合同/SQL",
  "domain": "general", "builtin": true,
  "rules": [
    {"id":"gen.idcard","name":"身份证号","domain":"general","category":"身份信息",
     "regex":"\\d{17}[\\dXx]","flags":"g","strategy":"maskMiddle",
     "keepFront":6,"keepEnd":4,"priority":100,"enabled":true,"builtin":true},
    {"id":"gen.email","name":"邮箱","domain":"general","category":"身份信息",
     "regex":"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}","flags":"g",
     "strategy":"keepDomain","keepLocalFront":1,"priority":70,"enabled":true,"builtin":true},
    {"id":"gen.ip","name":"IP 地址","domain":"general","category":"身份信息",
     "regex":"\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b","flags":"g",
     "strategy":"keepSegmentsFront","delimiter":".","keepSegmentsFront":2,"priority":55,"enabled":true,"builtin":true},
    {"id":"gen.amount","name":"金额","domain":"general","category":"身份信息",
     "regex":"\\d{1,3}(,\\d{3})*(\\.\\d+)?|\\d+(\\.\\d+)?","flags":"g",
     "strategy":"maskAmount","priority":40,"enabled":true,"builtin":true},
    {"id":"gen.name","name":"姓名","domain":"general","category":"身份信息",
     "regex":"[一-龥]{2,4}","flags":"g","strategy":"maskName","priority":30,"enabled":true,"builtin":true},
    {"id":"gen.sqlconn","name":"SQL连接串/密码","domain":"general","category":"IT资产",
     "regex":"(password|pwd)=([^&\\s]+)","flags":"gi","strategy":"maskAll",
     "captureGroup":2,"priority":95,"enabled":true,"builtin":true}
  ]
}
```

**custom 用户库（迁移生成，存应用数据目录 `rulelib.custom.json`）**
```json
{"format":"rulelib","version":"1.0","id":"custom","name":"我的规则","author":"local",
 "domain":"custom","builtin":false,
 "rules":[ {"id":"custom.rule_xxx","name":"订单号","domain":"custom","category":"自定义",
   "regex":"订单号\\d+","flags":"g","strategy":"maskMiddle","keepFront":3,"keepEnd":2,
   "priority":50,"enabled":true,"builtin":false} ]}
```

### 3.3 引擎接口（libraryManager + masker + maskStrategy）

```ts
// libraryManager.ts
export function loadBuiltinLibraries(): RuleLibrary[];           // 静态导入 BUILTIN_LIBRARIES
export function loadUserLibraries(): RuleLibrary[];              // 应用数据目录 rulelib.*.json
export function resolveActiveRules(active: string[]): ResolvedRule[]; // 合并+编译+按 priority 排序+enabled
export function exportLibrary(lib: RuleLibrary): void;          // 写出 rulelib.<id>.json
export interface MergeResult { updated: number; added: number; libId: string; }
export function importLibrary(json: RuleLibrary, opts?: { allowRename?: boolean }): MergeResult;
//   库 id 冲突 → 自动重命名（imported.<id> 或 <id>_2）；rules 按 id 合并（更新/追加）

// masker.ts（新签名，向后兼容 MaskResult 契约）
export interface MaskOptions { rules: ResolvedRule[]; mode: MaskMode; }
export function collectSpans(text: string, opts: MaskOptions): MaskSpanDetail[];
export function maskText(text: string, opts: MaskOptions): MaskResult;

// maskStrategy.ts
export function applyStrategy(rule: ResolvedRule, match: string): string; // mask 系策略
export function applyReplace(rule: ResolvedRule, match: string): string;  // replace：fakeKind? 随机 : replaceWith
```

**ResolvedRule（编译后，引擎内部消费）**
```ts
export interface ResolvedRule {
  id: string;
  regex: RegExp;            // new RegExp(regex, flags)
  strategy: MaskStrategy;
  params: {
    keepFront?: number; keepEnd?: number;
    keepLocalFront?: number; keepSegmentsFront?: number; delimiter?: string;
    replaceWith?: string;
  };
  fakeKind?: FakeKind;
  captureGroup: number;     // 默认 0
  priority: number;
}
```

**解释器语义（applyStrategy）要点**
- `maskAll`：全 ★（等长）。
- `keepFront/keepEnd/maskMiddle`：通用打星（与现有观感一致）。
- `redact`：返回 `''`。
- `keepDomain`：`keepLocalFront` 默认 1 → 本地部分首 N 位 + ★… + `@域名`（委托 `mask.ts#maskKeepDomain`）。
- `keepSegmentsFront`：按 `delimiter` 切分，前 `keepSegmentsFront` 段原样，其余段逐字符 ★（委托 `mask.ts#maskByDelimiter`）。
- `maskAmount`：委托 `mask.ts#maskAmount`（保留小数点/小数，整数首位保留）。
- `maskName`：委托 `mask.ts#maskName`（复姓表）。
- `replace`：`applyReplace` → `fakeKind ? replaceMap[fakeKind](match) : (replaceWith ?? '[已脱敏]')`，`replaceMap` 来自 `replace.ts`。

### 3.4 Office 元数据模型（文件解析轨道，非正则库）

```ts
export interface OfficeMetaField { name: string; before: string; after: string; }
export interface OfficeMetaResult {
  kind: 'docx' | 'xlsx' | 'pptx' | 'pdf';
  outPath: string;                              // 默认 <原路径>.masked.<ext>
  fields: OfficeMetaField[];                    // 被脱敏的元数据字段
  removedCommentAuthors: string[];              // 批注作者
  removedRevisionAuthors: string[];             // 修订者 lastModifiedBy
}

// lib/officeMeta.ts
export async function stripDocumentMetadata(path: string): Promise<OfficeMetaResult>;
//   内部 invoke('strip_document_metadata', { path }) → Rust 端处理
```

**OOXML 解析路径（docx/xlsx/pptx）**
1. Rust `zip` crate 打开容器，定位 `docProps/core.xml`（`dc:creator`/`dc:lastModifiedBy`/`dc:title`/`dc:subject`）、`docProps/app.xml`（`Company`/`Application`）、`xl/comments1.xml`（批注 `author`）、正文中的修订 `w:author`/`lastModifiedBy`。
2. 将上述字段值替换为空/脱敏占位（作者→`[已脱敏]`、公司→`[已脱敏]`），批注/修订 author 同理。
3. 重新打包写 `outPath`，返回触碰字段列表。

**PDF 元数据路径（尽力支持）**
1. 定位 `/Info` 字典，将 `/Author /Creator /Title /Subject /Producer` 的字符串值**原地空白化**（用等宽空格替换，保持 xref 字节偏移不变）。
2. 定位 XMP 流（`<dc:creator>`/`<dc:contributor>`/`<xmp:CreatorTool>` 等），内容原地空白化（保持 `/Length` 不变）。
3. 扫描版纯图片 PDF（无 /Info、无 XMP 文本）不入本期，命令返回 `fields: []` 并提示。
4. **风险**：字节级空白化对畸形/增量更新 PDF 可能不彻底；若需稳健改写，后续引入 `pdf-lib`（见 §6 权衡）。

---

## 4. 程序调用流（Program Call Flow）

完整时序图见 `docs/sequence-diagram.mermaid`，此处给出关键流程文字版。

### 4.1 启动 / 激活库
```
App 启动 → AppConfigContext.migrateV1()
  → 若 dm.migrated.v1 未置：读旧 dm.customRules → 生成 custom 用户库文件(rulelib.custom.json)
    → activeLibraries 默认 [general]+(有自定义则加 custom)；置 dm.migrated.v1='1'
UI 渲染 LibraryManager：列出 builtin(只读)+用户/导入库(可编辑)，按 activeLibraries 显示启停
切换库启停 → setActiveLibraries → saveJSON(dm.activeLibraries)
```

### 4.2 脱敏（新引擎 applyRules）
```
用户输入/选文件 → TextMode/FileMode 调 resolveActiveRules(activeLibraries) → ResolvedRule[]
  → maskText(text, {rules, mode}) / collectSpans(...)
  → 逐 ResolvedRule：regex.exec；若 captureGroup>0 仅对指定组套策略、字面量保留；否则整串套 applyStrategy/applyReplace
  → 排序(start) + 去重叠(priority) → {text, count, spans}
  → 渲染结果 / 表格列级对比 / 检测高亮
```

### 4.3 导入 / 导出（按 id 合并）
```
导出：LibraryManager 选库 → exportLibrary(lib) → 写出 rulelib.<id>.json（可下载转发）
导入：选 .json → importLibrary(parsed)
  → 校验库 id；冲突则重命名(imported.<id> 或 <id>_2)
  → 遍历 rules：已存在 id→更新字段，新 id→追加
  → 落盘 rulelib.<newId>.json；返回 {updated, added}
  → toast「已更新 N 条 / 新增 M 条」
```

### 4.4 Office 元数据剥离
```
FileMode 选 Office/PDF → 勾选"元数据脱敏" → stripDocumentMetadata(path)
  → invoke('strip_document_metadata') → Rust 端 OOXML(zip 改写)/PDF(字节空白化)
  → 返回 OfficeMetaResult → 展示脱敏字段清单 + 输出路径
```

---

## 5. 待确认项（Anything UNCLEAR / 真正遗留）

1. **finance/it/hr 域库最终规则清单**：PRD P1-1 标注"最终清单与 Jason 按域确认"。设计已定结构（仅领域专属规则），具体条目待 Jason 拍板——属内容填充，不影响架构（T01 内置库 JSON 先放候选清单，可后续增删）。
2. **PDF 字节级空白化的健壮性边界**：畸形/增量更新 PDF 可能残留；已文档化为风险（§10），稳健方案为后续 pdf-lib（§6）。
3. **Rust `zip` crate 版本与构建**：本期唯一新增后端依赖，需在 Cargo 锁定版本并验证 Tauri 构建（§10）。

> Q1–Q7 全部已在 §0 定稿，无其余对用户阻塞的开放项。

---

# Part B：任务分解

## 6. 所需依赖包（Required Packages）

**前端 npm 依赖零新增**，全部复用现有：
```
- react@^18.3.1: UI 框架（现有）
- @tauri-apps/api@^2.0.0: invoke / webviewWindow（现有）
- @tauri-apps/plugin-dialog@^2.0.0: open/save/ask（现有）
- @tauri-apps/plugin-fs@^2.0.0: 读写应用数据目录库文件（现有，本期启用）
- xlsx@^0.18.5: 表格（现有）
- vitest@^2.0.4: 测试（现有）
```

**后端新增（Cargo.toml）**
```
- zip = "0.6"  ← OOXML 解压改写（本期唯一必要后端新增；前端 npm 零新增）
```

**权衡标注（pdf-lib）**
```
- pdf-lib（npm）：本期【不引入】。PDF 元数据走 Rust 端字节/串级原地空白化（无新依赖）。
  理由：避免新增较大前端依赖；PDF 仅需清作者/公司等字段，空白化足够覆盖 v1。
  若后续需要稳健 PDF 改写（增量更新/加密 PDF），再将 pdf-lib 作为可选例外引入并标注。
```

---

## 7. 任务列表（Task List，按依赖排序，共 5 个）

> 硬性约束：≤5 任务、每任务 ≥3 文件、按功能层次分组、T01 为基础设施。

### T01 引擎核心 + 内置库（P0：规则数据化 / 策略解释器 / 库加载解析）
**目的**：所有后续任务的地基——新数据模型、策略解释器、库解析、内置库 JSON。

| 文件 | 动作 |
|------|------|
| `src/engine/types.ts` | ✎ 新增 `MaskStrategy`(10)/`FakeKind`/`RuleDef`/`RuleLibrary`/`LibraryActivation`/`ResolvedRule`/`OfficeMeta*`；弃用 `Rule`/`CustomRule` |
| `src/engine/maskStrategy.ts` | ★ `applyStrategy`/`applyReplace`（10 策略 + fakeKind） |
| `src/engine/libraryManager.ts` | ★ `loadBuiltinLibraries`/`loadUserLibraries`/`resolveActiveRules`/`exportLibrary`/`importLibrary` |
| `src/engine/masker.ts` | ✎ `resolveActiveRules` + 新签名 `collectSpans/maskText` + captureGroup |
| `src/engine/mask.ts` | ✎ 保留旧函数 + 新增 `maskKeepDomain`/`maskByDelimiter` |
| `src/engine/rules.ts` | ✎ 弃用硬编码 `RULES`（仅留兼容 shim） |
| `src/rules/builtin/general.json` `finance.json` `it.json` `hr.json` | ★ 内置库数据 |
| `src/rules/builtin/index.ts` | ★ 静态导入注册 `BUILTIN_LIBRARIES` |
| `tsconfig.json` | ✎ 确保 `resolveJsonModule: true` |
| `src/engine/__tests__/maskStrategy.test.ts` | 🧪 10 策略等价 + fakeKind + captureGroup |
| `src/engine/__tests__/libraryManager.test.ts` | 🧪 激活并集 / 按 id 合并 / 库 id 冲突重命名 |
| `src/engine/__tests__/masker.test.ts` | ✎ 改写为 `{rules, mode}` 签名，回归 text/count/spans |
| `src/engine/__tests__/mask.test.ts` | ✎ 追加 `maskKeepDomain`/`maskByDelimiter` |

**测试要求**：`npm run test` 全绿；重点验证 10 策略与现有 mask 行为逐条等价、importLibrary 合并语义、`MaskResult` 契约不变（旧调用方零破坏）。
**依赖**：无（起点）。**优先级**：P0。

### T02 迁移与配置层（P0：Context 重写 + storage + 首次启动迁移）
**目的**：把"激活库"模型落到 Context 与持久化，并完成旧 `selectedTypes`/`customRules` 兼容迁移。

| 文件 | 动作 |
|------|------|
| `src/storage.ts` | ✎ 新增 `activeLibraries`/`migratedV1` key；旧 key 标记弃用 |
| `src/context/AppConfigContext.tsx` | ✎ 废弃 `selectedTypes`/`customRules`，新增 `activeLibraries`+`libraries`+`migrateV1()` |
| `src/engine/customRule.ts` | ✎ 标记 `@deprecated`，加 `oldCustomRuleToRuleDef`（迁移 adapter） |
| `src/App.tsx` | ✎ 启动调用 `migrateV1()` |
| `src/engine/__tests__/migration.test.ts` | 🧪 旧 customRules→custom 库、activeLibraries 默认、幂等 |

**测试要求**：migration 幂等（多次启动不重复建库）、旧 `selectedTypes` 不再被读取、库文件正确写出。
**依赖**：T01。**优先级**：P0。

### T03 规则库管理 UI + 模式接入（P0/P1：LibraryManager + Text/File 接入）
**目的**：取代 `RuleManager`，提供库列表/规则明细/导入导出/编辑 UI，并把文本与文件模式接入激活库。

| 文件 | 动作 |
|------|------|
| `src/components/LibraryManager.tsx` | ★ 新面板（库启停 + 规则明细 + 导入导出 + 单条编辑 + 预览测试台；内置只读置灰） |
| `src/components/RuleManager.tsx` | ✎ 标记弃用，待移除（避免断链） |
| `src/components/TextMode.tsx` | ✎ 接入 `resolveActiveRules(activeLibraries)` → `maskText` |
| `src/components/FileMode.tsx` | ✎ 正文/表格/图片掩码统一走 `ResolvedRule[]` |

**测试要求**：UI 走人工冒烟；逻辑均在 engine（T01/T02 已覆盖）。
**依赖**：T01、T02。**优先级**：P0（UI）/P1（域库内容填充随 JSON 落地）。

### T04 Office/PDF 元数据轨道（P1：文件解析脱敏）
**目的**：OOXML + PDF 元数据脱敏（独立于正则库）。

| 文件 | 动作 |
|------|------|
| `src-tauri/Cargo.toml` | ✎ 新增 `zip = "0.6"` |
| `src-tauri/src/commands.rs` | ✎ 新增 `app_data_dir` + `strip_document_metadata`（OOXML zip 改写 / PDF 字节空白化） |
| `src-tauri/src/lib.rs` | ✎ 注册两命令 |
| `src/lib/officeMeta.ts` | ★ `stripDocumentMetadata` 薄封装 |
| `src/components/FileMode.tsx` | ✎ 新增"元数据脱敏"分支调用 |

**测试要求**：Rust 命令单测（解析改写后字段清空、xref 偏移有效）；前端走人工冒烟（docx/xlsx/pptx/pdf 各一例）。
**依赖**：T01（类型）。可与 T02/T03 并行。**优先级**：P1。

### T05 收尾：回归 + 文档 + 兼容兜底（P1）
**目的**：全量回归、使用文档、旧 key 兼容兜底与风险收敛。

| 文件 | 动作 |
|------|------|
| `src/engine/__tests__/mask.test.ts` | ✎ 确认新函数用例全绿（如 T01 未覆盖完） |
| `src/engine/__tests__/migration.test.ts` | ✎（收口）旧 `selectedTypes` 兜底守卫 |
| `docs/README.md` | ★ 使用文档（导入导出、激活库、元数据脱敏、迁移说明） |
| `docs/design-rulelib-2026-08-06.md` | ★ 本设计 |
| `docs/sequence-diagram.mermaid` / `docs/class-diagram.mermaid` | ★ 抽取图 |

**测试要求**：`npm run test` + `npm run build`（tsc 严格）全绿；核对现有 25+ 测试经 T01/T02 改写后仍通过或已等价更新；Rust 侧 `cargo build` 通过（zip crate）。
**依赖**：T01、T02、T03、T04。**优先级**：P1。

---

## 8. 共享知识（Shared Knowledge）

### 8.1 localStorage key 命名（统一前缀 `dm.`，只存配置/元数据，不存内容）
```
dm.activeLibraries  → string[]                 （激活的库 id；取代旧 selectedTypes）
dm.mode             → 'mask' | 'replace'       （保留）
dm.colConfigs       → Record<filePath, Record<colIdx, ColMode>>  （保留）
dm.migratedV1       → '1'                       （迁移完成标志）
dm.selectedTypes    → [弃用] 不再读取（保留以便回滚观察）
dm.customRules      → [弃用] 迁移后不再读取（保留以便回滚观察）
```
用户/导入库文件：应用数据目录 `rulelib.<libId>.json`（经 `app_data_dir` 命令 + `@tauri-apps/plugin-fs`）。

### 8.2 迁移脚本要点（Q6）
- 触发：App 启动 `migrateV1()`，仅当 `dm.migratedV1` 未置时执行（幂等）。
- 旧 `dm.customRules`（旧 `CustomRule[]`）→ 映射为 `custom` 用户库 `RuleDef[]`：`id` 加 `custom.` 前缀，`domain='custom'`，`builtin=false`，`strategy` 由旧 `mode`+`keepStart/keepEnd` 推导（`mask`→`maskMiddle`，`replace`→`replace`+`replaceWith`），`category='自定义'`，`priority=50`，`enabled` 沿用。
- 写出 `rulelib.custom.json`；`activeLibraries` 默认 `[general]` +（有自定义规则则加 `'custom'`）。
- 置 `dm.migratedV1='1'`；旧 key 保留不删（兜底）。
- `selectedTypes` 模型完全废弃：引擎不再按类型过滤，统一由激活库并集决定生效规则。

### 8.3 内置库升级约定（Q5）
- 内置库（`builtin:true`，`gen./fin./it./hr.` 命名空间）随包发布、只读；应用更新时被新包覆盖，**无用户数据丢失风险**（用户无法改其内容）。
- 用户库（`custom`）与导入库（导入命名空间）存应用数据目录 `.json`，升级**始终保留**，不与内置库混淆。

### 8.4 扩展策略语义 + 命名空间约定（Q1/Q7）
- 10 策略语义见 §3.1；`maskMiddle/keepFront/keepEnd/maskAll/redact` 为通用打星，`keepDomain/keepSegmentsFront/maskAmount/maskName` 为保真专用，`replace` 配 `fakeKind`/`replaceWith`。
- 规则 id 命名空间：`gen.`/`fin.`/`it.`/`hr.`（内置）、`custom.`（用户库）、`<libId>.`（导入库，导入库须自携唯一 `libId` 并以其作规则 id 前缀防撞）。
- 导入库 id 冲突 → 自动重命名（`imported.<id>` 或 `<id>_2`）；规则级按 id 合并（同名更新、新追加），绝不静默覆盖用户库。

### 8.5 覆盖率/兼容性断言
- `MaskResult` 仅改内部实现，对外 `{text, count, spans}` 语义不变；调用方（`TextMode`/`FileMode`/`tableUtils`）无需改返回处理。
- `mask.ts`/`replace.ts` 既有函数保留并仍被单测覆盖，解释器委托它们以保证保真、降低行为漂移。

---

## 9. 任务依赖图（Task Dependency Graph）

```mermaid
graph LR
  T01[T01 引擎核心+内置库<br/>types/maskStrategy/libraryManager/masker<br/>+4 内置JSON] --> T02[T02 迁移与配置层<br/>storage/AppConfig/migrateV1]
  T01 --> T03[T03 规则库管理UI+模式接入<br/>LibraryManager+Text/File]
  T01 --> T04[T04 Office/PDF元数据轨道<br/>zip命令+officeMeta+FileMode分支]
  T02 --> T03
  T03 --> T05[T05 收尾<br/>回归+build+README+兜底]
  T04 --> T05
```

---

## 10. 风险提示（与现有代码的冲突点）

| 风险 | 等级 | 说明与对策 |
|------|------|-----------|
| `maskText`/`collectSpans` 签名变更波及 25+ 测试 | 中 | 改为 `{rules, mode}`；T01/T05 改写测试并核对 `text/count/spans` 断言不变；禁止改 `MaskResult` 语义。 |
| `rules.ts` 硬编码 `RULES` 移除 | 中 | 所有调用方改为 `resolveActiveRules(activeLibraries)`；T01 提供兼容 shim，T03 完成模式接入。 |
| 旧 `selectedTypes`/`customRules` 迁移破坏旧数据 | 中 | `migrateV1()` 幂等、旧 key 保留不删；T02 单测验证幂等与默认激活；提供回滚观察路径。 |
| OOXML/PDF 解析失败兜底 | 中 | Rust 命令 try/catch，失败返回 `fields:[]` + 错误信息，前端 toast 提示且不阻断其他文件；PDF 畸形/增量更新可能残留（§5）。 |
| Rust `zip` crate 引入构建风险 | 中 | 本期唯一后端新增依赖；T04 在 `cargo build` 验证版本兼容；锁定 `zip = "0.6"`。 |
| 扫描版纯图片 PDF 无元数据 | 低 | 不入本期；命令返回空 fields 并提示，避免误导。 |
| 域库（finance/it/hr）内容待 Jason 确认 | 低 | 结构已定，仅内容填充；T01 先放候选清单，不影响架构。 |
| `columnRules.ts` 维持常量导致列识别与规则库不同源 | 低 | 本期明确不数据化（Q6）；`guessColModes` 继续引用，后续可独立数据化。 |
| `keepMiddle` 对 QQ 中间星数由固定 3 改为按长度 | 低 | 标注为"更合理自适应"，属观感微调；如强需旧观感可单独规则配置。 |

---

*（设计完。交付物：本 `docs/design-rulelib-2026-08-06.md` + `docs/sequence-diagram.mermaid` + `docs/class-diagram.mermaid`）*
