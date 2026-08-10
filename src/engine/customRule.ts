// src/engine/customRule.ts
import type { CustomRule, RuleDef } from './types';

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

/**
 * 迁移用：旧自定义规则（CustomRule） → 新可序列化规则定义（RuleDef）。
 * - mask 模式：等价于 maskMiddle（保留前 keepStart / 后 keepEnd，中间 ★），与旧 applyCustomRule 完全一致；
 * - replace 模式：strategy='replace'，固定串 replaceWith（无 fakeKind）。
 * 旧 id 加 `custom.` 命名空间，避免与内置/导入库冲突。
 */
export function oldCustomRuleToRuleDef(c: CustomRule): RuleDef {
  const id = c.id.startsWith('custom.') ? c.id : `custom.${c.id}`;
  const base: Omit<RuleDef, 'strategy'> = {
    id,
    name: c.name || '未命名规则',
    domain: 'custom',
    category: '自定义',
    regex: c.pattern,
    flags: c.flags.includes('g') ? c.flags : `${c.flags}g`,
    priority: 200, // 自定义规则高于内置，便于覆盖
    enabled: c.enabled,
    builtin: false,
  };
  if (c.mode === 'replace') {
    return { ...base, strategy: 'replace', replaceWith: c.replacement ?? '[已脱敏]' };
  }
  return {
    ...base,
    strategy: 'maskMiddle',
    keepFront: c.keepStart ?? 0,
    keepEnd: c.keepEnd ?? 0,
  };
}
