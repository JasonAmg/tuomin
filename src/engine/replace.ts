// src/engine/replace.ts

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length - 1)];
}
function digits(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += String(randInt(0, 9));
  return s;
}

export function replacePhone(_s: string): string {
  return '1' + pick(['3', '5', '7', '8', '9']) + digits(9);
}

/** 校验位算法（GB 11643） */
export function validIdChecksum(id17: string): boolean {
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const codes = '10X98765432';
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(id17[i]) * w[i];
  return codes[sum % 11] === id17[17];
}

export function replaceIdCard(_s: string): string {
  const region = '110101'; // 示例地区码
  const birth = '1990' + String(randInt(1, 12)).padStart(2, '0') + String(randInt(1, 28)).padStart(2, '0');
  const seq = digits(3);
  let base = region + birth + seq;
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const codes = '10X98765432';
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(base[i]) * w[i];
  base += codes[sum % 11];
  return base;
}

export function replaceBankCard(s: string): string {
  const len = s.replace(/\D/g, '').length || 19;
  return digits(len);
}

export function replaceEmail(_s: string): string {
  const u = digits(8);
  return `${u}@example.com`;
}

const XING = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许';
const MING = '伟芳娜敏静秀强磊军洋勇艳杰娟涛明超霞平刚桂英';
export function replaceName(_s: string): string {
  const len = randInt(2, 3);
  let s = pick(XING.split(''));
  for (let i = 1; i < len; i++) s += pick(MING.split(''));
  return s;
}

export function replaceIp(_s: string): string {
  return [randInt(1, 223), randInt(0, 255), randInt(0, 255), randInt(1, 254)].join('.');
}

export function replacePlate(_s: string): string {
  const city = pick('ABCDEFGHJK'.split(''));
  let tail = '';
  const chars = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let i = 0; i < 5; i++) tail += pick(chars.split(''));
  return city + tail;
}

export function replaceIm(s: string): string {
  if (s.includes('@')) return replaceEmail(s); // 微信号含@按邮箱处理
  return digits(Math.max(8, s.replace(/\D/g, '').length));
}

export function replaceAmount(_s: string): string {
  return (randInt(1, 99999) + Math.random()).toFixed(2);
}
