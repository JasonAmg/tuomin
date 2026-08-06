// src/engine/__tests__/masker.test.ts
import { describe, it, expect } from 'vitest';
import { maskText } from '../masker';

describe('masker', () => {
  it('文本掩码手机号', () => {
    const r = maskText('联系我 13812345678 谢谢', { types: ['phone'], mode: 'mask', custom: [] });
    expect(r.text).toBe('联系我 138****5678 谢谢');
    expect(r.count).toBe(1);
  });
  it('文本替换身份证', () => {
    const r = maskText('身份证11010119900307601X', { types: ['idcard'], mode: 'replace', custom: [] });
    expect(r.text).not.toContain('11010119900307601X');
    expect(r.count).toBe(1);
  });
  it('优先级：身份证不被银行卡吞', () => {
    const r = maskText('11010119900307601X', { types: ['idcard', 'bankcard'], mode: 'mask', custom: [] });
    expect(r.text).toContain('110101');
  });
  it('重叠不重复处理', () => {
    const r = maskText('13812345678', { types: ['phone', 'im'], mode: 'mask', custom: [] });
    expect(r.count).toBe(1);
  });
  it('无匹配返回原文本', () => {
    const r = maskText('普通文本没有敏感信息', { types: ['phone'], mode: 'mask', custom: [] });
    expect(r.text).toBe('普通文本没有敏感信息');
    expect(r.count).toBe(0);
  });
});
