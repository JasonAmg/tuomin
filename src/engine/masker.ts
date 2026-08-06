// src/engine/masker.ts
import type { BuiltinType, MaskMode, MatchSpan, MaskResult, CustomRule } from './types';
import { RULES } from './rules';
import { compileCustomRule, applyCustomRule, type CompiledCustomRule } from './customRule';

export interface MaskOptions {
  types: BuiltinType[];
  mode: MaskMode;
  custom: CustomRule[];
}

interface RawMatch extends MatchSpan {
  value: string;
}

export function maskText(text: string, opts: MaskOptions): MaskResult {
  const enabledRules = RULES.filter((r) => opts.types.includes(r.type));
  const compiledCustom: CompiledCustomRule[] = opts.custom
    .filter((c) => c.enabled)
    .map(compileCustomRule);

  const raw: RawMatch[] = [];

  // 内置规则匹配
  for (const rule of enabledRules) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      if (m[0].length === 0) { rule.regex.lastIndex++; continue; }
      raw.push({ start: m.index, end: m.index + m[0].length, type: rule.type, priority: rule.priority, value: m[0] });
    }
  }
  // 自定义规则匹配
  for (const cr of compiledCustom) {
    cr.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = cr.regex.exec(text)) !== null) {
      if (m[0].length === 0) { cr.regex.lastIndex++; continue; }
      raw.push({ start: m.index, end: m.index + m[0].length, type: 'custom', ruleId: cr.id, priority: 1000, value: m[0] });
    }
  }

  // 按位置排序，处理重叠：高优先级优先，跨区间保留
  raw.sort((a, b) => a.start - b.start || b.priority - a.priority);
  const accepted: RawMatch[] = [];
  let cursor = 0;
  for (const span of raw) {
    if (span.start >= cursor) {
      accepted.push(span);
      cursor = span.end;
    }
  }

  // 从后往前替换，避免索引偏移
  let result = text;
  let count = 0;
  for (let i = accepted.length - 1; i >= 0; i--) {
    const span = accepted[i];
    const rule = span.type === 'custom'
      ? compiledCustom.find((c) => c.id === span.ruleId)!
      : RULES.find((r) => r.type === span.type)!;
    let replacement: string;
    if (span.type === 'custom') {
      replacement = applyCustomRule(span.value, rule as CompiledCustomRule);
    } else {
      const fn = opts.mode === 'mask' ? (rule as any).mask : (rule as any).replace;
      replacement = fn(span.value);
    }
    result = result.slice(0, span.start) + replacement + result.slice(span.end);
    count++;
  }
  return { text: result, count };
}
