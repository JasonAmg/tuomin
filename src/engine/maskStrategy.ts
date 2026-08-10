// src/engine/maskStrategy.ts
// 策略解释器：把 RuleDef 的 MaskStrategy 翻译成具体的掩码/替换字符串。
// 所有底层实现委托给 mask.ts / replace.ts，保证与现有"智能保留"观感逐条等价。

import type { FakeKind, MaskStrategy, ResolvedRule } from './types';
import * as mask from './mask';
import * as repl from './replace';
import { tokenize } from './tokenize';

/** 通用打星：保留前 keepFront 位 */
function keepFrontMask(s: string, n: number): string {
  const k = Math.min(Math.max(0, n), s.length);
  return s.slice(0, k) + '*'.repeat(s.length - k);
}

/** 通用打星：保留后 keepEnd 位 */
function keepEndMask(s: string, n: number): string {
  const k = Math.min(Math.max(0, n), s.length);
  return '*'.repeat(s.length - k) + s.slice(s.length - k);
}

/** 通用打星：保留前 keepFront + 后 keepEnd，中间 ★ */
function maskMiddleMask(s: string, front: number, end: number): string {
  const f = Math.min(Math.max(0, front), s.length);
  const e = Math.min(Math.max(0, end), s.length - f);
  return s.slice(0, f) + '*'.repeat(s.length - f - e) + s.slice(s.length - e);
}

/** fakeKind -> 随机假数据生成器映射 */
const REPLACE_MAP: Record<FakeKind, (s: string) => string> = {
  phone: repl.replacePhone,
  idcard: repl.replaceIdCard,
  bankcard: repl.replaceBankCard,
  email: repl.replaceEmail,
  name: repl.replaceName,
  ip: repl.replaceIp,
  plate: repl.replacePlate,
  im: repl.replaceIm,
  amount: repl.replaceAmount,
};

/** 按策略对一段命中文本做掩码（replace 之外的 9 种策略） */
export function applyStrategy(rule: ResolvedRule, match: string): string {
  const p = rule.params;
  switch (rule.strategy as MaskStrategy) {
    case 'maskAll':
      return '*'.repeat(match.length);
    case 'keepFront':
      return keepFrontMask(match, p.keepFront ?? 0);
    case 'keepEnd':
      return keepEndMask(match, p.keepEnd ?? 0);
    case 'maskMiddle':
      return maskMiddleMask(match, p.keepFront ?? 0, p.keepEnd ?? 0);
    case 'redact':
      return '';
    case 'keepDomain':
      return mask.maskKeepDomain(match, p.keepLocalFront ?? 1);
    case 'keepSegmentsFront':
      return mask.maskByDelimiter(match, p.delimiter ?? '.', p.keepSegmentsFront ?? 0);
    case 'maskAmount':
      return mask.maskAmount(match);
    case 'maskName':
      return mask.maskName(match);
    case 'replace':
      return applyReplace(rule, match);
    default:
      return match;
  }
}

/** replace 策略：fakeKind > tokenKey（可逆）> replaceWith（固定串） */
export function applyReplace(rule: ResolvedRule, match: string): string {
  if (rule.fakeKind && REPLACE_MAP[rule.fakeKind]) {
    return REPLACE_MAP[rule.fakeKind](match);
  }
  if (rule.tokenKey) {
    return tokenize(match, rule.tokenKey);
  }
  return rule.params.replaceWith ?? '[已脱敏]';
}
