// src/tableUtils.ts
// 表格列识别与掩码的纯函数工具（可被 Vitest 单测，不碰 React/DOM）。
import type { BuiltinType, ColMode } from './engine/types';
import type { MaskOptions } from './engine/masker';
import { collectSpans, maskText } from './engine/masker';
import { COLUMN_RULES } from './engine/columnRules';
import { tokenize, DEFAULT_TOKEN_KEY } from './engine/tokenize';
import { toSimplified } from './engine/chineseNormalize';

/** 姓名类上下文指示词（与 name 正则保持同步） */
const NAME_INDICATORS = ['姓名', '客户', '联系人', '收件人', '员工', '职工', '负责人', '经理', '主管', '主任', '会长', '主席', '老师', '师傅', '工号', '同志', '先生', '女士'];

/** 表格文件模型：rows 为全量行（含表头行），headerRowIndex 指向真实表头行 */
export interface TableFile {
  path: string;
  sheetName: string;
  headerRowIndex: number;
  rows: string[][];
}

/** 根据 TableFile 的 headerRowIndex 取出表头（空单元格兜底为「列N」） */
export function tableHeaders(tf: TableFile): string[] {
  const row = tf.rows[tf.headerRowIndex] ?? [];
  return row.map((h, i) => (h === undefined || h === null || String(h).trim() === '' ? `列${i + 1}` : String(h)));
}

/** 判断单元格是否「像数据」而非表头：纯数字、日期、编号格式 */
function isDataLikeCell(s: string): boolean {
  if (s === '') return false;
  // 纯数字（含小数、负数）
  if (/^-?\d+(\.\d+)?$/.test(s)) return true;
  // 日期：2024-01 / 2024/01/15 / 2024.01
  if (/^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?$/.test(s)) return true;
  // 编号：字母前缀 + 数字（A001、F1、W01、WH01、P001）
  if (/^[A-Za-z]{1,4}\d{2,}$/.test(s)) return true;
  return false;
}

/** 自动识别真实表头行（应对第一行是大标题、第二行才是列名的报表）。候选范围为前 candidateLimit 行。 */
export function detectHeaderRow(rows: string[][], candidateLimit = 10): number {
  if (rows.length <= 1) return 0;
  const maxCols = Math.max(1, ...rows.map((r) => r.length));
  const limit = Math.min(candidateLimit, rows.length);
  const scores: { idx: number; score: number }[] = [];

  for (let i = 0; i < limit; i++) {
    const row = rows[i] ?? [];
    const cells = row.map((c) => String(c ?? '').trim());
    const nonEmpty = cells.filter((c) => c !== '').length;

    // 列覆盖度：表头行应覆盖大部分列（大标题行通常只占用 1 列 → coverage 极低 → 淘汰）
    const coverage = nonEmpty / maxCols;
    if (nonEmpty < 2 || coverage < 0.3) {
      scores.push({ idx: i, score: -Infinity });
      continue;
    }

    // 文本比例：表头多为中文/英文，而非纯数字
    const textCount = cells.filter((c) => c !== '' && !/^-?\d+(\.\d+)?$/.test(c)).length;
    const textRatio = nonEmpty > 0 ? textCount / nonEmpty : 0;

    // 数据特征比例：表头行通常不含日期/编号/纯数字
    const dataLikeCount = cells.filter((c) => c !== '' && isDataLikeCell(c)).length;
    const dataRatio = nonEmpty > 0 ? dataLikeCount / nonEmpty : 0;

    // 唯一值比例：表头通常不重复
    const unique = new Set(cells.filter((c) => c !== '')).size;
    const uniqueRatio = nonEmpty > 0 ? unique / nonEmpty : 0;

    // 平均长度惩罚（表头一般较短）
    const avgLen = cells.filter((c) => c !== '').reduce((sum, c) => sum + c.length, 0) / nonEmpty;

    // 与下一行的数据特征差异：表头行 dataRatio 低、下一数据行 dataRatio 高 → 差异大 → 更像表头
    const nextRow = rows[i + 1];
    let dataDrop = 0;
    if (nextRow) {
      const nextCells = nextRow.map((c) => String(c ?? '').trim());
      const nextNonEmpty = nextCells.filter((c) => c !== '').length;
      const nextDataLike = nextCells.filter((c) => c !== '' && isDataLikeCell(c)).length;
      const nextDataRatio = nextNonEmpty > 0 ? nextDataLike / nextNonEmpty : 0;
      dataDrop = nextDataRatio - dataRatio; // 正值 = 下一行数据特征更多 → 当前行更像表头
    }

    // 评分：文本比例高 + 唯一性高 + 覆盖度大 + 下一行数据特征陡增 → 表头；
    //       数据特征比例高 → 扣分（数据行不该当表头）
    const score =
      textRatio * 2 +
      uniqueRatio * 1.5 +
      coverage * 2 -
      dataRatio * 3 +
      dataDrop * 2 -
      Math.min(avgLen, 30) / 30;
    scores.push({ idx: i, score });
  }

  let best = 0;
  let bestScore = scores[0]?.score ?? -Infinity;
  for (let i = 1; i < scores.length; i++) {
    if (scores[i].score > bestScore) {
      best = scores[i].idx;
      bestScore = scores[i].score;
    }
  }
  return best;
}

/** 内容采样仅用低噪音类型：避免 amount/name/address 在纯数字/中文列上误报 */
export const SAMPLE_TYPES: BuiltinType[] = ['phone', 'idcard', 'bankcard', 'email', 'ip', 'plate', 'im'];
/** 每列最多采样前 10 个非空单元格 */
export const SAMPLE_LIMIT = 10;
/** 命中率 > 50% 即标记 mask */
export const SAMPLE_RATIO = 0.5;

