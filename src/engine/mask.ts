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
  // s 形如 "12345.67" 或 "12345"
  const dot = s.indexOf('.');
  if (dot === -1) {
    return s.slice(0, 1) + '*'.repeat(s.length - 1);
  }
  const intPart = s.slice(0, dot);
  const decPart = s.slice(dot);
  return intPart.slice(0, 1) + '*'.repeat(intPart.length - 1) + decPart;
}
