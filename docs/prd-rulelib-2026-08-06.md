# PRD：可导入导出的脱敏规则库（Rule Library）

> 产品经理：许清楚 ｜ 版本：v1（本期范围）｜ 日期：2026-08-06
> 上游代码核对：`src/engine/rules.ts`、`mask.ts`、`replace.ts`、`customRule.ts`、`masker.ts`、`columnRules.ts`、`components/RuleManager.tsx`、`FileMode.tsx`、`docs/system_design.md`

---

## 1. 项目信息

| 项 | 内容 |
|----|------|
| Language | 中文（文档/UI） |
| Programming Language | Tauri v2 + React 18 + TypeScript + Vite + Tailwind CSS（沿用现有栈，无新增依赖） |
| Project Name | `rule_library` |
| 原始需求复述 | Jason 调好一套通用脱敏规则后，希望升级时能把规则文件直接发给同事，同事导入即用、无需从零重建；同时需要内置「财务 / IT / 人事」领域规则库，按需激活补充通用库。现有规则系统写死在 `rules.ts`、自定义规则存 localStorage，**无"库"概念、无分类、无导入导出**。 |

---

## 2. 产品目标

把现有"写死的 10 类规则 + localStorage 自定义规则"重构为**纯数据驱动的、可导入导出的多库规则体系**，让规则像文件一样在团队间分发复用，并以内置领域库覆盖财务/IT/人事场景。

---

## 3. 用户故事

1. **Jason 调好规则导出给同事**：作为资深用户，Jason 在「我的规则」库里增删改一批规则并调好参数后，可一键把该库导出为 `.json` 文件，通过聊天/邮件发给同事。
2. **同事导入即用**：作为新同事，收到 `.json` 后点「导入库」，规则按 id 合并进本地（同名更新、新规则追加），无需重新配置即可脱敏，效果与 Jason 一致。
3. **按需激活 finance/it/hr**：作为财务/IT/运维用户，处理对应业务文件时，勾选激活「财务库 / IT库 / 人事库」，与通用库叠加生效，领域专属规则（如税号、MAC、工号）立即可用。
4. **编辑 / 启停单条规则**：作为普通用户，可在管理面板按分类浏览规则，单独开关某条规则、修改其正则或掩码策略，变更即时作用于后续脱敏。
5. **Office 文件元数据脱敏**：作为处理 Word/Excel/PDF/PPT 的用户，导入含作者/公司/修订者等元数据的文档后，工具解析 OOXML/PDF 结构并清除敏感元数据（属文件解析轨道，非正则库范畴）。

---

## 4. 需求池

### P0（Must have，本期必须交付）

| 编号 | 需求 | 说明 / 验收口径 |
|------|------|----------------|
| P0-1 | **规则全数据化（RuleDef + 策略枚举）** | 现有 `Rule` 收敛为纯 JSON 的 `RuleDef`（见 §7）。定义掩码策略枚举 `MaskStrategy = maskAll / keepFront / keepEnd / maskMiddle / replace / redact`。现有 10 类规则的 mask 行为须迁移为策略版（等价性见 §4 注与 §6 待确认 Q1/Q2）。 |
| P0-2 | **多库结构 general/finance/it/hr** | 内置随包发布 `general / finance / it / hr` 四个库；内置库只读（不可删、不可改内容）；用户库/导入库可增删改。规则 id 用命名空间 `gen./fin./it./hr./custom.` 防撞。引擎激活集 = 所有"已启用库"中"已启用规则"的并集。 |
| P0-3 | **导入 / 导出（按 id 合并）** | 导出：选中库 → 写出 `.json`（`RuleLibrary` schema）。导入：解析 `.json`，**按 id 合并**——已存在 id 更新字段、新 id 追加，不丢本地已有配置与启用状态。导入库落盘为应用数据目录下的 `.json` 实体文件（便于二次转发）。 |
| P0-4 | **general 库内容** | 身份 10 类（身份证/银行卡/手机/邮箱/车牌/QQ微信/IP/金额/姓名/地址）+ 订单物流客户编码 + 供应商税号（统一社会信用代码）+ 合同项目编号 + SQL 连接串/密码。会议纪要/销售报表复用"姓名+金额+表头识别"，不单列新规则。 |
| P0-5 | **上下文规则（捕获组打星）** | `RuleDef` 支持 `captureGroup`：正则带捕获组时，仅对指定分组执行掩码策略，其余字面量原样保留，覆盖合同号/订单号/SQL 密码等无固定格式场景。 |

