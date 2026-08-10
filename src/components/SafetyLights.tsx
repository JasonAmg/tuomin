// src/components/SafetyLights.tsx
// 顶部常驻横向警示条：红黄绿三灯铁律，实时提醒使用人什么能脱敏、什么绝对不能碰。
// 当传入实时风险（来自 AppConfigCtx.liveRisk）时，对应等级卡片高亮，并在卡片内展示命中摘要。
// 支持可选 children（如实时风险提示）追加在右侧。
import type { ReactNode } from 'react';
import { useAppConfig } from '../context/AppConfigContext';
import type { RiskLevel } from '../engine/dataRisk';

const LIGHTS: { color: RiskLevel; label: string; items: string[] }[] = [
  { color: 'red', label: '红灯 · 绝对不能输入', items: ['配方', '客户名单', '财务明细', '员工个人信息', '未公开战略', '合同单据'] },
  { color: 'yellow', label: '黄灯 · 脱敏后可用', items: ['销售报表', '内部汇报', '会议纪要', '业务数据', '供应商信息'] },
  { color: 'green', label: '绿灯 · 放心用', items: ['公开新闻', '行业报告', '通用模板', '市场资讯', '公开法规'] },
];

export default function SafetyLights({ children }: { children?: ReactNode }) {
  const { liveRisk } = useAppConfig();

  const bg: Record<RiskLevel, string> = {
    red: 'bg-red-50 border-red-300',
    yellow: 'bg-yellow-50 border-yellow-300',
    green: 'bg-green-50 border-green-300',
  };
  const dot: Record<RiskLevel, string> = {
    red: 'bg-red-500',
    yellow: 'bg-yellow-400',
    green: 'bg-green-500',
  };
  // 当前等级卡片高亮（ring + 微阴影），其它卡片降低透明度
  const ring: Record<RiskLevel, string> = {
    red: 'ring-2 ring-red-500 shadow-md',
    yellow: 'ring-2 ring-yellow-400 shadow-md',
    green: 'ring-2 ring-green-500 shadow-md',
  };

  return (
    <div className="flex items-stretch gap-2 flex-wrap">
      {LIGHTS.map((l) => {
        const active = liveRisk.level === l.color;
        const hits = liveRisk[l.color].hits;
        return (
          <div
            key={l.color}
            className={`flex-1 min-w-[16rem] border rounded p-2 transition ${bg[l.color]} ${ring[l.color]} ${active ? '' : 'opacity-60'}`}
          >
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full inline-block shrink-0 ${dot[l.color]}`} />
              <span className="font-medium text-xs">{l.label}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-700">
              {l.items.map((i) => <span key={i}>{i}</span>)}
            </div>
            {hits.length > 0 && (
              <div className={`mt-1 text-[11px] font-medium ${l.color === 'red' ? 'text-red-700' : l.color === 'yellow' ? 'text-yellow-800' : 'text-green-700'}`}>
                命中：{hits.join('、')}
              </div>
            )}
          </div>
        );
      })}
      {children && <div className="flex-1 min-w-[16rem] flex items-center">{children}</div>}
    </div>
  );
}
