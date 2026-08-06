// src/diff.test.ts
import { describe, it, expect } from 'vitest';
import { diffLines } from './diff';

describe('diffLines', () => {
  it('完全相同返回全部 same', () => {
    expect(diffLines(['a', 'b'], ['a', 'b'])).toEqual([
      { type: 'same', text: 'a' },
      { type: 'same', text: 'b' },
    ]);
  });

  it('插入行', () => {
    expect(diffLines(['a', 'c'], ['a', 'b', 'c'])).toEqual([
      { type: 'same', text: 'a' },
      { type: 'add', text: 'b' },
      { type: 'same', text: 'c' },
    ]);
  });

  it('删除行', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'c'])).toEqual([
      { type: 'same', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'same', text: 'c' },
    ]);
  });

  it('混合：替换与增删', () => {
    expect(diffLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'e'])).toEqual([
      { type: 'same', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'add', text: 'x' },
      { type: 'same', text: 'c' },
      { type: 'remove', text: 'd' },
      { type: 'add', text: 'e' },
    ]);
  });

  it('空数组边界', () => {
    expect(diffLines([], ['a'])).toEqual([{ type: 'add', text: 'a' }]);
    expect(diffLines(['a'], [])).toEqual([{ type: 'remove', text: 'a' }]);
    expect(diffLines([], [])).toEqual([]);
  });
});
