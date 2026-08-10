// src/engine/masker.ts
import type { BuiltinType, MaskMode, MatchSpan, MaskResult, MaskSpanDetail, CustomRule, ResolvedRule } from './types';
import { RULES } from './rules';
import { compileCustomRule, applyCustomRule, type CompiledCustomRule } from './customRule';
import { applyStrategy, applyReplace } from './maskStrategy';
import { toSimplified } from './chineseNormalize';

export interface MaskOptions {
  /** 新模型：直接传入编译后的规则（来自 resolveActiveRules） */
  rules?: ResolvedRule[];
  /** 旧模型（兼容期）：选中类型 + 自定义规则 */
  types?: BuiltinType[];
  mode: MaskMode;
  custom?: CustomRule[];
  /** 列替换 fallback 密钥：当 replace 模式未命中规则时，用此密钥对整个单元格做可逆 tokenize */
  tokenKey?: string;
}

interface RawMatch extends MatchSpan {
  value: string;
  label: string;
  ruleId?: string;
}

/** 解析规则全集：新模型用传入 rules；旧模型用 selectedTypes + 编译自定义规则 */
function resolveLegacy(opts: MaskOptions): { enabledRules: typeof RULES; compiledCustom: CompiledCustomRule[] } {
  const types = opts.types ?? [];
  const enabledRules = RULES.filter((r) => types.includes(r.type));
  const compiledCustom: CompiledCustomRule[] = (opts.custom ?? [])
    .filter((c) => c.enabled)
    .map(compileCustomRule);
  return { enabledRules, compiledCustom };
}

/** 统一收集原始命中片段（含 captureGroup 仅取捕获组的处理） */
function collectRaw(text: string, opts: MaskOptions): RawMatch[] {
  const t = text == null ? '' : String(text);
  // 繁体转简体后做匹配，span 位置按 1:1 字符对齐，最终 value 仍取原文
  const nt = toSimplified(t);
  const raw: RawMatch[] = [];

  // —— 新模型：ResolvedRule[] ——
  if (opts.rules && opts.rules.length > 0) {
    for (const rule of opts.rules) {
      const needIndices = rule.captureGroup > 0;
      const re = needIndices
        ? new RegExp(rule.regex.source, rule.regex.flags.includes('d') ? rule.regex.flags : rule.regex.flags + 'd')
        : rule.regex;
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(nt)) !== null) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        if (needIndices && m.indices && m.indices[rule.captureGroup]) {
          const [gs, ge] = m.indices[rule.captureGroup];
          raw.push({ start: gs, end: ge, type: 'custom', ruleId: rule.id, priority: rule.priority, value: t.slice(gs, ge), label: rule.name ?? rule.id });
        } else {
          raw.push({ start: m.index, end: m.index + m[0].length, type: 'custom', ruleId: rule.id, priority: rule.priority, value: t.slice(m.index, m.index + m[0].length), label: rule.name ?? rule.id });
        }
      }
    }
    return raw;
  }

  // —— 旧模型：RULES + 自定义 ——
  const { enabledRules, compiledCustom } = resolveLegacy(opts);
  for (const rule of enabledRules) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(nt)) !== null) {
      if (m[0].length === 0) { rule.regex.lastIndex++; continue; }
      raw.push({ start: m.index, end: m.index + m[0].length, type: rule.type, priority: rule.priority, value: t.slice(m.index, m.index + m[0].length), label: rule.label });
    }
  }
  for (const cr of compiledCustom) {
    cr.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = cr.regex.exec(nt)) !== null) {
      if (m[0].length === 0) { cr.regex.lastIndex++; continue; }
      raw.push({ start: m.index, end: m.index + m[0].length, type: 'custom', ruleId: cr.id, priority: 1000, value: t.slice(m.index, m.index + m[0].length), label: cr.name });
    }
  }
  return raw;
}

/**
 * 仅扫描不修改：返回命中明细。排序→去重叠算法与 maskText 完全一致。
 * 支持新模型（captureGroup 仅标记捕获组）与旧模型（types/custom）。
 */
export function collectSpans(text: string, opts: MaskOptions): MaskSpanDetail[] {
  const t = text == null ? '' : String(text);
  const raw = collectRaw(t, opts);

  raw.sort((a, b) => a.start - b.start || b.priority - a.priority);
  const accepted: RawMatch[] = [];
  let cursor = 0;
  for (const span of raw) {
    if (span.start >= cursor) {
      accepted.push(span);
      cursor = span.end;
    }
  }

  return accepted.map((span) => ({
    start: span.start,
    end: span.end,
    type: span.type,
    ruleId: span.ruleId,
    label: span.label,
    value: span.value,
    length: span.value.length,
    // 透传命中规则的风险等级（仅新模型 rules 有 risk；旧模型/custom 为 undefined）
    risk: opts.rules && span.ruleId ? opts.rules.find((r) => r.id === span.ruleId)?.risk : undefined,
  }));
}

export function maskText(text: string, opts: MaskOptions): MaskResult {
  const t = text == null ? '' : String(text);
  const spans = collectSpans(t, opts);
  const compiledCustom = resolveLegacy(opts).compiledCustom;

  let result = t;
  let count = 0;
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i];
    let replacement: string;
    if (span.ruleId && opts.rules) {
      const rule = opts.rules.find((r) => r.id === span.ruleId);
      if (!rule) continue;
      replacement = opts.mode === 'replace' ? applyReplace(rule, span.value) : applyStrategy(rule, span.value);
    } else if (span.type === 'custom') {
      const cr = compiledCustom.find((c) => c.id === span.ruleId);
      if (!cr) continue;
      replacement = applyCustomRule(span.value, cr);
    } else {
      const r = RULES.find((rl) => rl.type === span.type);
      if (!r) continue;
      const fn = opts.mode === 'mask' ? r.mask : r.replace;
      replacement = fn(span.value);
    }
    result = result.slice(0, span.start) + replacement + result.slice(span.end);
    count++;
  }
  return { text: result, count, spans };
}
