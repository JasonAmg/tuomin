// src/components/TextMode.tsx
import { useState } from 'react';
import { maskText, collectSpans } from '../engine/masker';
import { RULES } from '../engine/rules';
import type { BuiltinType, MaskSpanDetail } from '../engine/types';
import { useAppConfig } from '../context/AppConfigContext';
import { addHistoryEntry } from '../history';
import RuleManager from './RuleManager';
import DetectPreview from './DetectPreview';
import DiffView from './DiffView';
import SafetyBanner from './SafetyBanner';

const EXAMPLE = '客户张三 手机13812345678 身份证11010119900307601X 邮箱alice@example.com 银行卡6222021234567890123 地址北京市海淀区中关村大街1号';

export default function TextMode() {
  const { selectedTypes, setSelectedTypes, mode, setMode, customRules, setCustomRules } = useAppConfig();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [count, setCount] = useState(0);
  const [detectSpans, setDetectSpans] = useState<MaskSpanDetail[] | null>(null);
  const [showDiff, setShowDiff] = useState(false);

  const run = () => {
    const start = Date.now();
    const res = maskText(input, { types: selectedTypes, mode, custom: customRules });
    setOutput(res.text);
    setCount(res.count);
    setShowDiff(false);
    // 记录历史（仅元数据，不含内容）
    addHistoryEntry({ mode: 'text', types: selectedTypes, count: res.count, durationMs: Date.now() - start });
  };

  const detect = () => {
    // 仅扫描不修改：不写入输出区
    const spans = collectSpans(input, { types: selectedTypes, mode, custom: customRules });
    setDetectSpans(spans);
  };

  const compare = () => {
    // 用当前输入重新脱敏，保证原文 vs 结果一致
    const res = maskText(input, { types: selectedTypes, mode, custom: customRules });
    setOutput(res.text);
    setCount(res.count);
    setShowDiff(true);
  };

  const clearAll = () => {
    if (window.confirm('确定清空输入与结果？')) {
      setInput('');
      setOutput('');
      setCount(0);
      setDetectSpans(null);
      setShowDiff(false);
    }
  };

  const toggle = (t: BuiltinType) =>
    setSelectedTypes(selectedTypes.includes(t) ? selectedTypes.filter((x) => x !== t) : [...selectedTypes, t]);

  const copy = () => navigator.clipboard.writeText(output);

  return (
    <div className="flex flex-col gap-3 h-full">
      <SafetyBanner text={input} />
      <div className="grid grid-cols-2 gap-4 flex-1 min-h-0">
        <div className="flex flex-col gap-2 min-h-0">
          <textarea
            className="flex-1 border rounded p-2 font-mono text-sm"
            placeholder="粘贴需要脱敏的文本…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <div className="flex flex-wrap gap-1">
            {RULES.map((r) => (
              <label key={r.type} className="text-xs border rounded px-2 py-1 cursor-pointer">
                <input type="checkbox" checked={selectedTypes.includes(r.type)} onChange={() => toggle(r.type)} className="mr-1" />
                {r.label}
              </label>
            ))}
          </div>
          <div className="flex gap-2 items-center text-sm">
            <span>方式:</span>
            <label><input type="radio" name="mode" checked={mode === 'mask'} onChange={() => setMode('mask')} /> 掩码</label>
            <label><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 替换</label>
          </div>
          <div className="flex gap-2">
            <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm" onClick={run}>脱敏</button>
            <button className="border px-3 py-1 rounded text-sm" onClick={detect}>检测</button>
            <button className="border px-3 py-1 rounded text-sm" onClick={compare}>对比</button>
            <button className="border px-3 py-1 rounded text-sm" onClick={() => { setInput(EXAMPLE); }}>示例</button>
            <button className="border px-3 py-1 rounded text-sm" onClick={clearAll}>清空</button>
          </div>
          <RuleManager rules={customRules} onChange={setCustomRules} />
        </div>
        <div className="flex flex-col gap-2 min-h-0">
          <textarea className="flex-1 border rounded p-2 font-mono text-sm bg-gray-50" readOnly value={output} placeholder="脱敏结果…" />
          <div className="flex justify-between items-center text-sm">
            <span>替换 {count} 处</span>
            <button className="border px-3 py-1 rounded" onClick={copy}>复制结果</button>
          </div>
          {detectSpans !== null && <DetectPreview text={input} spans={detectSpans} />}
          {showDiff && <DiffView before={input} after={output} />}
        </div>
      </div>
    </div>
  );
}
