// src/engine/__tests__/masker.test.ts
import { describe, it, expect } from 'vitest';
import { maskText, collectSpans } from '../masker';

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
  it('collectSpans 返回正确 spans（手机号场景）', () => {
    const spans = collectSpans('联系我 13812345678 谢谢', { types: ['phone'], mode: 'mask', custom: [] });
    expect(spans).toHaveLength(1);
    expect(spans[0]).toEqual({
      start: 4,
      end: 15,
      type: 'phone',
      label: '手机号',
      value: '13812345678',
      length: 11,
    });
  });
  it('maskText 返回的 spans 与替换结果一致', () => {
    const r = maskText('手机 13812345678 和邮箱 test@example.com', { types: ['phone', 'email'], mode: 'mask', custom: [] });
    expect(r.count).toBe(2);
    expect(r.spans).toHaveLength(2);
    // spans 按 start 升序
    expect(r.spans[0].start).toBeLessThan(r.spans[1].start);
    // 替换结果中不再包含任何 span 的原值
    for (const span of r.spans) {
      expect(r.text).not.toContain(span.value);
    }
  });
});
