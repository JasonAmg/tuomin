// src/engine/__tests__/mask.test.ts
import { describe, it, expect } from 'vitest';
import { maskPhone, maskIdCard, maskBankCard, maskEmail, maskName, maskIp, maskPlate, maskIm, maskAmount } from '../mask';

describe('mask strategies', () => {
  it('手机号保留前3后4', () => {
    expect(maskPhone('13812345678')).toBe('138****5678');
  });
  it('身份证保留前6后4', () => {
    expect(maskIdCard('11010119900307601X')).toBe('110101********601X');
  });
  it('银行卡保留后4', () => {
    expect(maskBankCard('6222021234567890123')).toBe('***************0123');
  });
  it('邮箱保留首字符与域名', () => {
    expect(maskEmail('alice@example.com')).toBe('a****@example.com');
  });
  it('姓名保留姓', () => {
    expect(maskName('张三')).toBe('张*');
    expect(maskName('欧阳娜娜')).toBe('欧阳**');
  });
  it('IP保留前两段', () => {
    expect(maskIp('192.168.1.100')).toBe('192.168.*.*');
  });
  it('车牌保留省份简称', () => {
    expect(maskPlate('京A12345')).toBe('京******');
  });
  it('IM保留前2后2', () => {
    expect(maskIm('12345678')).toBe('12***78');
  });
  it('金额保留整数首位', () => {
    expect(maskAmount('12345.67')).toBe('1****.67');
  });
  it('金额保留整数首位（多位小数）', () => {
    expect(maskAmount('0.5447')).toBe('0.5***'); // 整数部分为 0，保留整数 + 小数点后 1 位
    expect(maskAmount('5.5447')).toBe('5.5***');
  });
});
