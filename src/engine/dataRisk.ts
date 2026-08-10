// src/engine/dataRisk.ts
// 实时红黄绿灯风险判定引擎。
// 融合「关键词分类规则」「直接模式识别」「规则库命中的风险标记」，对输入文本给出综合风险等级。
//
// 判定优先级：red > yellow > green。
//   1) 先按关键词扫描：命中红灯关键词 → 红灯；否则命中黄灯关键词 → 黄灯；
//      否则命中绿灯关键词 → 绿灯；否则默认绿灯。
//   2) 直接模式识别：对手机号 / 身份证号 / 银行卡号 / 邮箱 / 地址 / 姓名等中国个人敏感信息
//      做「实际数据模式」强匹配，命中即直接视为红灯（不依赖外部规则库，避免漏判）。
//   3) 若传入 spans（来自 collectSpans）与 rules（ResolvedRule[]），将命中的规则 risk
//      字段也纳入判定，取更高风险等级。
//
// 本模块为纯函数，不依赖 React / DOM / Tauri。

import type { MaskSpanDetail, ResolvedRule, RiskLevel } from './types';
import { toSimplified } from './chineseNormalize';

export type { RiskLevel } from './types';

/** 一个风险分类（同一等级下可包含多条关键词） */
export interface RiskCategory {
  /** 分类 id（稳定标识，便于测试与定位） */
  id: string;
  /** 展示名 */
  label: string;
  /** 命中即计入该等级的关键词列表 */
  keywords: string[];
}

/** 红灯分类关键词：命中即判定为「绝对不能输入公网 AI」 */
export const RED_CATEGORIES: RiskCategory[] = [
  {
    id: 'red.product',
    label: '产品/工艺秘密',
    keywords: ['产品配方', '工艺参数', '生产工艺秘密', '技术秘密'],
  },
  {
    id: 'red.customer',
    label: '客户/经销商信息',
    keywords: [
      '客户名单', '经销商信息', '渠道商价', '客户及经销商名单', '交易记录',
      '客户信息', '客户资料',
    ],
  },
  {
    id: 'red.finance',
    label: '财务/定价',
    keywords: [
      '财务报表', '利润明细', '成本结构', '未公开财报', '成本定价', '定价策略',
      '工资', '薪酬',
    ],
  },
  {
    id: 'red.hr',
    label: '员工个人信息',
    keywords: [
      '员工个人信息', '薪资数据', '员工薪资', '绩效考核',
      '员工信息', '社保', '公积金',
    ],
  },
  {
    id: 'red.strategy',
    label: '战略/决策/合同',
    keywords: ['未公开战略规划', '战略规划', '并购重组', '重大决策', '合同单据', '法律文书'],
  },
  {
    id: 'red.bid',
    label: '招投标/商务',
    keywords: ['招投标信息', '合同条款', '商务报价'],
  },
  {
    id: 'red.it',
    label: '核心系统/架构',
    keywords: ['核心系统源代码', '数据库结构', '架构设计'],
  },
  {
    id: 'red.legal',
    label: '涉密/纠纷',
    keywords: ['涉密文件', '法律纠纷信息', '合规调查材料'],
  },
  {
    // 个人敏感信息「标识词」：命中即红灯。使用较完整词形（如「银行卡」而非「银行」），
    // 避免对公开文本过度误伤。具体数据由 DIRECT_PATTERNS 强匹配兜底。
    id: 'red.pii',
    label: '个人敏感信息',
    keywords: ['身份证', '银行卡', '个人信息', '隐私'],
  },
];

/** 黄灯分类关键词：脱敏后可用 */
export const YELLOW_CATEGORIES: RiskCategory[] = [
  {
    id: 'yellow.pii',
    label: '个人联系信息',
    keywords: ['手机号', '邮箱', '姓名', '联系方式'],
  },
  {
    id: 'yellow.internal',
    label: '内部流程/制度',
    keywords: ['内部流程文档', '制度文件'],
  },
  {
    id: 'yellow.sales',
    label: '销售/库存',
    keywords: ['销售数据', '库存数据分析'],
  },
  {
    id: 'yellow.product',
    label: '产品规划',
    keywords: ['产品规划讨论'],
  },
  {
    id: 'yellow.meeting',
    label: '会议/项目',
    keywords: ['会议记录', '项目文档'],
  },
  {
    id: 'yellow.system',
    label: '系统/代码',
    keywords: ['系统截图', '代码片段'],
  },
  {
    id: 'yellow.business',
    label: '业务/供应商',
    keywords: ['销售报表', '内部汇报', '会议纪要', '业务数据', '供应商信息'],
  },
];

/** 绿灯分类关键词：可放心使用 */
export const GREEN_CATEGORIES: RiskCategory[] = [
  {
    id: 'green.public',
    label: '公开信息',
    keywords: ['公开新闻', '行业报告', '通用模板', '市场资讯', '公开法规'],
  },
];

