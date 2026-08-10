// src/engine/mask.ts

export function maskPhone(s: string): string {
  return s.slice(0, 3) + '****' + s.slice(-4);
}

export function maskIdCard(s: string): string {
  return s.slice(0, 6) + '*'.repeat(8) + s.slice(-4);
}

export function maskBankCard(s: string): string {
  return '*'.repeat(s.length - 4) + s.slice(-4);
}

export function maskEmail(s: string): string {
  const at = s.indexOf('@');
  if (at <= 0) return s;
  const name = s.slice(0, at);
  const domain = s.slice(at); // 含 @
  const head = name.slice(0, 1);
  return head + '*'.repeat(Math.max(1, name.length - 1)) + domain;
}

const SURNAMES2 = ['欧阳', '司马', '诸葛', '上官', '东方', '皇甫', '尉迟', '公孙', '慕容', '长孙', '宇文', '司徒', '申屠', '令狐', '夏侯', '独孤', '轩辕', '闻人', '呼延', '万俟', '百里', '东郭', '南门', '西门', '南宫', '拓跋', '赫连', '濮阳', '钟离'];

export function maskName(s: string): string {
  if (s.length <= 1) return s;
  const head = SURNAMES2.includes(s.slice(0, 2)) ? 2 : 1;
  return s.slice(0, head) + '*'.repeat(s.length - head);
}

export function maskIp(s: string): string {
  const parts = s.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  return s; // IPv6 不做精细掩码，交由调用方处理
}

export function maskPlate(s: string): string {
  if (s.length <= 1) return s;
  return s.slice(0, 1) + '*'.repeat(s.length - 1);
}

export function maskIm(s: string): string {
  if (s.length <= 4) return '*'.repeat(s.length);
  return s.slice(0, 2) + '***' + s.slice(-2);
}

export function maskAmount(s: string): string {
  // s 形如 "12345.67" / "0.5447" / "12345"
  const dot = s.indexOf('.');
  if (dot === -1) {
    return s.slice(0, 1) + '*'.repeat(s.length - 1);
  }
  const intPart = s.slice(0, dot);
  const decPart = s.slice(dot + 1); // 不含点
  if (intPart.length > 1) {
    // 整数部分较长：保留首位，其余整数位变 *，小数保留
    return intPart.slice(0, 1) + '*'.repeat(intPart.length - 1) + '.' + decPart;
  }
  // 整数部分为 0 或个位数：保留整数部分 + 小数点后 1 位，其余小数位变 *
  return intPart + '.' + decPart.slice(0, 1) + '*'.repeat(Math.max(0, decPart.length - 1));
}

/**
 * 保留邮箱域名，本地部分仅保留前 keepLocalFront 位（默认 1），其余变 ★。
 * 例如 maskKeepDomain("zhangsan@example.com", 1) -> "z********@example.com"
 */
export function maskKeepDomain(s: string, keepLocalFront = 1): string {
  const at = s.indexOf('@');
  if (at <= 0) return s;
  const name = s.slice(0, at);
  const domain = s.slice(at); // 含 @
  const head = name.slice(0, Math.max(0, keepLocalFront));
  return head + '*'.repeat(Math.max(1, name.length - keepLocalFront)) + domain;
}

/**
 * 按 delimiter 切分，保留前 keepSegmentsFront 段原样，其余段逐字符变 ★（保持各段长度）。
 * 例如 maskByDelimiter("192.168.1.1", ".", 2) -> "192.168.*.*"
 */
export function maskByDelimiter(s: string, delimiter = '.', keepSegmentsFront = 0): string {
  if (keepSegmentsFront <= 0) return '*'.repeat(s.length);
  const parts = s.split(delimiter);
  return parts
    .map((seg, i) => (i < keepSegmentsFront ? seg : '*'.repeat(seg.length)))
    .join(delimiter);
}
