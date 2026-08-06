// src/engine/rules.ts
import type { Rule } from './types';
import * as mask from './mask';
import * as repl from './replace';

export const RULES: Rule[] = [
  { type: 'idcard', label: '身份证号', regex: /\d{17}[\dXx]/g, priority: 100, mask: mask.maskIdCard, replace: repl.replaceIdCard },
  { type: 'bankcard', label: '银行卡号', regex: /\d{16,19}/g, priority: 90, mask: mask.maskBankCard, replace: repl.replaceBankCard },
  { type: 'phone', label: '手机号', regex: /1[3-9]\d{9}/g, priority: 80, mask: mask.maskPhone, replace: repl.replacePhone },
  { type: 'email', label: '邮箱', regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, priority: 70, mask: mask.maskEmail, replace: repl.replaceEmail },
  { type: 'plate', label: '车牌号', regex: /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5}/g, priority: 65, mask: mask.maskPlate, replace: repl.replacePlate },
  { type: 'im', label: 'QQ/微信', regex: /\d{5,11}/g, priority: 60, mask: mask.maskIm, replace: repl.replaceIm },
  { type: 'ip', label: 'IP 地址', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, priority: 55, mask: mask.maskIp, replace: repl.replaceIp },
  { type: 'amount', label: '金额', regex: /\d{1,3}(,\d{3})*(\.\d{1,2})?|\d+(\.\d{1,2})?/g, priority: 40, mask: mask.maskAmount, replace: repl.replaceAmount },
  { type: 'name', label: '姓名', regex: /[一-龥]{2,4}/g, priority: 30, mask: mask.maskName, replace: repl.replaceName },
  { type: 'address', label: '地址', regex: /[一-龥]{2,}(省|市|区|县|路|街|号|栋|单元|楼)/g, priority: 20, mask: (s) => s.replace(/[一-龥]/g, '*'), replace: () => '**[虚构地址]**' },
];

export const RULE_MAP: Record<string, Rule> = Object.fromEntries(RULES.map((r) => [r.type, r]));