> **P0 迁移依据（现有 10 类 → 策略映射，供架构师细化）**
>
> | 现有规则 | 现有 mask 行为 | 建议策略 | 备注 |
> |---------|---------------|---------|------|
> | 身份证 idcard | 前6 + 8★ + 后4 | `maskMiddle`(keepFront=6, keepEnd=4) | 等价 |
> | 银行卡 bankcard | 全★ 仅留后4 | `keepEnd`(4) | 等价 |
> | 手机号 phone | 前3 + **** + 后4 | `maskMiddle`(3,4) | 等价 |
> | 车牌 plate | 前1 + ★* | `keepFront`(1) | 等价 |
> | 地址 address | 中文逐个★ | `maskAll` | 等价（整段变★） |
> | QQ/微信 im | 前2 + *** + 后2 | `maskMiddle`(2,2) | 近似（现有中间固定 3 颗★） |
> | 邮箱 email | 首字符 + ★ + 域名 | — | ⚠ 无法用 6 策略等价表达（保留域名），见 Q1 |
> | IP ip | 前两段保留 | — | ⚠ 无法用 6 策略等价表达（按八位组），见 Q1 |
> | 金额 amount | 保留小数/首整数位 | — | ⚠ 无法用 6 策略等价表达（保留小数），见 Q1 |
> | 姓名 name | 复姓判首1-2 + ★ | — | ⚠ 复姓逻辑无法用单一 keepFront 等价，见 Q1 |

### P1（Should have，本期交付但优先级次之）

| 编号 | 需求 | 说明 |
|------|------|------|
| P1-1 | **finance/it/hr 内置库内容填充** | 作为 general 的"精简补充"，只放领域专属规则（身份靠同时激活 general）。候选：finance=对公账号/联行号/发票代码号码/交易流水号；it=MAC/内网域名/API Key/Access Token/私钥/工单号；hr=工号/社保号/公积金账号/入职日期。最终清单与 Jason 按域确认。 |
| P1-2 | **规则库管理面板 UI** | 取代/整合现有 `RuleManager`：库列表（启停开关）+ 规则明细（按 `category` 分组）+ 导入/导出按钮 + 单条规则编辑（regex/flags/strategy/keepFront/keepEnd/replaceWith/captureGroup/启停/删除）。内置库禁删禁改。 |
| P1-3 | **Office/PDF 元数据解析脱敏** | 解析 Word/Excel/PDF/PPT 的文件属性/批注/修订记录（作者、公司、修订者等），脱敏后导出。属文件解析轨道（OOXML/PDF 结构解析），**不纳入正则规则库**。封面范围见 Q3。 |

### P2（Nice to have，后续规划）

| 编号 | 需求 | 说明 |
|------|------|------|
| P2-1 | 规则版本管理 | `RuleDef`/`RuleLibrary` 版本号与变更历史、回滚。 |
| P2-2 | 导入冲突可视化 | 合并时展示"将更新/将新增/字段差异"的 Diff 视图（非仅静默合并）。 |
| P2-3 | 库市场 / 共享 | 内部规则库分发中心、评价、一键订阅。 |

> **后续规划（明确不纳入 v1）**：文本贴入 / 文件拖入 / 截图 OCR 三合一输入入口统一（决策 #8）——本期各入口维持现状，规则库对三类输入一视同仁即可，不排进需求池。

---

## 5. UI 设计稿（规则库管理面板）

```
┌──────────────────────────────────────────────────────────────────────┐
│  规则库管理                                  [导入库]  [导出选中库]      │
├──────────────────┬───────────────────────────────────────────────────┤
│ 库列表（左栏）     │  规则明细（中栏 · 按 category 分组）                │
│                  │                                                   │
│ ☑ 通用 general   │  ▸ 身份信息                                        │
│   内置·只读       │   [✓] 身份证号   gen.idcard    /^\\d{17}[\\dXx]/g   │
│ ☑ 财务 finance   │   [✓] 手机号     gen.phone     /^1[3-9]\\d{9}/g     │
│   内置·只读       │   [✓] 银行卡号   gen.bankcard  /^\\d{16,19}/g       │
│ ☐ IT   it        │   [✓] 邮箱       gen.email     /.../g              │
│   内置·只读       │   ...                                             │
│ ☑ 人事 hr        │  ▸ 财务单据                                        │
│   内置·只读       │   [✓] 供应商税号 fin.taxno    /^91[0-9]{16}[0-9X]/g│
│ ☑ 我的规则 custom │   [✓] 合同项目编号 fin.contract /^.../g            │
│   用户库·可编辑    │  ▸ IT资产                                         │
│                  │   [✓] SQL连接串  gen.sqlconn   /password=([^&]+)/gi │
│ [＋ 新建规则]      │   （captureGroup=1 · maskAll）                      │
│                  │   ...                                             │
├──────────────────┴───────────────────────────────────────────────────┤
│ 编辑区（选中规则 → 底部抽屉 / 右侧面板）                                │
│ 名称 │ 正则 │ flags(g) │ 策略(下拉) │ 保留前 │ 保留后 │ 替换串 │ 捕获组 ││
│ [启用开关]                                            [保存] [删除*]   │
│ *仅用户库/导入库可删；内置库置灰                                          │
└──────────────────────────────────────────────────────────────────────┘
```
要点：左栏"库"启停 = 整体激活；中栏"规则"启停 = 单条开关；内置库（gen/fin/it/hr）编辑/删除置灰；导入/导出在顶部。