/**
 * 直接模式识别：针对中国个人敏感信息的强正则匹配。
 * 命中即直接视为 red（不依赖外部规则库 / 关键词），命中文本加入 red.hits。
 * 设计原则：使用「实际数据模式」而非单纯关键词，避免「手机」二字即红之类的误伤。
 */
export interface DirectPattern {
  /** 稳定 id */
  id: string;
  /** 展示名（用于命中归类） */
  label: string;
  /** 全局正则（模块级共享，调用处会重置 lastIndex） */
  regex: RegExp;
  /** 风险等级：red（默认）| yellow */
  risk?: RiskLevel;
}

export const DIRECT_PATTERNS: DirectPattern[] = [
  { id: 'dp.idcard', label: '身份证号', regex: /\d{17}[\dXx]/g, risk: 'red' },
  { id: 'dp.phone', label: '手机号', regex: /1[3-9]\d{9}/g, risk: 'yellow' },
  { id: 'dp.bankcard', label: '银行卡号', regex: /[3-9]\d{13,18}/g, risk: 'red' },
  { id: 'dp.email', label: '邮箱', regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, risk: 'yellow' },
  {
    // 地址：要求明确的地址结构，避免误伤。
    id: 'dp.address',
    label: '地址',
    regex:
      /(?:[一-龥]{1,}(?:路|街|道|街道|大道|大街|巷|弄)[0-9]+(?:号)?)|(?:[0-9]+[一-龥]{0,3}(?:栋|单元|室))|(?:[一-龥]{1,}(?:大厦|广场))|(?:[一-龥]{1,}(?:省|市|区|县|镇|乡)){2,}/g,
    risk: 'yellow',
  },
  {
    // QQ/微信：带上下文指示词，避免将纯数字编号误判
    id: 'dp.im',
    label: 'QQ/微信',
    regex: /(?:QQ|微信号|微信|wechat|wx(?:号)?|联系方式|账号|帐号|IM)[\s:：、，。]?\s*([A-Za-z0-9_]{5,20})/gi,
    risk: 'yellow',
  },
  {
    // 仅在明确的 PII 上下文词后识别姓名，降低误伤
    id: 'dp.name',
    label: '姓名',
    regex: /(?:客户|姓名|联系人|收件人|收件|员工|职工|负责人|经理|主管|主任|会长|主席|老师|师傅|工号|同志|先生|女士)[\s:：、，。]*(?!名单|信息|资料|数据|记录|列表|电话|手机|邮箱|地址)([一-龥]{2,4})(?![一-龥])(?=[\s,，。、；;:：]|$)/g,
    risk: 'yellow',
  },
  {
    // 组织/机构名：含明确后缀的实体名
    id: 'dp.orgname',
    label: '组织/机构名称',
    regex: /[一-龥A-Za-z0-9\-]{2,30}(?:有限公司|股份有限公司|股份公司|集团公司|集团|总公司|分公司|公司|有限责任|有限|企业|银行|保险|证券|基金|科技|信息|网络|电子|机械|制造|实业|咨询|服务|传媒|贸易|学校|大学|学院|研究院|研究所|中心|协会|学会|总部|办事处|代表处|分行|支行)/g,
    risk: 'yellow',
  },
  {
    // 金额：带货币符号/单位/明确上下文
    id: 'dp.amount',
    label: '金额',
    regex: /(?:[¥￥$€£])\s*\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:元|万元|万|块|角|分|yuan|Yuan)|(?<=(?:金额|合计|总计|小计|总额|售价|单价|价格|成本|费用|支出|收入|应付|应收|薪资|工资)[\s:：、，。]*)\d+(?:,\d{3})*(?:\.\d+)?/g,
    risk: 'yellow',
  },
];

/** 风险等级权重：数值越大风险越高 */
const RISK_RANK: Record<RiskLevel, number> = { green: 0, yellow: 1, red: 2 };

/**
 * 泛关键词（context indicator words）：
 * 命中即参与等级判定，但不展示在 hits 中——因为这些词本身信息量低，
 * 真正有意义的展示应来自「直接模式匹配的实际数据」或「有独立业务含义的具体关键词」。
 * 例如："客户"、"姓名"、"手机号" 只是上下文标记，真正要展示的是 "客户张三"、"13812345678"。
 */
const CONTEXT_KEYWORDS = new Set<string>([
  // red.customer 泛词
  '客户', '客户信息', '客户资料', '联系方式', '个人信息', '隐私',
  // red.finance 泛词
  '工资', '薪酬',
  // red.hr 泛词
  '员工', '员工信息', '姓名', '社保', '公积金', '身份证号',
  // yellow.pii 泛词（泛关键词仅参与等级判定，不展示）
  '手机号', '邮箱', '姓名', '联系方式',
  // red.pii 泛词
  '身份证', '银行卡',
]);

