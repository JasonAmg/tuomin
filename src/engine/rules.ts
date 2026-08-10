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
  { type: 'im', label: 'QQ/微信', regex: /(?:QQ|微信号|微信|wechat|wx(?:号)?|联系方式|账号|帐号|IM)[\s:：、，。]?\s*[A-Za-z0-9_]{5,20}/gi, priority: 60, mask: mask.maskIm, replace: repl.replaceIm },
  { type: 'ip', label: 'IP 地址', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, priority: 55, mask: mask.maskIp, replace: repl.replaceIp },
  { type: 'amount', label: '金额', regex: /(?:[¥￥$€£])\s*\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:元|万元|万|块|角|分|yuan|Yuan)|(?<=(?:金额|合计|总计|小计|总额|售价|单价|价格|成本|费用|支出|收入|应付|应收|薪资|工资)[\s:：、，。]*)\d+(?:,\d{3})*(?:\.\d+)?/g, priority: 40, mask: mask.maskAmount, replace: repl.replaceAmount },
  { type: 'orgname', label: '组织/机构名称', regex: /[一-龥A-Za-z0-9\-]{2,30}(?:有限公司|股份有限公司|股份公司|集团公司|集团|总公司|分公司|公司|有限责任|有限|企业|银行|保险|证券|基金|科技|信息|网络|电子|机械|制造|实业|咨询|服务|传媒|贸易|学校|大学|学院|研究院|研究所|中心|协会|学会|总部|办事处|代表处|分行|支行)/g, priority: 35, mask: (s) => '*'.repeat(s.length), replace: () => '**[已脱敏]**' },
  { type: 'name', label: '姓名', regex: /(?<=(?:姓名|客户|联系人|收件人|员工|职工|负责人|经理|主管|主任|会长|主席|老师|师傅|工号|同志|先生|女士)[\s:：、，。]*)(?!名单|信息|资料|数据|记录|列表|电话|手机|邮箱|地址)[一-龥]{2,4}(?![一-龥])/g, priority: 30, mask: mask.maskName, replace: repl.replaceName },
  { type: 'address', label: '地址', regex: /[一-龥]{2,}(?:(?:省|市|区|县|镇|乡)(?:[一-龥]{1,10}(?:路|街|道|巷|弄))?[0-9]+(?:号|栋|单元|室)?|[一-龥]{1,10}(?:路|街|道|巷|弄)[0-9]+(?:号|栋|单元|室)?|[0-9]+[一-龥]{0,3}(?:栋|单元|室|[一-龥]{1,3}大厦|广场)|[一-龥]{1,}(?:省|市|区|县|镇|乡))/g, priority: 20, mask: (s) => s.replace(/[一-龥]/g, '*'), replace: () => '**[虚构地址]**' },
];
