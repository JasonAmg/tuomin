// src/engine/tokenize.ts
// 可逆替换（确定性 tokenization）：基于全局密钥把原文转换成"看起来像"的伪值，
// 相同输入 + 相同密钥永远得到相同输出，并且可以通过 detokenize 还原。
//
// 映射规则（保留格式）：
// - 数字 0-9：按位置做 (digit + offset) % 10
// - 英文大写 A-Z：按位置做循环置换
// - 英文小写 a-z：按位置做循环置换
// - 中文（CJK Unified Ideographs 0x4E00-0x9FFF）：按位置在范围内循环偏移
// - 其他字符（标点、空格、@、. 等）保持不变，确保邮箱/日期/路径结构不变

/** djb2 哈希，32 位有符号整数 */
function hash32(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h) + s.charCodeAt(i);
    h |= 0; // 限制 32 位
  }
  return h;
}

/**
 * 未设置密钥时使用的内置默认密钥。
 * 保证"替换"开箱即用且可逆：不填密钥的还原也用同一默认密钥；
 * 填了密钥则更安全（不知道密钥的人无法还原）。
 */
export const DEFAULT_TOKEN_KEY = 'data-masker-default';

function absHash(s: string): number {
  const h = hash32(s);
  return h === -2147483648 ? 2147483647 : Math.abs(h);
}

/** 计算某位置、某字符类型的循环偏移量 */
function offsetFor(key: string, pos: number, kind: 'D' | 'U' | 'L' | 'C'): number {
  return absHash(`${key}||${kind}||${pos}`);
}

const CP_0 = 48;
const CP_9 = 57;
const CP_A = 65;
const CP_Z = 90;
const CP_a = 97;
const CP_z = 122;
const CJK_START = 0x4e00;
const CJK_END = 0x9fff;
const CJK_RANGE = CJK_END - CJK_START + 1;

function transformChar(c: string, pos: number, key: string, reverse: boolean): string {
  const cp = c.codePointAt(0);
  if (cp == null) return c;

  if (cp >= CP_0 && cp <= CP_9) {
    const off = offsetFor(key, pos, 'D') % 10;
    const base = cp - CP_0;
    const next = reverse ? (base - off + 10) % 10 : (base + off) % 10;
    return String.fromCodePoint(CP_0 + next);
  }

  if (cp >= CP_A && cp <= CP_Z) {
    const off = offsetFor(key, pos, 'U') % 26;
    const base = cp - CP_A;
    const next = reverse ? (base - off + 26) % 26 : (base + off) % 26;
    return String.fromCodePoint(CP_A + next);
  }

  if (cp >= CP_a && cp <= CP_z) {
    const off = offsetFor(key, pos, 'L') % 26;
    const base = cp - CP_a;
    const next = reverse ? (base - off + 26) % 26 : (base + off) % 26;
    return String.fromCodePoint(CP_a + next);
  }

  if (cp >= CJK_START && cp <= CJK_END) {
    const off = offsetFor(key, pos, 'C') % CJK_RANGE;
    const base = cp - CJK_START;
    const next = reverse ? (base - off + CJK_RANGE) % CJK_RANGE : (base + off) % CJK_RANGE;
    return String.fromCodePoint(CJK_START + next);
  }

  return c;
}

/** 把字符串按密钥做可逆替换；空密钥直接返回原串 */
export function tokenize(s: string, key: string): string {
  if (!key) return s;
  let out = '';
  let pos = 0;
  for (const c of s) {
    out += transformChar(c, pos, key, false);
    pos++;
  }
  return out;
}

/** 用同一密钥还原 tokenize 后的字符串 */
export function detokenize(s: string, key: string): string {
  if (!key) return s;
  let out = '';
  let pos = 0;
  for (const c of s) {
    out += transformChar(c, pos, key, true);
    pos++;
  }
  return out;
}
