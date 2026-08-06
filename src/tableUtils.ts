// src/tableUtils.ts
// 表格列识别与掩码的纯函数工具（可被 Vitest 单测，不碰 React/DOM）。
import type { BuiltinType, ColMode } from './engine/types';
import { collectSpans } from './engine/masker';

/** 内容采样仅用低噪音类型：避免 amount/name/address 在纯数字/中文列上误报 */
export const SAMPLE_TYPES: BuiltinType[] = ['phone', 'idcard', 'bankcard', 'email', 'ip', 'plate', 'im'];
/** 每列最多采样前 10 个非空单元格 */
export const SAMPLE_LIMIT = 10;
/** 命中率 > 50% 即标记 mask */
export const SAMPLE_RATIO = 0.5;

/** 表头关键词（中文按包含匹配；英文短词按整词匹配避免误伤，如 id 不匹配 valid） */
const HEADER_KEYWORDS: Array<{ label: string; keywords: string[] }> = [
  { label: '手机号', keywords: ['手机', '手机号', '电话', '联系电话', 'phone', 'mobile', 'telephone', 'cellphone', 'tel'] },
  { label: '身份证', keywords: ['身份证', '身份证号', '证件号', 'idcard', 'identity', 'userid', 'uid', 'id'] },
  { label: '银行卡', keywords: ['银行卡', '银行卡号', '卡号', 'bankcard', 'cardno', 'bank', 'account', 'card'] },
  { label: '邮箱', keywords: ['邮箱', '电子邮件', 'email', 'mail'] },
  { label: '姓名', keywords: ['姓名', '名字', 'name', 'fullname', 'username'] },
  { label: '地址', keywords: ['地址', '住址', 'address', 'addr'] },
  { label: 'IP', keywords: ['ip', 'ip地址', 'ipaddress'] },
  { label: '车牌', keywords: ['车牌', '车牌号', 'plate', 'license'] },
  { label: 'QQ/微信', keywords: ['qq', '微信', 'wechat', 'q号'] },
  { label: '金额', keywords: ['金额', '价格', 'amount', 'price', 'total'] },
];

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
 * 列识别（P1-4）：
 * 1) 表头关键词匹配（手机/身份证/邮箱/银行卡/姓名/地址/IP/车牌/QQ微信/金额，中英文）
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

  // 1) 表头关键词匹配
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i] ?? '';
    const hit = HEADER_KEYWORDS.find((h) => headerMatches(header, h.keywords));
    if (hit) {
      modes[i] = 'mask';
      hints[i] = `表头「${header}」命中${hit.label}`;
    }
  }

  // 2) 内容采样（仅未命中表头的列）
  for (let i = 0; i < headers.length; i++) {
    if (modes[i] === 'mask') continue;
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