/** 判断表头是否命中某组关键词：ASCII 短词（≤4 位）按整词匹配，其余按子串包含。
 *  表头先经繁体转简体，确保繁体列名也能命中简体关键词。
 */
function headerMatches(header: string, keywords: string[]): boolean {
  const h = toSimplified(header).toLowerCase();
  const tokens = h.split(/[^a-z0-9]+/).filter(Boolean);
  return keywords.some((kw) => {
    const k = kw.toLowerCase();
    if (/^[a-z0-9]{1,4}$/.test(k)) {
      return tokens.includes(k);
    }
    return h.includes(k);
  });
}

const COL_MODE_LABELS: Record<ColMode, string> = {
  keep: '保留',
  mask: '掩码',
  replace: '替换',
  full: '整列打码',
};

/**
 * 列识别（P1-4，规则来源见 src/engine/columnRules.ts）：
 * 0) 用户列规则库优先（按完整列名大小写不敏感匹配）
 * 1) 表头关键词匹配（命中规则库，按 strategy 标 'mask' 或 'full'）
 * 2) 内容采样：对未命中表头的列取前 SAMPLE_LIMIT 个非空单元格，用 SAMPLE_TYPES 跑 collectSpans，
 *    命中率 > SAMPLE_RATIO 则标记 'mask'（排除 amount/name/address 防误伤）
 * 返回 modes（默认全部 keep）与 hints（用于 UI 展示"为什么标这一列"）。
 */
export function guessColModes(
  headers: string[],
  sampleRows: string[][],
  userColRules?: Record<string, ColMode>,
): {
  modes: Record<number, ColMode>;
  hints: Record<number, string>;
} {
  const modes: Record<number, ColMode> = {};
  const hints: Record<number, string> = {};

  // 列默认 mask：用户要求"数据行全局默认掩码"。'keep' 改为用户显式 opt-out（不处理）。
  for (let i = 0; i < headers.length; i++) {
    modes[i] = 'mask';
  }

  // 0) 用户列规则库优先：按完整列名大小写不敏感匹配
  if (userColRules) {
    const ruleKeys = Object.keys(userColRules);
    for (let i = 0; i < headers.length; i++) {
      const header = headers[i] ?? '';
      const key = ruleKeys.find((k) => k.toLowerCase() === header.toLowerCase());
      if (key) {
        const mode = userColRules[key];
        modes[i] = mode;
        hints[i] = `用户列规则「${header}」→ ${COL_MODE_LABELS[mode]}`;
      }
    }
  }

  // 1) 表头关键词匹配：命中规则库 → 按 strategy 标 'mask' / 'full'（用户规则未命中时）
  for (let i = 0; i < headers.length; i++) {
    if (hints[i]) continue; // 用户规则已命中，跳过内置规则
    const header = headers[i] ?? '';
    const hit = COLUMN_RULES.find((r) => headerMatches(header, r.keywords));
    if (hit) {
      const mode: ColMode = hit.strategy === 'full' ? 'full' : 'mask';
      modes[i] = mode;
      hints[i] = `表头「${header}」命中${hit.label}（${hit.strategy === 'full' ? '整列打码' : '类型脱敏'}）`;
    }
  }

  // 2) 内容采样（仅未命中表头关键词的列；已有关键词 hint 的列跳过）
  //    注意：默认列为 mask，内容采样不再用于升降级模式，仅用于在数据本身疑似敏感时附加提示。
  for (let i = 0; i < headers.length; i++) {
    if (hints[i]) continue;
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
  headerRowIndex = 0,
): { rows: string[][]; count: number } {
  const out: string[][] = [];
  let count = 0;
  for (let ri = 0; ri < rows.length; ri++) {
    const row = rows[ri] ?? [];
    if (ri === headerRowIndex) {
      // 表头行原样保留，但确保所有值为字符串
      out.push(row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))));
      continue;
    }
    const newRow: string[] = [];
    for (let ci = 0; ci < row.length; ci++) {
      const rawCell = row[ci];
      const cell = rawCell === null || rawCell === undefined ? '' : String(rawCell);
      const cm = colModes[ci];
      if (cm === 'keep') {
        // 显式不处理（用户 opt-out）：原样保留
        newRow.push(cell);
        continue;
      }
      if (cm === 'full') {
        // 整列打码：保持长度替换为 *，按单元格计 1 处
        newRow.push(fullMask(cell));
        if (cell !== '') count += 1;
        continue;
      }
      if (cm === 'mask') {
        // mask 列模式：整格统一掩码（不区分是否敏感数据）
        newRow.push(cell === '' ? '' : fullMask(cell));
        if (cell !== '') count += 1;
        continue;
      }
      if (cm === 'replace') {
        // replace 列模式：整格做可逆替换（不区分是否敏感数据）
        if (cell === '') {
          newRow.push('');
        } else {
          const key = opts.tokenKey || DEFAULT_TOKEN_KEY;
          newRow.push(tokenize(cell, key));
          count += 1;
        }
        continue;
      }
      // 未配置列：对单元格跑激活规则集（全局默认掩码，仍按敏感类型局部脱敏）
      const header = rows[headerRowIndex]?.[ci] ?? '';
      const nameCtx = NAME_INDICATORS.find(ind => toSimplified(header).includes(ind));
      const testText = nameCtx ? `${header} ${cell}` : cell;
      const res = maskText(testText, { ...opts, mode: 'mask' });
      // 若注入了表头上下文，从结果中提取单元格部分
      if (nameCtx && res.text.startsWith(header)) {
        newRow.push(res.text.slice(header.length).replace(/^\s+/, ''));
      } else {
        newRow.push(res.text);
      }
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
