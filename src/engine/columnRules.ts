// src/engine/columnRules.ts
// 列识别「规则库」（独立抽出，方便后续增删敏感列识别规则）。
//
// 用法：在 COLUMN_RULES 数组里增删条目即可，无需改动 guessColModes / FileMode 等逻辑。
// 每条规则字段：
//   label    展示名（用于 UI 提示「为什么标这一列」）
//   keywords 命中关键词（中文按子串包含匹配；英文短词 ≤4 位按整词匹配，避免误伤，如 id 不匹配 valid）
//   strategy 命中后的脱敏策略：
//     - 'detect' 用全局选中的内置类型脱敏（适合手机/身份证/邮箱等结构化数据）
//     - 'full'   整列打码（适合厂名/区域名/仓库名等自由文本，整体替换为 *，内置类型匹配不到也能脱敏）
//
// 注意：keywords 命中按数组顺序取第一条（find），所以「更具体的关键词要排在更宽泛的前面」，
// 例如 '区域名称' 要排在 '区域' 之前，否则 '区域' 会先命中。
export type ColumnStrategy = 'detect' | 'full';

export interface ColumnRule {
  label: string;
  keywords: string[];
  strategy: ColumnStrategy;
}

export const COLUMN_RULES: ColumnRule[] = [
  // —— 结构化敏感数据：用全局类型检测脱敏 ——
  { label: '手机号', keywords: ['手机', '手机号', '电话', '联系电话', 'phone', 'mobile', 'telephone', 'cellphone'], strategy: 'detect' },
  { label: '固定电话', keywords: ['固定电话', '座机', '座机号', 'landline', 'fax', '传真'], strategy: 'detect' },
  { label: '身份证', keywords: ['身份证', '身份证号', '证件号', 'idcard', 'identity'], strategy: 'detect' },
  { label: '银行卡', keywords: ['银行卡', '银行卡号', '卡号', 'bankcard', 'cardno', 'bankaccount', 'account'], strategy: 'detect' },
  { label: '邮箱', keywords: ['邮箱', '电子邮件', 'email', 'mail'], strategy: 'detect' },
  { label: '姓名', keywords: ['姓名', '名字', 'name', 'fullname', 'username', '联系人'], strategy: 'detect' },
  { label: '地址', keywords: ['地址', '住址', 'address', 'addr'], strategy: 'detect' },
  { label: 'IP', keywords: ['ip地址', 'ipaddress', 'ip'], strategy: 'detect' },
  { label: '车牌', keywords: ['车牌', '车牌号', 'plate', 'license'], strategy: 'detect' },
  { label: 'QQ/微信', keywords: ['qq', '微信', 'wechat', 'q号'], strategy: 'detect' },
  { label: '金额/单价', keywords: ['金额', '价格', '单价', '成本单价', 'amount', 'price', 'unit price', 'unitprice', 'total'], strategy: 'detect' },

  // —— 企业常用字段 ——
  { label: '工号/员工编号', keywords: ['工号', '员工号', '员工编号', '工号码', 'empno', 'empid', 'employeeid', 'employeeno', 'staffid'], strategy: 'detect' },
  { label: '职位/职务', keywords: ['职位', '职务', '职称', '岗位', '头衔', 'title', 'position', 'post', 'rank', 'level'], strategy: 'full' },
  { label: '部门/科室', keywords: ['部门', '科室', '事业部', '处室', '组别', 'department', 'dept', 'division', 'team'], strategy: 'full' },
  { label: '公司名称', keywords: ['公司名称', '公司', '单位名称', '企业名称', 'company', 'companyname', 'corp'], strategy: 'full' },
  { label: '营业执照', keywords: ['营业执照', '注册号', '营业执照号', 'businesslicense', 'registrationno'], strategy: 'detect' },
  { label: '组织机构代码', keywords: ['组织机构代码', '机构代码', 'orgcode', 'organizationcode'], strategy: 'detect' },
  { label: '社保号', keywords: ['社保', '社保号', '社保电脑号', '社会保障号', 'socialsecurity', 'ssn'], strategy: 'detect' },
  { label: '公积金', keywords: ['公积金', '公积金账号', 'providentfund', 'housingfund'], strategy: 'detect' },
  { label: '护照号', keywords: ['护照', '护照号', 'passport', 'passportno'], strategy: 'detect' },

  // —— 仓储 / 工厂类自由文本列：整列打码 ——
  // 具体关键词排在宽泛关键词之前（见文件顶部说明）。
  { label: '区域代号', keywords: ['区域代号'], strategy: 'full' },
  { label: '区域名称', keywords: ['区域名称'], strategy: 'full' },
  { label: '区域', keywords: ['区域'], strategy: 'full' },
  { label: '厂别', keywords: ['厂别'], strategy: 'full' },
  { label: '厂名', keywords: ['厂名', '工厂名', '工厂'], strategy: 'full' },
  { label: '仓库代号', keywords: ['仓库代号'], strategy: 'full' },
  { label: '仓库名称', keywords: ['仓库名称', '仓库名'], strategy: 'full' },
  { label: '仓库系统别名称', keywords: ['仓库系统别名称'], strategy: 'full' },
  { label: '仓库系统别', keywords: ['仓库系统别', '仓库系统'], strategy: 'full' },
  { label: '仓库', keywords: ['仓库'], strategy: 'full' },
];
