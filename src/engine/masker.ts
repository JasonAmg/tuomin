// src/engine/masker.ts
import type { BuiltinType, MaskMode, MatchSpan, MaskResult, MaskSpanDetail, CustomRule } from './types';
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

/** 解析规则全集：启用中的内置规则 + 编译后的自定义规则 */
function resolveRules(opts: MaskOptions): { enabledRules: typeof RULES; compiledCustom: CompiledCustomRule[] } {
  const enabledRules = RULES.filter((r) => opts.types.includes(r.type));
  const compiledCustom: CompiledCustomRule[] = opts.custom
    .filter((c) => c.enabled)
    .map(compileCustomRule);
  return { enabledRules, compiledCustom };
}

/**
 * 仅扫描不修改：返回命中明细（检测模式 / 正则测试台 / 列识别采样共用）。
 * 匹配→排序→去重叠算法与 maskText 完全一致（spans 按 start 升序、已去重叠）。
 */
export function collectSpans(text: string, opts: MaskOptions): MaskSpanDetail[] {
  // 引擎层防御：XLSX 等来源可能传入 number/boolean/Date，统一转字符串，避免 .slice 在非字符串上崩溃
  const t = text == null ? '' : String(text);
  const { enabledRules, compiledCustom } = resolveRules(opts);

  const raw: RawMatch[] = [];

  // 内置规则匹配
  for (const rule of enabledRules) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(t)) !== null) {
      if (m[0].length === 0) { rule.regex.lastIndex++; continue; }
      raw.push({ start: m.index, end: m.index + m[0].length, type: rule.type, priority: rule.priority, value: m[0] });
    }
  }
  // 自定义规则匹配
  for (const cr of compiledCustom) {
    cr.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = cr.regex.exec(t)) !== null) {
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

  return accepted.map((span) => {
    const label = span.type === 'custom'
      ? compiledCustom.find((c) => c.id === span.ruleId)!.name
      : RULES.find((r) => r.type === span.type)!.label;
    return {
      start: span.start,
      end: span.end,
      type: span.type,
      ruleId: span.ruleId,
      label,
      value: span.value,
      length: span.value.length,
    };
  });
}

export function maskText(text: string, opts: MaskOptions): MaskResult {
  // 引擎层防御：统一转字符串（数值型单元格等），保证后续 .slice 安全
  const t = text == null ? '' : String(text);
  const spans = collectSpans(t, opts);
  const compiledCustom = resolveRules(opts).compiledCustom;

  // 从后往前替换，避免索引偏移
  let result = t;
  let count = 0;
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i];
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
  return { text: result, count, spans };
}
