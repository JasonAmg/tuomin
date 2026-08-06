// src/storage.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadJSON, saveJSON, removeKey, STORAGE_KEYS } from './storage';

/** 内存版 Storage mock，模拟浏览器 localStorage 行为 */
function createMockStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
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

describe('storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMockStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saveJSON/loadJSON 往返', () => {
    const value = { selectedTypes: ['phone', 'idcard'], mode: 'mask' as const };
    saveJSON(STORAGE_KEYS.selectedTypes, value);
    expect(loadJSON(STORAGE_KEYS.selectedTypes, { selectedTypes: [], mode: 'mask' as const })).toEqual(value);
  });

  it('缺失 key 返回 fallback', () => {
    const fallback = { selectedTypes: [] as string[], mode: 'mask' as const };
    expect(loadJSON(STORAGE_KEYS.history, fallback)).toBe(fallback);
  });

  it('损坏 JSON 返回 fallback', () => {
    localStorage.setItem(STORAGE_KEYS.customRules, '{not valid json');
    const fallback: unknown[] = [];
    expect(loadJSON(STORAGE_KEYS.customRules, fallback)).toBe(fallback);
  });

  it('removeKey 删除后读回 fallback', () => {
    saveJSON(STORAGE_KEYS.mode, 'replace');
    removeKey(STORAGE_KEYS.mode);
    expect(loadJSON(STORAGE_KEYS.mode, 'mask')).toBe('mask');
  });
});
