// src/components/SafetyLights.tsx
import { useState } from 'react';

const LIGHTS = [
  { color: 'red', title: '红灯 · 绝对不能输入', items: ['配方', '客户名单', '财务明细', '员工个人信息', '未公开战略', '合同单据'] },
  { color: 'yellow', title: '黄灯 · 脱敏后可用', items: ['销售报表', '内部汇报', '会议纪要', '业务数据', '供应商信息'] },
  { color: 'green', title: '绿灯 · 放心用', items: ['公开新闻', '行业报告', '通用模板', '市场资讯', '公开法规'] },
];

/** 三步流程细节 */
const THREE_STEPS = [
  {
    title: '① 输入前三问',
    items: ['是红灯吗？红灯数据绝不输入', '能发朋友圈吗？不能就先脱敏', '脱敏了吗？确认后再输入'],
  },
  {
    title: '② 使用中脱敏',
    items: ['公司名 → A公司', '金额 → 模糊值（如"约 5 万"）', '密码 → 删除', '人名 → 化名'],
  },
  {
    title: '③ 输出后核验',
    items: ['查泄露：结果是否含原文片段', '查常识错误：数字/事实是否合理', '查残留：逐项复查敏感信息'],
  },
];

/** 黄灯区 6 类场景：每类一句"怎么脱" */
const YELLOW_SCENARIOS = [
  { name: '内部流程文档', how: '替换真实项目名、人员名为代号' },
  { name: '销售/库存数据', how: '金额取整或改写为模糊区间' },
  { name: '产品规划', how: '删除具体时间表与未公开功能名' },
  { name: '会议记录', how: '人名改化名、具体数字改约数' },
  { name: '系统截图', how: '遮挡 IP、账号、内网域名' },
  { name: '代码片段', how: '移除密钥、密码、真实连接串' },
];

/** 常见场景：放心 / 脱敏 + 正误做法各一句 */
const COMMON_SCENARIOS = [
  { name: '工作汇报', level: '脱敏', right: '用"上季度营收增长约 20%"代替精确数字', wrong: '直接贴出含客户名单的明细表' },
  { name: '竞品调研', level: '放心', right: '引用公开新闻与行业报告', wrong: '上传竞品内部渠道截图' },
  { name: '写代码/脚本', level: '脱敏', right: '用环境变量占位替换真实密钥', wrong: '把含密码的 config 整段贴入' },
  { name: '整理会议纪要', level: '脱敏', right: '人名化名、数字约数、结论保留', wrong: '原文照搬敏感讨论细节' },
  { name: '写邮件/通知', level: '放心', right: '只写公开信息与通用措辞', wrong: '附上未脱敏的附件或链接' },
];

export default function SafetyLights({ onCollapse }: { onCollapse?: () => void }) {
  const [open, setOpen] = useState(false);
  const bg = { red: 'bg-red-50 border-red-300', yellow: 'bg-yellow-50 border-yellow-300', green: 'bg-green-50 border-green-300' };
  const dot = { red: 'bg-red-500', yellow: 'bg-yellow-400', green: 'bg-green-500' };

  return (
    <div className="border rounded p-3 text-sm w-64 overflow-y-auto max-h-full">
      <div className="flex items-center justify-between">
        <span className="font-semibold">数据安全红绿灯</span>
        <div className="flex items-center gap-2">
          <button className="text-xs text-blue-600" onClick={() => setOpen((o) => !o)}>{open ? '收起' : '展开指南'}</button>
          {onCollapse && <button className="text-xs text-gray-400 hover:text-gray-600" onClick={onCollapse} title="隐藏侧边栏">隐藏</button>}
        </div>
      </div>
      <div className="mt-2 space-y-2">
        {LIGHTS.map((l) => (
          <div key={l.color} className={`border rounded p-2 ${bg[l.color as keyof typeof bg]}`}>
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full inline-block ${dot[l.color as keyof typeof dot]}`} />
              <span className="font-medium">{l.title}</span>
            </div>
            {open && <ul className="mt-1 list-disc list-inside text-xs text-gray-700">{l.items.map((i) => <li key={i}>{i}</li>)}</ul>}
          </div>
        ))}
      </div>

      {open && (
        <div className="mt-3 text-xs text-gray-700 space-y-3">
          {/* 三步流程细节 */}
          <section>
            <p className="font-semibold text-gray-800 mb-1">三步流程</p>
            <div className="space-y-1.5">
              {THREE_STEPS.map((s) => (
                <div key={s.title}>
                  <p className="font-medium">{s.title}</p>
                  <ul className="list-disc list-inside pl-2 text-gray-600">
                    {s.items.map((i) => <li key={i}>{i}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* 黄灯区 6 类场景详述 */}
          <section>
            <p className="font-semibold text-gray-800 mb-1">黄灯区怎么脱</p>
            <ul className="list-disc list-inside text-gray-600">
              {YELLOW_SCENARIOS.map((s) => (
                <li key={s.name}><b>{s.name}</b>：{s.how}</li>
              ))}
            </ul>
          </section>

          {/* 常见场景正误做法 */}
          <section>
            <p className="font-semibold text-gray-800 mb-1">常见场景示例</p>
            <div className="space-y-1.5">
              {COMMON_SCENARIOS.map((s) => (
                <div key={s.name} className="border rounded p-1.5 bg-gray-50">
                  <p>
                    <b>{s.name}</b>
                    <span className={`ml-1 px-1 rounded text-white text-[10px] ${s.level === '放心' ? 'bg-green-500' : 'bg-yellow-500'}`}>{s.level}</span>
                  </p>
                  <p className="text-green-700">✓ {s.right}</p>
                  <p className="text-red-600">✗ {s.wrong}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
