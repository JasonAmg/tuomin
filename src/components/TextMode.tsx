// src/components/TextMode.tsx
import { useState } from 'react';
import { maskText } from '../engine/masker';
import { RULES } from '../engine/rules';
import type { BuiltinType, MaskMode } from '../engine/types';

const EXAMPLE = '客户张三 手机13812345678 身份证11010119900307601X 邮箱alice@example.com 银行卡6222021234567890123 地址北京市海淀区中关村大街1号';

export default function TextMode() {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [count, setCount] = useState(0);
  const [selected, setSelected] = useState<BuiltinType[]>(['phone', 'idcard', 'email']);
  const [mode, setMode] = useState<MaskMode>('mask');

  const run = () => {
    const res = maskText(input, { types: selected, mode, custom: [] });
    setOutput(res.text);
    setCount(res.count);
  };

  const toggle = (t: BuiltinType) =>
    setSelected((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));

  const copy = () => navigator.clipboard.writeText(output);

  return (
    <div className="grid grid-cols-2 gap-4 h-full">
      <div className="flex flex-col gap-2">
        <textarea
          className="flex-1 border rounded p-2 font-mono text-sm"
          placeholder="粘贴需要脱敏的文本…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className="flex flex-wrap gap-1">
          {RULES.map((r) => (
            <label key={r.type} className="text-xs border rounded px-2 py-1 cursor-pointer">
              <input type="checkbox" checked={selected.includes(r.type)} onChange={() => toggle(r.type)} className="mr-1" />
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
          <button className="border px-3 py-1 rounded text-sm" onClick={() => { setInput(EXAMPLE); }}>示例</button>
          <button className="border px-3 py-1 rounded text-sm" onClick={() => { setInput(''); setOutput(''); setCount(0); }}>清空</button>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <textarea className="flex-1 border rounded p-2 font-mono text-sm bg-gray-50" readOnly value={output} placeholder="脱敏结果…" />
        <div className="flex justify-between items-center text-sm">
          <span>替换 {count} 处</span>
          <button className="border px-3 py-1 rounded" onClick={copy}>复制结果</button>
        </div>
      </div>
    </div>
  );
}
