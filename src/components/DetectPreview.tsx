// src/components/DetectPreview.tsx
// 检测结果高亮预览：按类型着色 spans，图例展示各类型命中数。
import type { ReactNode } from 'react';
import type { MaskSpanDetail, RiskLevel } from '../engine/types';

interface DetectPreviewProps {
  text: string;
  spans: MaskSpanDetail[];
  riskLevel?: RiskLevel;
}

/** 各类型高亮配色（内置类型 + custom） */
const TYPE_COLORS: Record<string, string> = {
  phone: 'bg-blue-200',
  idcard: 'bg-purple-200',
  bankcard: 'bg-indigo-200',
  email: 'bg-teal-200',
  name: 'bg-pink-200',
  address: 'bg-orange-200',
  ip: 'bg-cyan-200',
  plate: 'bg-lime-200',
  im: 'bg-amber-200',
  amount: 'bg-red-200',
  custom: 'bg-yellow-200',
};

/** 按 spans 切分原文并渲染为高亮片段（spans 已按 start 升序、无重叠） */
function renderHighlighted(text: string, spans: MaskSpanDetail[]): ReactNode {
  if (spans.length === 0) {
    return <div className="text-gray-400">未检测到敏感信息</div>;
  }
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      parts.push(text.slice(cursor, span.start));
    }
    parts.push(
      <mark key={span.start} className={`${TYPE_COLORS[span.type] ?? 'bg-gray-200'} px-0.5 rounded`}>
        {text.slice(span.start, span.end)}
      </mark>,
    );
    cursor = span.end;
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return <div className="whitespace-pre-wrap font-mono text-sm leading-6">{parts}</div>;
}

export default function DetectPreview({ text, spans }: DetectPreviewProps) {
  // 按 type 聚合命中数（label 取首个 span 的中文标签）
  const counts = new Map<string, { label: string; count: number }>();
  for (const span of spans) {
    const entry = counts.get(span.type);
    if (entry) {
      entry.count += 1;
    } else {
      counts.set(span.type, { label: span.label, count: 1 });
    }
  }
  const legend = Array.from(counts.entries()).map(([type, { label, count }]) => ({ type, label, count }));

  return (
    <div className="border rounded p-2 flex flex-col gap-2 bg-white">
      <div className="text-xs font-medium text-gray-600">检测结果（共 {spans.length} 处命中）</div>
      <div className="flex flex-wrap gap-2">
        {legend.map(({ type, label, count }) => (
          <span key={type} className="flex items-center gap-1 text-xs border rounded px-1.5 py-0.5 bg-gray-50">
            <span className={`inline-block w-3 h-3 rounded ${TYPE_COLORS[type] ?? 'bg-gray-300'}`} />
            {label} × {count}
          </span>
        ))}
      </div>
      {renderHighlighted(text, spans)}
    </div>
  );
}
