// src/migration.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { migrateV1 } from './migration';
import { loadJSON, STORAGE_KEYS } from './storage';
import type { CustomRule } from './engine/types';

/** 内存版 Storage mock，模拟浏览器 localStorage 行为 */
function createMockStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  } as Storage;
}

describe('migrateV1', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMockStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('首次运行：默认 activeLibraries=[general]，无用户库，写入 migratedV1', () => {
    const r = migrateV1();
    expect(r.activeLibraries).toEqual(['general']);
    expect(r.userLibraries).toEqual([]);
    expect(r.migrated).toBe(false);
    expect(loadJSON(STORAGE_KEYS.migratedV1, false)).toBe(true);
  });

  it('存在旧 customRules：迁移为 custom 用户库并追加到 activeLibraries', () => {
    const old: CustomRule[] = [
      { id: 'r1', name: '订单号', pattern: '订单号\\S+', flags: 'g', mode: 'mask', keepStart: 3, keepEnd: 4, replacement: '', enabled: true, kind: 'keyword', simpleValue: '订单号' },
    ];
    localStorage.setItem(STORAGE_KEYS.customRules, JSON.stringify(old));
    const r = migrateV1();
    expect(r.migrated).toBe(true);
    expect(r.activeLibraries).toEqual(['general', 'custom']);
    expect(r.userLibraries).toHaveLength(1);
    const lib = r.userLibraries[0];
    expect(lib.id).toBe('custom');
    expect(lib.rules).toHaveLength(1);
    expect(lib.rules[0].id).toBe('custom.r1');
    expect(lib.rules[0].strategy).toBe('maskMiddle');
    expect(lib.rules[0].keepFront).toBe(3);
    expect(lib.rules[0].keepEnd).toBe(4);
    // 旧数据已清空，migratedV1 已置位
    expect(loadJSON(STORAGE_KEYS.customRules, [])).toEqual([]);
    expect(loadJSON(STORAGE_KEYS.migratedV1, false)).toBe(true);
  });

  it('replace 模式旧规则 → strategy=replace 且携带 replaceWith', () => {
    const old: CustomRule[] = [
      { id: 'r2', name: '令牌', pattern: 'token=\\S+', flags: 'g', mode: 'replace', keepStart: 0, keepEnd: 0, replacement: '[已脱敏]', enabled: true },
    ];
    localStorage.setItem(STORAGE_KEYS.customRules, JSON.stringify(old));
    const r = migrateV1();
    const rule = r.userLibraries[0].rules[0];
    expect(rule.strategy).toBe('replace');
    expect(rule.replaceWith).toBe('[已脱敏]');
  });

  it('已迁移过则幂等：不重复处理旧数据', () => {
    localStorage.setItem(STORAGE_KEYS.migratedV1, 'true');
    const old: CustomRule[] = [
      { id: 'r3', name: 'x', pattern: 'x', flags: 'g', mode: 'mask', keepStart: 0, keepEnd: 0, replacement: '', enabled: true },
    ];
    localStorage.setItem(STORAGE_KEYS.customRules, JSON.stringify(old));
    const r = migrateV1();
    expect(r.migrated).toBe(false);
    expect(r.userLibraries).toEqual([]);
  });
});
