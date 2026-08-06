// src/safety.test.ts
import { describe, it, expect } from 'vitest';
import { checkRedLight, checkInput, RED_KEYWORDS } from './safety';

describe('checkRedLight', () => {
  it('命中多个红灯关键词，按 RED_KEYWORDS 顺序返回', () => {
    expect(checkRedLight('这里有配方和客户名单，注意财务明细')).toEqual(['配方', '客户名单', '财务明细']);
  });

  it('同一关键词多次出现只返回一次', () => {
    expect(checkRedLight('配方…配方…还是配方')).toEqual(['配方']);
  });

  it('无命中返回空数组', () => {
    expect(checkRedLight('普通文本没有敏感信息')).toEqual([]);
  });

  it('空字符串返回空数组', () => {
    expect(checkRedLight('')).toEqual([]);
  });
});

describe('checkInput', () => {
  it('返回字符数与红灯命中统计', () => {
    const r = checkInput('abc配方');
    expect(r.charCount).toBe(5);
    expect(r.redHits).toEqual(['配方']);
    expect(r.redCount).toBe(1);
  });

  it('RED_KEYWORDS 与设计文档一致', () => {
    expect(RED_KEYWORDS).toContain('配方');
    expect(RED_KEYWORDS).toContain('客户名单');
    expect(RED_KEYWORDS).toContain('财务明细');
    expect(RED_KEYWORDS).toContain('员工个人信息');
    expect(RED_KEYWORDS).toContain('未公开战略');
    expect(RED_KEYWORDS).toContain('合同单据');
  });
});
