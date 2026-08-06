// src/safety.ts
// 输入安全检查纯函数：红灯关键词命中检测（不读文件、不碰 React/DOM）。
import type { SafetyCheckResult } from './engine/types';

/** 红灯关键词：命中即提示用户谨慎处理（警告条展示，不硬阻断） */
export const RED_KEYWORDS: string[] = ['配方', '客户名单', '财务明细', '员工个人信息', '未公开战略', '合同单据'];

/** 返回命中的红灯关键词（去重，按 RED_KEYWORDS 顺序） */
export function checkRedLight(text: string): string[] {
  return RED_KEYWORDS.filter((kw) => text.includes(kw));
}

/** 输入安全检查：字符数 + 红灯命中统计 */
export function checkInput(text: string): SafetyCheckResult {
  const redHits = checkRedLight(text);
  return { charCount: text.length, redHits, redCount: redHits.length };
}
