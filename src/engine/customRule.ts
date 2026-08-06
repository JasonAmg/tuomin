// src/engine/customRule.ts
import type { CustomRule } from './types';

export interface CompiledCustomRule {
  id: string;
  name: string;
  regex: RegExp;
  mode: 'mask' | 'replace';
  keepStart: number;
  keepEnd: number;
  replacement: string;
}

export function compileCustomRule(rule: CustomRule): CompiledCustomRule {
  let regex: RegExp;
  try {
    regex = new RegExp(rule.pattern, rule.flags.includes('g') ? rule.flags : rule.flags + 'g');
  } catch (e) {
    throw new Error(`正则表达式无效: ${(e as Error).message}`);
  }
  return {
    id: rule.id,
    name: rule.name,
    regex,
    mode: rule.mode,
    keepStart: rule.keepStart ?? 0,
    keepEnd: rule.keepEnd ?? 0,
    replacement: rule.replacement ?? '',
  };
}

export function applyCustomRule(text: string, rule: CompiledCustomRule): string {
  return text.replace(rule.regex, (m) => {
    if (rule.mode === 'replace') return rule.replacement || '[已脱敏]';
    const s = Math.min(rule.keepStart, m.length);
    const e = Math.min(rule.keepEnd, m.length - s);
    return m.slice(0, s) + '*'.repeat(m.length - s - e) + m.slice(m.length - e);
  });
}
