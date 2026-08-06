// src/tableUtils.ts
// 表格列识别与掩码的纯函数工具（可被 Vitest 单测，不碰 React/DOM）。
import type { BuiltinType, ColMode } from './engine/types';
import type { MaskOptions } from './engine/masker';
import { collectSpans, maskText } from './engine/masker';
import { COLUMN_RULES } from './engine/columnRules';

/** 表格文件模型：rows 为全量行（含表头行 rows[0]），废弃"只留 preview"的做法 */
export interface TableFile {
  path: string;
  sheetName: string;
  headers: string[];
  rows: string[][];
}

/** 内容采样仅用低噪音类型：避免 amount/name/address 在纯数字/中文列上误报 */
export const SAMPLE_TYPES: BuiltinType[] = ['phone', 'idcard', 'bankcard', 'email', 'ip', 'plate', 'im'];
/** 每列最多采样前 10 个非空单元格 */
export const SAMPLE_LIMIT = 10;
/** 命中率 > 50% 即标记 mask */
export const SAMPLE_RATIO = 0.5;

/** 判断表头是否命中某组关键词：ASCII 短词（≤4 位）按整词匹配，其余按子串包含 */
function headerMatches(header: string, keywords: string[]): boolean {
  const h = header.toLowerCase();
  const tokens = h.split(/[^a-z0-9]+/).filter(Boolean);
  return keywords.some((kw) => {
    const k = kw.toLowerCase();
    if (/^[a-z0-9]{1,4}$/.test(k)) {
      return tokens.includes(k);
    }
    return h.includes(k);
  });
}

/**
 * 列识别（P1-4，规则来源见 src/engine/columnRules.ts）：
 * 1) 表头关键词匹配（命中规则库，按 strategy 标 'mask' 或 'full'）
 * 2) 内容采样：对未命中表头的列取前 SAMPLE_LIMIT 个非空单元格，用 SAMPLE_TYPES 跑 collectSpans，
 *    命中率 > SAMPLE_RATIO 则标记 'mask'（排除 amount/name/address 防误伤）
 * 返回 modes（默认全部 keep）与 hints（用于 UI 展示"为什么标这一列"）。
 */
export function guessColModes(headers: string[], sampleRows: string[][]): {
  modes: Record<number, ColMode>;
  hints: Record<number, string>;
} {
  const modes: Record<number, ColMode> = {};
  const hints: Record<number, string> = {};

  // 列默认 keep
  for (let i = 0; i < headers.length; i++) {
    modes[i] = 'keep';
  }

  // 1) 表头关键词匹配：命中规则库 → 按 strategy 标 'mask' / 'full'
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i] ?? '';
    const hit = COLUMN_RULES.find((r) => headerMatches(header, r.keywords));
    if (hit) {
      const mode: ColMode = hit.strategy === 'full' ? 'full' : 'mask';
      modes[i] = mode;
      hints[i] = `表头「${header}」命中${hit.label}（${hit.strategy === 'full' ? '整列打码' : '类型脱敏'}）`;
    }
  }

  // 2) 内容采样（仅未命中表头的列；mask / full 均已标记，跳过）
  for (let i = 0; i < headers.length; i++) {
    if (modes[i] !== 'keep') continue;
    const cells: string[] = [];
    for (const row of sampleRows) {
      const raw = row[i];
      if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
        cells.push(String(raw));
        if (cells.length >= SAMPLE_LIMIT) break;
      }
    }
    if (cells.length === 0) continue;
    let hits = 0;
    for (const cell of cells) {
      const spans = collectSpans(cell, { types: SAMPLE_TYPES, mode: 'mask', custom: [] });
      if (spans.length > 0) hits++;
    }
    if (hits / cells.length > SAMPLE_RATIO) {
      modes[i] = 'mask';
      hints[i] = `内容采样命中 ${hits}/${cells.length}`;
    }
  }

  return { modes, hints };
}

/**
 * 整列打码：保持长度，逐码位替换为 '*'（自由文本列如厂名/区域名无法被结构化类型匹配时使用）。
 * 空串原样返回。
 */
export function fullMask(s: string): string {
  if (s === '') return '';
  return [...s].map(() => '*').join('');
}

/**
 * 全量行掩码（P0-2 核心）：
 * - rows[0] 视为表头行，原样保留（不掩码表头）；
 * - 从第 2 行起逐单元格按列配置处理：
 *     keep  → 原样；mask → 全局选中类型掩码；replace → 全局选中类型替换；full → 整列打码（见 fullMask）；
 * - 选中类型与自定义规则全集同时作用于每个单元格（types/custom 来自 opts）。
 * 返回新 rows（与输入行数一致）与总替换处数。
 */
export function maskTable(
  rows: string[][],
  colModes: Record<number, ColMode>,
  opts: MaskOptions,
): { rows: string[][]; count: number } {
  const out: string[][] = [];
  let count = 0;
  for (let ri = 0; ri < rows.length; ri++) {
    const row = rows[ri] ?? [];
    if (ri === 0) {
      // 表头行原样保留
      out.push(row);
      continue;
    }
    const newRow: string[] = [];
    for (let ci = 0; ci < row.length; ci++) {
      const cell = row[ci] ?? '';
      const cm = colModes[ci];
      if (!cm || cm === 'keep') {
        newRow.push(cell);
        continue;
      }
      if (cm === 'full') {
        // 整列打码：保持长度替换为 *，按单元格计 1 处
        newRow.push(fullMask(cell));
        if (cell !== '') count += 1;
        continue;
      }
      const res = maskText(cell, { ...opts, mode: cm === 'replace' ? 'replace' : 'mask' });
      newRow.push(res.text);
      count += res.count;
    }
    out.push(newRow);
  }
  return { rows: out, count };
}

/**
 * 保留原扩展名（P1-5）：
 * - 'a/b.py' → 'a/b.masked.py'；'a.xlsx' → 'a.masked.xlsx'；'a.csv' → 'a.masked.csv'；
 * - 无扩展名 → 'a.masked.txt'（隐藏文件如 '.env' 视为无扩展名）；
 * - 传入 newExt 时用 newExt 替换原扩展名（表格导出 csv/xlsx 切换用，如 'a.xlsx' + 'csv' → 'a.masked.csv'）。
 */
export function buildOutputName(path: string, newExt?: string): string {
  const dot = path.lastIndexOf('.');
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const hasExt = dot > slash && dot > 0 && dot < path.length - 1;
  const base = hasExt ? path.slice(0, dot) : path;
  const ext = newExt ?? (hasExt ? path.slice(dot + 1) : 'txt');
  return `${base}.masked.${ext}`;
}
