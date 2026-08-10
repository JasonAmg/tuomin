// src/engine/__tests__/maskStrategy.test.ts
import { describe, it, expect } from 'vitest';
import { applyStrategy, applyReplace } from '../maskStrategy';
import type { ResolvedRule, MaskStrategy } from '../types';

function rule(strategy: MaskStrategy, extra: Partial<ResolvedRule> = {}): ResolvedRule {
  return {
    id: 't',
    regex: /x/,
    strategy,
    params: {},
    captureGroup: 0,
    priority: 0,
    ...extra,
  };
}

describe('applyStrategy 10 策略', () => {
  it('maskAll 等长 ★', () => {
    expect(applyStrategy(rule('maskAll'), 'abcdef')).toBe('******');
  });
  it('keepFront 保留前 N', () => {
    expect(applyStrategy(rule('keepFront', { params: { keepFront: 2 } }), 'abcdef')).toBe('ab****');
  });
  it('keepEnd 保留后 N', () => {
    expect(applyStrategy(rule('keepEnd', { params: { keepEnd: 2 } }), 'abcdef')).toBe('****ef');
  });
  it('maskMiddle 保留前后', () => {
    expect(applyStrategy(rule('maskMiddle', { params: { keepFront: 3, keepEnd: 4 } }), '13812345678')).toBe('138****5678');
  });
  it('redact 置空', () => {
    expect(applyStrategy(rule('redact'), 'secret')).toBe('');
  });
  it('keepDomain 保留域名（委托 maskKeepDomain）', () => {
    expect(applyStrategy(rule('keepDomain', { params: { keepLocalFront: 1 } }), 'alice@example.com')).toBe('a****@example.com');
  });
  it('keepSegmentsFront 保留前 N 段（委托 maskByDelimiter）', () => {
    expect(applyStrategy(rule('keepSegmentsFront', { params: { delimiter: '.', keepSegmentsFront: 2 } }), '192.168.1.1')).toBe('192.168.*.*');
  });
  it('maskAmount 委托 maskAmount（保留整数首位+小数）', () => {
    expect(applyStrategy(rule('maskAmount'), '12345.67')).toBe('1****.67');
  });
  it('maskName 委托 maskName（复姓识别）', () => {
    expect(applyStrategy(rule('maskName'), '欧阳娜娜')).toBe('欧阳**');
    expect(applyStrategy(rule('maskName'), '张三')).toBe('张*');
  });
});

describe('applyReplace', () => {
  it('有 fakeKind 走随机假数据生成器', () => {
    const out = applyReplace(rule('replace', { fakeKind: 'phone' }), '13812345678');
    expect(out).toMatch(/^1[35789]\d{9}$/); // 形似手机号
  });
  it('无 fakeKind 用 replaceWith 固定串', () => {
    expect(applyReplace(rule('replace', { params: { replaceWith: '[已脱敏]' } }), 'anything')).toBe('[已脱敏]');
  });
  it('无 fakeKind 也无 replaceWith 用默认占位', () => {
    expect(applyReplace(rule('replace'), 'anything')).toBe('[已脱敏]');
  });
});
