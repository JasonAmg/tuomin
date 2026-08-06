// src/__tests__/buildOutputName.test.ts
// buildOutputName 纯函数单测：保留原扩展名 + 无扩展名回退 + newExt 覆盖。
import { describe, it, expect } from 'vitest';
import { buildOutputName } from '../tableUtils';

describe('buildOutputName', () => {
  it('a.py → a.masked.py（保留原扩展名）', () => {
    expect(buildOutputName('a.py')).toBe('a.masked.py');
  });

  it('a.xlsx → a.masked.xlsx', () => {
    expect(buildOutputName('a.xlsx')).toBe('a.masked.xlsx');
  });

  it('a.csv → a.masked.csv', () => {
    expect(buildOutputName('a.csv')).toBe('a.masked.csv');
  });

  it('无扩展名 → a.masked.txt（回退 txt）', () => {
    expect(buildOutputName('a')).toBe('a.masked.txt');
  });

  it('带目录路径保留目录（a/b.py → a/b.masked.py）', () => {
    expect(buildOutputName('a/b.py')).toBe('a/b.masked.py');
  });

  it('含点的目录名不误判（a.b/x.csv → a.b/x.masked.csv）', () => {
    expect(buildOutputName('a.b/x.csv')).toBe('a.b/x.masked.csv');
  });

  it('隐藏文件视为无扩展名（.env → .env.masked.txt）', () => {
    expect(buildOutputName('.env')).toBe('.env.masked.txt');
  });

  it('newExt 覆盖原扩展名（a.xlsx + csv → a.masked.csv）', () => {
    expect(buildOutputName('a.xlsx', 'csv')).toBe('a.masked.csv');
  });

  it('newExt 覆盖且无原扩展名（a + csv → a.masked.csv）', () => {
    expect(buildOutputName('a', 'csv')).toBe('a.masked.csv');
  });
});
