// src/components/ModelMode.tsx
import { useState } from 'react';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';

const PROMPT = '请将以下文本中的敏感信息（手机号、身份证、姓名、地址、银行卡、邮箱等）进行脱敏，仅做脱敏不要改写其他内容，保留原始结构与格式：\n';

export default function ModelMode() {
  const [endpoint, setEndpoint] = useState('http://localhost:11434/api/generate');
  const [model, setModel] = useState('qwen2.5:7b');
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [err, setErr] = useState('');

  const run = async () => {
    setErr('');
    const body = JSON.stringify({ model, prompt: PROMPT + input, stream: false });
    try {
      const res = await invoke<string>('proxy_local', { url: endpoint, body });
      const json = JSON.parse(res);
      setOutput(json.response ?? res);
    } catch (e) {
      setErr(String(e));
    }
  };

  return (
    <div className="grid grid-cols-2 gap-4 h-full">
      <div className="flex flex-col gap-2">
        <input className="border rounded p-1 text-sm" placeholder="本地模型端点 (仅 localhost)" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
        <input className="border rounded p-1 text-sm" placeholder="模型名" value={model} onChange={(e) => setModel(e.target.value)} />
        <textarea className="flex-1 border rounded p-2 font-mono text-sm" value={input} onChange={(e) => setInput(e.target.value)} placeholder="粘贴文本…" />
        <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm self-start" onClick={run}>调用本地模型脱敏</button>
        {err && <span className="text-red-600 text-xs">{err}</span>}
      </div>
      <textarea className="border rounded p-2 font-mono text-sm bg-gray-50" readOnly value={output} placeholder="模型返回结果…" />
    </div>
  );
}
