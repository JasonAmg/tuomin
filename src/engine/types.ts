// src/engine/types.ts

/** 脱敏方式 */
export type MaskMode = 'mask' | 'replace';

/** 自定义规则的可视化类型（普通用户友好） */
export type CustomRuleKind = 'keyword' | 'digits' | 'alnum' | 'prefix' | 'suffix' | 'regex';

/** 内置敏感类型标识 */
export type BuiltinType =
  | 'phone'
  | 'idcard'
  | 'bankcard'
  | 'email'
  | 'name'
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