/** 综合风险状态 */
export interface RiskState {
  /** 最终等级 */
  level: RiskLevel;
  /** 红灯命中摘要（去重） */
  red: { hits: string[] };
  /** 黄灯命中摘要（去重） */
  yellow: { hits: string[] };
  /** 绿灯命中摘要（去重） */
  green: { hits: string[] };
  /** 面向用户的提示文案 */
  message: string;
}

/** 绿灯空状态（无输入/无命中） */
export const EMPTY_RISK: RiskState = {
  level: 'green',
  red: { hits: [] },
  yellow: { hits: [] },
  green: { hits: [] },
  message: '',
};

const MESSAGES: Record<RiskLevel, string> = {
  red: '检测到红灯数据，不得以任何形式输入公网AI',
  yellow: '检测到黄灯数据，建议脱敏后再输入公网AI',
  green: '未检测到敏感数据，可放心使用',
};

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const it of items) {
    if (!seen.has(it)) {
      seen.add(it);
      out.push(it);
    }
  }
  return out;
}

/**
 * 对文本进行红黄绿灯风险判定。
 * @param text 待判定文本
 * @param spans 可选，来自 collectSpans 的命中片段（其 risk 字段参与判定）
 * @param rules 可选，ResolvedRule[]，当 span 未自带 risk 时按 ruleId 反查
 */
export function classifyText(
  text: string,
  spans?: MaskSpanDetail[],
  rules?: ResolvedRule[],
): RiskState {
  const t = text == null ? '' : String(text);
  // 繁体转简体后判定；命中位置按 1:1 对齐，展示仍取原文片段
  const nt = toSimplified(t);

  // —— 关键词扫描：分离「等级判定用」和「展示用」——
  // 全量关键词命中（含泛词）：仅用于等级判定
  let hasRedKw = false;
  let hasYellowKw = false;
  const redKwHits: string[] = [];       // 展示用：具体关键词命中
  const yellowKwHits: string[] = [];   // 展示用：具体关键词命中
  const greenKwHits: string[] = [];    // 展示用：关键词命中

  for (const cat of RED_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (kw && nt.includes(kw)) {
        hasRedKw = true;
        if (!CONTEXT_KEYWORDS.has(kw)) redKwHits.push(kw);
      }
    }
  }
  for (const cat of YELLOW_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (kw && nt.includes(kw)) {
        hasYellowKw = true;
        if (!CONTEXT_KEYWORDS.has(kw)) yellowKwHits.push(kw);
      }
    }
  }
  for (const cat of GREEN_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (kw && nt.includes(kw)) greenKwHits.push(kw);
    }
  }

  // —— 直接模式识别：中国个人敏感信息强匹配 ——
  const redPatternHits: string[] = [];
  const yellowPatternHits: string[] = [];
  for (const p of DIRECT_PATTERNS) {
    p.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.regex.exec(nt)) !== null) {
      if (m[0].length === 0) {
        p.regex.lastIndex++;
        continue;
      }
      // 根据 pattern 的 risk 字段决定归入红/黄；展示取原文对应切片
      const original = t.slice(m.index, m.index + m[0].length);
      if (p.risk === 'yellow') {
        yellowPatternHits.push(original);
      } else {
        redPatternHits.push(original);
      }
    }
  }

  // —— 基础等级：关键词 + 直接模式 ——
  let level: RiskLevel = 'green';
  if (hasRedKw || redPatternHits.length > 0) level = 'red';
  else if (hasYellowKw || yellowPatternHits.length > 0) level = 'yellow';

  // —— 规则命中提升风险等级 ——
  const redSpanHits: string[] = [];
  const yellowSpanHits: string[] = [];
  const greenSpanHits: string[] = [];
  if (spans && spans.length > 0) {
    for (const span of spans) {
      const r: RiskLevel | undefined =
        span.risk ?? (rules && span.ruleId ? rules.find((x) => x.id === span.ruleId)?.risk : undefined);
      if (!r) continue;
      if (RISK_RANK[r] > RISK_RANK[level]) level = r;
      if (r === 'red') redSpanHits.push(span.label);
      else if (r === 'yellow') yellowSpanHits.push(span.label);
      else greenSpanHits.push(span.label);
    }
  }

  return {
    level,
    red: { hits: dedupe([...redPatternHits, ...redKwHits, ...redSpanHits]) },
    yellow: { hits: dedupe([...yellowPatternHits, ...yellowKwHits, ...yellowSpanHits]) },
    green: { hits: dedupe([...greenKwHits, ...greenSpanHits]) },
    message: MESSAGES[level],
  };
}
