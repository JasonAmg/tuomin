// src/engine/chineseNormalize.ts
// 中文简繁归一化：把繁体（台湾/香港常用字形）转为简体，供检测/列识别使用。
// 使用 opencc-js 纯 JS 实现，无需本地二进制；浏览器与 Node 均可运行。
// 注意：本模块只做检测用归一化，不改变最终输出文本（span 位置按 1:1 字符对齐）。

// @ts-ignore
import OpenCC from 'opencc-js';

let tw2cn: ((s: string) => string) | null = null;
let hk2cn: ((s: string) => string) | null = null;

function getConverters() {
  if (!tw2cn) {
    tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' });
  }
  if (!hk2cn) {
    hk2cn = OpenCC.Converter({ from: 'hk', to: 'cn' });
  }
  return { tw2cn, hk2cn };
}

/** 将繁体中文转为简体；输入为空/非字符串时原样返回 */
export function toSimplified(s: string): string {
  if (!s) return s;
  const { tw2cn: tw, hk2cn: hk } = getConverters();
  // 先转台湾繁体，再转香港繁体；已简体化的字符不会被二次转换
  return hk(tw(s));
}