---

## 6. 待确认问题（Open Questions）

1. **复杂 mask 的等价性（关键）**：邮箱（保留域名）、IP（保留前两段）、金额（保留小数）、姓名（复姓判断）、QQ（固定 3 颗★）现有行为**无法被 6 个原始策略枚举逐字等价表达**。需确认迁移口径是：
   - (A) **语义等价**——扩展策略表达力（如 `maskMiddle` 增加"按分隔符保留段"子参数，或新增专用策略），完整保留现有脱敏效果；还是
   - (B) **策略化近似**——用最接近的 6 策略近似（如邮箱→`keepFront(1)`），接受可读性损失并文档化。
   - 建议默认 (A) 以兑现"不丢现有脱敏效果"。
2. **"replace" 语义冲突（关键）**：现有 replace 模式是**生成随机逼真假数据**（`replaceIdCard` 等），而决策里 `replace` = "替换为固定串"。6 策略 + `replaceWith` 字段无法承载随机假数据。需确认 v1 的"替换"是：
   - (A) 固定串（丢逼真假数据能力），还是
   - (B) 保留假数据生成——则需在 `RuleDef` 增加 `fakeKind` 字段/第 7 策略（如 `fake`），迁移现有 replaceX 生成器。
   - 建议 (B) 以保留现有价值，数据结构见 §7 可选扩展。
3. **Office/PDF 元数据脱敏格式范围**：P1-3 具体覆盖哪些格式与元数据字段？（建议 v1：docx/xlsx/pptx 的 core.xml+app.xml+批注+修订者，pdf 的 Info 字典与 XMP；扫描版 PDF 图片元数据不入本期）。需 Jason 确认文档类型清单。
4. **导入冲突的 UI 呈现**：按 id 合并为静默合并（P0），但 P2 计划做可视化 Diff；是否需要在 v1 先给出"已更新 N 条 / 新增 M 条"的轻量提示？建议 v1 至少 toast 提示合并结果。
5. **内置库随包发布的版本机制**：内置库随包放 `src/rules/builtin/`，但用户已导入同名库/修改过内置规则时，升级如何避免覆盖用户数据？需确认：内置库升级策略（覆盖 vs 跳过 vs 版本号比对）+ 用户库与内置库 id 命名空间隔离方案。
6. **与现有 `selectedTypes` / `customRules` 的集成**：`masker.ts` 的 `resolveRules` 现基于 `selectedTypes + customRules`；新体系改为"激活库并集"。需架构师确认：
   - `selectedTypes` 是否废弃或转为 UI 过滤；
   - 现有 localStorage 里的 `customRules` 是否迁移为初始 `custom` 用户库（数据兼容）；
   - `columnRules.ts`（列识别规则库，独立于脱敏规则库）本期是否一并数据化，还是维持代码常量。
7. **跨库 id 冲突**：用户自建 `custom.xxx` 与导入库 `custom.xxx` 同名时合并策略是否与内置命名空间一致（建议导入库强制带自身命名空间前缀）。

---

## 7. 数据模型草案（供架构师细化）

### 7.1 掩码策略枚举

```ts
type MaskStrategy =
  | 'maskAll'      // 全打星（整段替换为等长 ★）
  | 'keepFront'    // 保留前 N 位，其余 ★（配 keepFront）
  | 'keepEnd'      // 保留后 N 位，其余 ★（配 keepEnd）
  | 'maskMiddle'   // 保留前后、中间 ★（配 keepFront + keepEnd）
  | 'replace'      // 替换为固定串（配 replaceWith）
  | 'redact';      // 删除 / 置空
```

### 7.2 RuleDef（单条规则）

