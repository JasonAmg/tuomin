// src/components/ModelMode.tsx
import { useState } from 'react';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';
import SafetyBanner from './SafetyBanner';
import { addHistoryEntry } from '../history';

const PROMPT = '请将以下文本中的敏感信息（手机号、身份证、姓名、地址、银行卡、邮箱等）进行脱敏，仅做脱敏不要改写其他内容，保留原始结构与格式：\n';
const DEFAULT_EXPORT_NAME = 'model-output.txt';

export default function ModelMode() {
  const [endpoint, setEndpoint] = useState('http://localhost:11434/api/generate');
  const [model, setModel] = useState('qwen2.5:7b');
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const run = async () => {
    setErr('');
    setMsg('');
    const start = Date.now();
    const body = JSON.stringify({ model, prompt: PROMPT + input, stream: false });
    try {
      const res = await invoke<string>('proxy_local', { url: endpoint, body });
      const json = JSON.parse(res);
      setOutput(json.response ?? res);
      // 记录历史（types 记模型名；模型输出无法精确计数处数，count 记 0）
      addHistoryEntry({ mode: 'model', types: [model], count: 0, durationMs: Date.now() - start });
    } catch (e) {
      setErr(String(e));
    }
  };

  const copy = () => {
    if (!output) return;
    navigator.clipboard.writeText(output);
    setMsg('已复制到剪贴板');
  };

  const exportFile = async () => {
    if (!output) {
      setMsg('没有可导出的结果');
      return;
    }
    // @ts-ignore
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = (await save({
      defaultPath: DEFAULT_EXPORT_NAME,
      filters: [{ name: '文本', extensions: ['txt'] }],
    })) as string | null;
    if (!path) {
      setMsg('导出取消');
      return;
    }
    await invoke('write_file', { path, data: Array.from(new TextEncoder().encode(output)) });
    setMsg(`已导出: ${path}`);
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <SafetyBanner text={input} />
      <div className="grid grid-cols-2 gap-4 flex-1 min-h-0">
        <div className="flex flex-col gap-2 min-h-0">
          <span className="text-xs font-medium text-gray-500">原文</span>
          <input className="border rounded p-1 text-sm" placeholder="本地模型端点 (仅 localhost)" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
          <input className="border rounded p-1 text-sm" placeholder="模型名" value={model} onChange={(e) => setModel(e.target.value)} />
          <textarea className="flex-1 border rounded p-2 font-mono text-sm" value={input} onChange={(e) => setInput(e.target.value)} placeholder="粘贴文本…" />
          <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm self-start" onClick={run}>调用本地模型脱敏</button>
          {err && <span className="text-red-600 text-xs">{err}</span>}
        </div>
        <div className="flex flex-col gap-2 min-h-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-500">模型返回结果</span>
            <div className="flex gap-1">
              <button className="border px-2 py-0.5 rounded text-xs disabled:opacity-40" onClick={copy} disabled={!output}>复制结果</button>
              <button className="border px-2 py-0.5 rounded text-xs disabled:opacity-40" onClick={exportFile} disabled={!output}>导出结果</button>
            </div>
          </div>
          <textarea className="flex-1 border rounded p-2 font-mono text-sm bg-gray-50" readOnly value={output} placeholder="模型返回结果…" />
          {msg && <span className="text-xs text-gray-500">{msg}</span>}
        </div>
      </div>
    </div>
  );
}
