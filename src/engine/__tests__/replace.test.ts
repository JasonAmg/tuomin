// src/engine/__tests__/replace.test.ts
import { describe, it, expect } from 'vitest';
import { replacePhone, replaceIdCard, replaceBankCard, replaceEmail, replaceName, replaceIp, replacePlate, replaceIm, replaceAmount, validIdChecksum } from '../replace';

describe('replace strategies', () => {
  it('手机号合法且不同', () => {
    const r = replacePhone('13812345678');
    expect(r).toMatch(/^1[3-9]\d{9}$/);
    expect(r).not.toBe('13812345678');
  });
  it('身份证合法且含校验位', () => {
    const r = replaceIdCard('11010119900307601X');
    expect(r).toMatch(/^\d{17}[\dX]$/);
    expect(validIdChecksum(r)).toBe(true);
  });
  it('银行卡长度一致', () => {
    const r = replaceBankCard('6222021234567890123');
    expect(r).toMatch(/^\d{19}$/);
  });
  it('邮箱含@与域名', () => {
    const r = replaceEmail('alice@example.com');
    expect(r).toMatch(/^.+@.+\..+$/);
    expect(r).not.toContain('alice');
  });
  it('姓名2-4字', () => {
    const r = replaceName('张三');
    expect(r.length).toBeGreaterThanOrEqual(2);
    expect(r.length).toBeLessThanOrEqual(4);
  });
  it('IP合法', () => {
    expect(replaceIp('192.168.1.100')).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/);
  });
  it('车牌合法', () => {
    expect(replacePlate('京A12345')).toMatch(/^[A-Z][A-Z0-9]{5}$/);
  });
  it('金额合理', () => {
    const r = replaceAmount('12345.67');
    expect(Number(r)).toBeGreaterThan(0);
  });
});
