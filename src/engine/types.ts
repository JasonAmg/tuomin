// src/engine/types.ts

/** 脱敏方式 */
export type MaskMode = 'mask' | 'replace';

/** 实时风险等级（红黄绿灯判定） */
export type RiskLevel = 'red' | 'yellow' | 'green';

/** 自定义规则的可视化类型（普通用户友好） */
export type CustomRuleKind = 'keyword' | 'digits' | 'alnum' | 'prefix' | 'suffix' | 'regex';

/** 内置敏感类型标识 */
export type BuiltinType =
  | 'phone'
  | 'idcard'
  | 'bankcard'
  | 'email'
  | 'name'
  | 'orgname'
  | 'address'
  | 'ip'
  | 'plate'
  | 'im'
  | 'amount';

/** 一条内置规则 */
export interface Rule {
  type: BuiltinType;
  label: string;          // 中文标签
  regex: RegExp;          // 匹配正则（全局）
  priority: number;       // 数值越大优先级越高
  mask: (match: string) => string;       // 掩码策略
  replace: (match: string) => string;    // 假数据生成策略
}

/** 自定义规则 */
export interface CustomRule {
  id: string;
  name: string;
  pattern: string;        // 底层正则源码（简单规则由程序自动生成）
  flags: string;          // 如 "g"
  mode: MaskMode;
  keepStart?: number;     // 掩码时保留前 N 位
  keepEnd?: number;       // 掩码时保留后 N 位
  replacement?: string;   // 替换模式使用的固定串
  enabled: boolean;
  kind?: CustomRuleKind;  // 可视化规则类型（默认 regex，老规则兼容）
  simpleValue?: string;   // 简单规则的值：关键字/长度/前缀/后缀
}

/** 单个匹配片段 */
export interface MatchSpan {
  start: number;
  end: number;
  type: BuiltinType | 'custom';
  ruleId?: string;
  priority: number;
}

/** 单个命中片段的明细（检测/高亮/diff 共用） */
export interface MaskSpanDetail {
  start: number;          // 原文偏移（UTF-16 code unit，与 JS slice 一致）
  end: number;
  type: BuiltinType | 'custom';
  ruleId?: string;        // custom 时为规则 id
  label: string;          // 中文标签：内置 rule.label 或自定义规则 name
  value: string;          // 原值（未脱敏）
  length: number;         // value.length
  /** 命中所代表的风险等级（由匹配规则透传，可能缺省） */
  risk?: RiskLevel;
}

/** 脱敏结果 */
export interface MaskResult {
  text: string;
  count: number;          // 替换处数
  spans: MaskSpanDetail[]; // 按 start 升序，已去重叠
}

/** 表格列处理方式（列配置下拉选项） */
export type ColMode = 'keep' | 'mask' | 'replace' | 'full';

/** 输入安全检查结果 */
export interface SafetyCheckResult {
  charCount: number;
  redHits: string[];      // 命中的红灯关键词（去重）
  redCount: number;
}

/** 本地操作历史条目（元数据，不含内容） */
export interface HistoryEntry {
  ts: string;             // ISO 8601
  mode: 'text' | 'file' | 'model';
  types: string[];
  count: number;
  outputPath?: string;
  fileName?: string;
  durationMs?: number;
}

/** 脱敏日志条目（不含敏感内容） */
export interface LogEntry {
  ts: string;
  fileName: string;
  rows?: number;
  count: number;
  durationMs: number;
}

/** diff 行 */
export interface DiffLine {
  type: 'same' | 'add' | 'remove';
  text: string;
}

// ===== 规则库数据模型（v1，可序列化） =====
// 以下为"可导入导出规则库"功能新增类型；旧 Rule/CustomRule/BuiltinType 等保留以兼容迁移期。

