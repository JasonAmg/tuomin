// src/history.ts
// 操作历史（元数据，不含任何敏感内容）：基于 src/storage.ts 持久化，上限 100 条。
import type { HistoryEntry } from './engine/types';
import { loadJSON, saveJSON, STORAGE_KEYS } from './storage';

export const HISTORY_LIMIT = 100;

/** 新增一条历史记录（ts 自动补为当前 ISO 时间，最新在前，超出上限截断） */
export function addHistoryEntry(entry: Omit<HistoryEntry, 'ts'>): void {
  const history = loadJSON<HistoryEntry[]>(STORAGE_KEYS.history, []);
  const next: HistoryEntry[] = [{ ts: new Date().toISOString(), ...entry }, ...history].slice(0, HISTORY_LIMIT);
  saveJSON(STORAGE_KEYS.history, next);
}

/** 读取全部历史记录（最新在前） */
export function getHistory(): HistoryEntry[] {
  return loadJSON<HistoryEntry[]>(STORAGE_KEYS.history, []);
}

/** 清空历史记录 */
export function clearHistory(): void {
  saveJSON(STORAGE_KEYS.history, []);
}
