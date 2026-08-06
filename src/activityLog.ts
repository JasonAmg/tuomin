// src/activityLog.ts
// 脱敏日志（元数据：时间/文件名/行数/处数/耗时，不含敏感内容）：
// 基于 src/storage.ts 持久化，上限 500 条；exportLogs 通过保存对话框导出到本地文件。
import type { LogEntry } from './engine/types';
import { loadJSON, saveJSON, STORAGE_KEYS } from './storage';

export const LOG_LIMIT = 500;

/** 新增一条日志（ts 自动补为当前 ISO 时间，最新在前，超出上限截断） */
export function addLogEntry(entry: Omit<LogEntry, 'ts'>): void {
  const logs = loadJSON<LogEntry[]>(STORAGE_KEYS.log, []);
  const next: LogEntry[] = [{ ts: new Date().toISOString(), ...entry }, ...logs].slice(0, LOG_LIMIT);
  saveJSON(STORAGE_KEYS.log, next);
}

/** 读取全部日志（最新在前） */
export function getLogs(): LogEntry[] {
  return loadJSON<LogEntry[]>(STORAGE_KEYS.log, []);
}

/** 日志导出结果：ok=true 成功；ok=false 区分空日志与用户取消 */
export type ExportLogsResult =
  | { ok: true; path: string }
  | { ok: false; reason: 'empty' | 'cancelled' };

/**
 * 把日志导出为本地文本文件（save 对话框 + write_file_append 追加写入）。
 * - 无日志可导出 → { ok:false, reason:'empty' }
 * - 用户取消保存 → { ok:false, reason:'cancelled' }
 * - 成功 → { ok:true, path }
 */
export async function exportLogs(): Promise<ExportLogsResult> {
  const logs = getLogs();
  if (logs.length === 0) return { ok: false, reason: 'empty' };

  const lines = logs.map((l) => {
    const rows = l.rows === undefined ? '-' : String(l.rows);
    return `[${l.ts}] ${l.fileName} rows=${rows} count=${l.count} duration=${l.durationMs}ms`;
  });
  const content = lines.join('\n') + '\n';

  // @ts-ignore
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = (await save({
    defaultPath: `脱敏日志_${Date.now()}.txt`,
    filters: [{ name: '文本', extensions: ['txt'] }],
  })) as string | null;
  if (!path) return { ok: false, reason: 'cancelled' };

  // @ts-ignore
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('write_file_append', { path, data: Array.from(new TextEncoder().encode(content)) });
  return { ok: true, path };
}