/** 掩码/替换策略（10 值：前 6 为通用打星，后 4 为保真专用，replace 配 fakeKind/replaceWith） */
export type MaskStrategy =
  | 'maskAll'            // 整段替换为等长 ★
  | 'keepFront'          // 保留前 keepFront 位，其余 ★
  | 'keepEnd'            // 保留后 keepEnd 位，其余 ★
  | 'maskMiddle'         // 保留前 keepFront 位 + 后 keepEnd 位，中间 ★
  | 'replace'            // fakeKind? 随机假数据 : 固定串 replaceWith
  | 'redact'             // 删除/置空
  | 'keepDomain'         // 保留 @ 之后域名；本地部分保留前 keepLocalFront 位（邮箱）
  | 'keepSegmentsFront'  // 按 delimiter 切分，保留前 keepSegmentsFront 段，其余段逐字符 ★
  | 'maskAmount'         // 保留小数点与小数位；整数首位保留（金额）
  | 'maskName';          // 复姓表识别：首 1-2 字保留，其余 ★（姓名）

export type FakeKind =
  | 'phone' | 'idcard' | 'bankcard' | 'email'
  | 'name'  | 'ip'     | 'plate'   | 'im'    | 'amount';

export type Domain = 'general' | 'finance' | 'it' | 'hr' | 'custom';

/** 一条可序列化规则定义 */
export interface RuleDef {
  id: string;             // 唯一规则 id，带命名空间，如 "gen.idcard" / "fin.taxno" / "custom.rule_xxx"
  name: string;           // 展示名
  domain: Domain;         // 所属域
  category: string;       // 分组标签
  regex: string;          // 正则源码（字符串，可序列化）
  flags: string;          // 正则 flags，如 "g" / "gi"
  strategy: MaskStrategy; // 掩码/替换策略
  keepFront?: number;
  keepEnd?: number;
  keepLocalFront?: number;
  keepSegmentsFront?: number;
  delimiter?: string;
  replaceWith?: string;   // strategy=replace 且无 fakeKind/tokenKey 时固定替换串
  fakeKind?: FakeKind;    // strategy=replace 时走随机假数据生成器（不可逆但逼真）
  tokenKey?: string;      // strategy=replace 时走可逆 tokenization；全局 key 可覆盖
  captureGroup?: number;  // 上下文规则：指定打星的捕获组序号（默认 0 = 整串）
  priority: number;       // 优先级，数值大者优先
  enabled: boolean;
  builtin: boolean;       // 是否内置库规则（只读、不可删）
  /** 该规则命中所代表的风险等级（红黄绿灯）；缺省时由引擎按 domain/category 推断 */
  risk?: RiskLevel;
}

/** 一个规则库（可导入/导出为 JSON） */
export interface RuleLibrary {
  format: 'rulelib';
  version: string;
  id: string;             // 库 id，须唯一
  name: string;
  author: string;
  description?: string;
  domain: Domain;
  builtin: boolean;
  rules: RuleDef[];
}

export interface LibraryActivation {
  activeLibraries: string[];
}

/** 编译后的规则（引擎内部消费，含 RegExp 实例） */
export interface ResolvedRule {
  id: string;
  regex: RegExp;
  strategy: MaskStrategy;
  params: {
    keepFront?: number;
    keepEnd?: number;
    keepLocalFront?: number;
    keepSegmentsFront?: number;
    delimiter?: string;
    replaceWith?: string;
  };
  fakeKind?: FakeKind;
  tokenKey?: string;
  captureGroup: number;
  priority: number;
  /** 该规则命中所代表的风险等级；缺省时由 resolveActiveRules 推断 */
  risk?: RiskLevel;
  /** 规则中文展示名（透传自 RuleDef.name；用于命中摘要展示） */
  name?: string;
}

export interface OfficeMetaField { name: string; before: string; after: string; }
export interface OfficeMetaResult {
  kind: 'docx' | 'xlsx' | 'pptx' | 'pdf';
  outPath: string;
  fields: OfficeMetaField[];
  removedCommentAuthors: string[];
  removedRevisionAuthors: string[];
}
