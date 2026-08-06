// src/engine/__tests__/customRule.test.ts
import { describe, it, expect } from 'vitest';
import { applyCustomRule, compileCustomRule } from '../customRule';

describe('custom rule', () => {
  it('掩码保留前后', () => {
    const r = compileCustomRule({ id: '1', name: '订单号', pattern: '\\d{6}', flags: 'g', mode: 'mask', keepStart: 2, keepEnd: 1, enabled: true });
    expect(applyCustomRule('单号123456结束', r)).toBe('单号12***6结束');
  });
  it('替换固定串', () => {
    const r = compileCustomRule({ id: '2', name: '内部词', pattern: '机密', flags: 'g', mode: 'replace', replacement: '***', enabled: true });
    expect(applyCustomRule('这是机密文件', r)).toBe('这是***文件');
  });
  it('非法正则抛错', () => {
    expect(() => compileCustomRule({ id: '3', name: 'bad', pattern: '(', flags: 'g', mode: 'mask', enabled: true })).toThrow();
  });
});
