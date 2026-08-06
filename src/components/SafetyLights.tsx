// src/components/SafetyLights.tsx
// 固定显示红黄绿三灯分类，无收起/隐藏按钮。
const LIGHTS = [
  { color: 'red', title: '红灯 · 绝对不能输入', items: ['配方', '客户名单', '财务明细', '员工个人信息', '未公开战略', '合同单据'] },
  { color: 'yellow', title: '黄灯 · 脱敏后可用', items: ['销售报表', '内部汇报', '会议纪要', '业务数据', '供应商信息'] },
  { color: 'green', title: '绿灯 · 放心用', items: ['公开新闻', '行业报告', '通用模板', '市场资讯', '公开法规'] },
];

export default function SafetyLights() {
  const bg = { red: 'bg-red-50 border-red-300', yellow: 'bg-yellow-50 border-yellow-300', green: 'bg-green-50 border-green-300' };
  const dot = { red: 'bg-red-500', yellow: 'bg-yellow-400', green: 'bg-green-500' };

  return (
    <div className="border rounded p-3 text-sm w-64 overflow-y-auto max-h-full">
      <div className="font-semibold">数据安全红绿灯</div>
      <div className="mt-2 space-y-2">
        {LIGHTS.map((l) => (
          <div key={l.color} className={`border rounded p-2 ${bg[l.color as keyof typeof bg]}`}>
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full inline-block ${dot[l.color as keyof typeof dot]}`} />
              <span className="font-medium">{l.title}</span>
            </div>
            <ul className="mt-1 list-disc list-inside text-xs text-gray-700">{l.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
        ))}
      </div>
    </div>
  );
}