```ts
interface RuleDef {
  id: string;          // 唯一规则 id，带命名空间，如 "gen.idcard" / "fin.taxno" / "custom.rule_xxx"
  name: string;        // 展示名，如 "身份证号"
  domain: 'general' | 'finance' | 'it' | 'hr' | 'custom';  // 所属域
  category: string;    // 分组标签，如 "身份信息" / "财务单据" / "IT资产" / "人事"
  regex: string;       // 正则源码（字符串，可序列化；非 RegExp 对象）
  flags: string;       // 正则 flags，如 "g" / "gi"
  strategy: MaskStrategy;        // 掩码策略（见 7.1）
  keepFront?: number;  // strategy=keepFront|maskMiddle 时保留前 N 位（默认 0）
  keepEnd?: number;    // strategy=keepEnd|maskMiddle 时保留后 N 位（默认 0）
  replaceWith?: string;// strategy=replace 时固定替换串
  captureGroup?: number; // 上下文规则：指定打星的捕获组序号，默认 0（整串）
  priority: number;    // 优先级，数值大者优先（去重叠用）
  enabled: boolean;    // 是否启用
  builtin: boolean;    // 是否内置库规则（只读、不可删）
  // 可选扩展（若 Q2 选择保留随机假数据，见 §6 Q2）：
  // fakeKind?: 'phone' | 'idcard' | 'bankcard' | 'email' | 'name' | 'ip' | 'plate' | 'im' | 'amount';
}
```

**RuleDef 示例（JSON）**

```json
{
  "id": "gen.idcard",
  "name": "身份证号",
  "domain": "general",
  "category": "身份信息",
  "regex": "\\d{17}[\\dXx]",
  "flags": "g",
  "strategy": "maskMiddle",
  "keepFront": 6,
  "keepEnd": 4,
  "priority": 100,
  "enabled": true,
  "builtin": true
}
```

```json
{
  "id": "gen.sqlconn",
  "name": "SQL连接串/密码",
  "domain": "general",
  "category": "IT资产",
  "regex": "(password|pwd)=([^&\\s]+)",
  "flags": "gi",
  "strategy": "maskAll",
  "captureGroup": 2,
  "priority": 95,
  "enabled": true,
  "builtin": true
}
```

### 7.3 RuleLibrary（规则库文件）

```ts
interface RuleLibrary {
  format: 'rulelib';   // 格式标识，便于解析与版本识别
  version: string;     // schema 版本，如 "1.0"
  id: string;          // 库 id，如 "general" / "finance" / 导入库自定义
  name: string;        // 库展示名，如 "通用规则库"
  author: string;      // 作者 / 来源，如 "builtin" / "Jason"
  description?: string;// 库说明
  domain: 'general' | 'finance' | 'it' | 'hr' | 'custom';
  builtin: boolean;    // 是否随包内置（只读）
  rules: RuleDef[];    // 库内规则集合
}
```

**RuleLibrary 示例（JSON，节选）**

```json
{
  "format": "rulelib",
  "version": "1.0",
  "id": "general",
  "name": "通用规则库",
  "author": "builtin",
  "description": "身份 10 类 + 订单/税号/合同/SQL 等通用敏感信息",
  "domain": "general",
  "builtin": true,
  "rules": [
    { "id": "gen.idcard", "name": "身份证号", "domain": "general", "category": "身份信息",
      "regex": "\\d{17}[\\dXx]", "flags": "g", "strategy": "maskMiddle",
      "keepFront": 6, "keepEnd": 4, "priority": 100, "enabled": true, "builtin": true },
    { "id": "gen.sqlconn", "name": "SQL连接串/密码", "domain": "general", "category": "IT资产",
      "regex": "(password|pwd)=([^&\\s]+)", "flags": "gi", "strategy": "maskAll",
      "captureGroup": 2, "priority": 95, "enabled": true, "builtin": true }
  ]
}
```

### 7.4 激活状态（localStorage）

```ts
// 仅存激活的库 id 集合与（可选）单规则启停覆盖；不存规则内容本身
interface LibraryActivation {
  activeLibraries: string[];   // 如 ["general", "finance", "custom.jason"]
  // 单规则启停若需持久化覆盖，存 ruleOverrides: Record<ruleId, boolean>
}
// 存储 key 建议：dm.activeLibraries（沿用 dm. 前缀，见 system_design §8.1）
```

---

## 8. 范围边界与依赖提示

- **本期规则库 = 脱敏正则规则库（RuleDef）**；`columnRules.ts`（列识别规则库）是独立概念，是否一并数据化见 §6 Q6。
- **Office/PDF 元数据脱敏（P1-3）** 是文件解析轨道，不依赖规则库数据结构，但复用同一"激活/启停"心智模型。
- **引擎改动面**：`masker.ts#resolveRules` 与 `types.ts#Rule/CustomRule` 需重构为库驱动；`RuleManager.tsx` 由新面板取代；`AppConfigContext` 新增 `activeLibraries` 状态。
- **无新增第三方依赖**，与现有栈（Tauri v2 / React 18 / Vite / Tailwind / SheetJS / Tesseract.js / Vitest）一致。

---

*（PRD 完）*
