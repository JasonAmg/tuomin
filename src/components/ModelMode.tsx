// src/components/ModelMode.tsx
import { useMemo, useState } from 'react';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';
import SafetyBanner from './SafetyBanner';
import RedConfirmModal from './RedConfirmModal';
import { addHistoryEntry } from '../history';
import { collectSpans } from '../engine/masker';
import { resolveActiveRules } from '../engine/libraryManager';
import { classifyText, EMPTY_RISK } from '../engine/dataRisk';
import { useAppConfig } from '../context/AppConfigContext';

// 模型脱敏提示词：与文本/文件脱敏规则库保持一致，覆盖通用规则库全部敏感类型，
// 明确仅替换敏感片段、保留结构格式、不改写其他内容。
const PROMPT = `你是一名数据脱敏助手。请仅识别并替换下列敏感信息类型，保留原始文本结构、格式、段落、标点与非敏感内容，不得改写、扩展、总结或添加解释。

需要脱敏的类型（与本地脱敏规则库一致）：
- 身份证号
- 银行卡号
- 手机号
- 固定电话
- 车牌号
- 地址
- QQ/微信账号
- 邮箱
- IP 地址
- 金额
- 组织/机构名称（含公司、集团、银行、学校、研究院等）
- 姓名（含联系人、员工、负责人等上下文中的姓名）
- SQL 连接串/密码/token/secret
- 统一社会信用代码/税号
- 订单号/物流单号/客户编码
- 合同编号/项目编号
- 护照号
- 营业执照号/注册号
- 短信验证码
- 经纬度
- 职位/职务/职称
- 部门/科室
- 工号/员工编号
- 公司名称（含“公司名称：”等前缀引导的值）

脱敏要求：
1. 仅替换上述敏感类型的具体值，其他文字保持原样。
2. 替换方式参考：身份证/银行卡/手机号/邮箱等保留部分特征并做掩码（如 138****5678、alice****@example.com、110101********601X）；姓名替换为“某先生/某女士/某员工”等占位；公司名称替换为“某有限公司”等占位；地址替换为“某省某市某街道”。
3. 禁止修改非敏感文本、禁止改变段落顺序、禁止添加额外说明。
4. 直接输出脱敏后的文本，不要输出任何解释、JSON 或 Markdown 代码块。

待脱敏文本：\n`;
const DEFAULT_EXPORT_NAME = 'model-output.txt';

/** 根据 endpoint 判断 API 类型，构建对应的请求体和解析逻辑 */
type ApiType = 'ollama' | 'openai' | 'llamacpp';

function detectApiType(endpoint: string): ApiType {
  const u = endpoint.toLowerCase();
  // OpenAI 兼容接口（优先检查，因为 /v1/chat/completions 也包含 /completion 子串）
  if (u.includes('/v1/chat/completions') || u.includes('/chat/completions')) {
    return 'openai';
  }
  // llama.cpp 的 /completion 接口
  if (u.includes('/completion') && !u.includes('chat/completions')) {
    return 'llamacpp';
  }
  // Ollama 默认
  return 'ollama';
}

function buildRequest(apiType: ApiType, model: string, prompt: string, input: string): string {
  const fullPrompt = prompt + input;
  switch (apiType) {
    case 'openai':
      return JSON.stringify({
        model,
        messages: [{ role: 'user', content: fullPrompt }],
        stream: false,
      });
    case 'llamacpp':
      return JSON.stringify({
        prompt: fullPrompt,
        n_predict: 512,
        stream: false,
      });
    default: // ollama
      return JSON.stringify({ model, prompt: fullPrompt, stream: false });
  }
}

function parseResponse(apiType: ApiType, json: any): string {
  // 检查是否为错误响应
  if (json.error) {
    return `⚠ 模型错误: ${typeof json.error === 'string' ? json.error : JSON.stringify(json.error)}`;
  }
  switch (apiType) {
    case 'openai':
      // OpenAI 兼容格式: { choices: [{ message: { content: '...' } }] }
      // 也兼容增量格式 { choices: [{ delta: { content: '...' } }] }
      return json.choices?.[0]?.message?.content
        ?? json.choices?.[0]?.delta?.content
        ?? json.choices?.[0]?.text
        ?? json.content
        ?? JSON.stringify(json, null, 2);
    case 'llamacpp':
      // llama.cpp: { content: '...' }
      return json.content ?? json.response ?? JSON.stringify(json, null, 2);
    default: // ollama
      return json.response ?? json.content ?? JSON.stringify(json, null, 2);
  }
}

export default function ModelMode() {
  const { activeLibraries, mode, liveRisk, setLiveRisk } = useAppConfig();
  const resolvedRules = useMemo(() => resolveActiveRules(activeLibraries), [activeLibraries]);
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:1234/v1/chat/completions');
  const [model, setModel] = useState('prism-ml/bonsai-27b');
  const [apiType, setApiType] = useState<'auto' | ApiType>('auto');
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [detected, setDetected] = useState(false);
  /** 红灯强制调用确认弹层 */
  const [redConfirmOpen, setRedConfirmOpen] = useState(false);

  // 自动检测当前 endpoint 对应的 API 类型
  const autoDetected: ApiType = detectApiType(endpoint.trim());

  const detect = () => {
    if (!input.trim()) return;
    const spans = collectSpans(input, { rules: resolvedRules, mode });
    const state = classifyText(input, spans, resolvedRules);
    setLiveRisk(state);
    setDetected(true);
    if (state.level === 'red') {
      setMsg('检测到红灯数据，强制调用需确认（测试版）');
    } else if (state.level === 'yellow') {
      setMsg('检测到黄灯数据，可安全调用');
    } else {
      setMsg('检测通过，可安全调用');
    }
  };

  /** 实际执行模型调用（红灯确认后或黄绿灯直接调用） */
  const doRun = async () => {
    if (!detected) return;
    setErr('');
    setMsg('');
    setOutput('');
    const start = Date.now();
    if (!endpoint.trim()) {
      setErr('请填写本地模型端点');
      return;
    }
    const effectiveEndpoint = endpoint.trim();
    // 如果用户手动选择的类型与 endpoint 不匹配，强制使用自动检测
    let effectiveApiType: ApiType;
    if (apiType === 'auto') {
      effectiveApiType = autoDetected;
    } else {
      // 手动选择，但检查是否合理
      if (autoDetected === 'openai' && apiType !== 'openai') {
        effectiveApiType = 'openai';
        setMsg(`endpoint 含 /chat/completions，已强制使用 OpenAI 兼容格式（你选的是 ${apiType}）`);
      } else if (autoDetected === 'ollama' && apiType !== 'ollama' && !endpoint.includes('/completion')) {
        effectiveApiType = 'ollama';
        setMsg(`endpoint 不含特殊路径，已强制使用 Ollama 格式（你选的是 ${apiType}）`);
      } else {
        effectiveApiType = apiType;
      }
    }
    const body = buildRequest(effectiveApiType, model, PROMPT, input);
    console.log('[模型脱敏] API类型:', effectiveApiType);
    console.log('[模型脱敏] URL:', effectiveEndpoint);
    console.log('[模型脱敏] 请求体:', body);
    try {
      const res = await invoke<string>('proxy_local', { url: effectiveEndpoint, body });
      console.log('[模型脱敏] 原始响应:', res);
      let resultText: string;
      try {
        const json = JSON.parse(res);
        console.log('[模型脱敏] 解析后:', json);
        resultText = parseResponse(effectiveApiType, json);
      } catch {
        // 非 JSON 响应，直接显示
        resultText = res;
      }
      setOutput(resultText);
      const elapsed = Date.now() - start;
      if (resultText.startsWith('⚠ 模型错误')) {
        setErr(resultText);
      } else {
        setMsg(`已调用 ${effectiveApiType} API，耗时 ${elapsed}ms`);
      }
      addHistoryEntry({ mode: 'model', types: [model], count: 0, durationMs: elapsed });
    } catch (e) {
      setErr(String(e));
    }
  };

  const run = async () => {
    if (!detected) {
      setMsg('请先点击「检测」');
      return;
    }
    // 红灯不再硬阻止，改为弹确认框，用户确认后强制调用
    if (liveRisk.level === 'red') {
      setRedConfirmOpen(true);
      return;
    }
    await doRun();
  };

  const onInputChange = (v: string) => {
    setInput(v);
    setDetected(false);
    setOutput('');
    // 输入变化时重置为绿灯，检测需手动点击「检测」按钮
    setLiveRisk(EMPTY_RISK);
    setRedConfirmOpen(false);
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
      <SafetyBanner />
      <div className="grid grid-cols-2 gap-4 flex-1 min-h-0">
        <div className="flex flex-col gap-2 min-h-0">
          <span className="text-xs font-medium text-gray-500">原文</span>
          <input className="border rounded p-1 text-sm" placeholder="本地模型端点 (完整 URL)" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
          <div className="flex gap-1 flex-wrap text-xs text-gray-500">
            <span>常用端点:</span>
            <button className="text-blue-600 underline" onClick={() => { setEndpoint('http://127.0.0.1:1234/v1/chat/completions'); setApiType('auto'); }}>LM Studio</button>
            <button className="text-blue-600 underline" onClick={() => { setEndpoint('http://localhost:11434/api/generate'); setApiType('auto'); }}>Ollama</button>
            <button className="text-blue-600 underline" onClick={() => { setEndpoint('http://localhost:8080/completion'); setApiType('auto'); }}>llama.cpp</button>
          </div>
          <div className="flex gap-2 items-center text-xs">
            <label className="text-gray-500">API 类型:</label>
            <select
              className="border rounded p-0.5 text-sm"
              value={apiType}
              onChange={(e) => setApiType(e.target.value as any)}
            >
              <option value="auto">自动检测</option>
              <option value="ollama" disabled={autoDetected !== 'ollama'}>Ollama (/api/generate){autoDetected === 'ollama' ? ' ✓' : ''}</option>
              <option value="openai" disabled={autoDetected !== 'openai'}>OpenAI 兼容 (/v1/chat/completions){autoDetected === 'openai' ? ' ✓' : ''}</option>
              <option value="llamacpp" disabled={autoDetected !== 'llamacpp'}>llama.cpp (/completion){autoDetected === 'llamacpp' ? ' ✓' : ''}</option>
            </select>
            {apiType !== 'auto' && apiType !== autoDetected && (
              <span className="text-red-500">⚠ 与 endpoint 不匹配，已自动纠正</span>
            )}
          </div>
          <input className="border rounded p-1 text-sm" placeholder="模型名 (Ollama 填 tag，LM Studio 填任意值)" value={model} onChange={(e) => setModel(e.target.value)} />
          <textarea className="flex-1 border rounded p-2 font-mono text-sm" value={input} onChange={(e) => onInputChange(e.target.value)} placeholder="粘贴文本…" />
          <div className="flex gap-2 items-center">
            <button
              className={`${liveRisk.level === 'red' ? 'bg-red-600' : 'bg-blue-600'} text-white px-3 py-1 rounded text-sm ${!detected ? 'opacity-40 cursor-not-allowed' : ''}`}
              onClick={run}
              disabled={!detected}
              title={!detected ? '请先点击「检测」' : liveRisk.level === 'red' ? '红灯数据：点击强制调用（需确认）' : ''}
            >
              {liveRisk.level === 'red' ? '强制调用本地模型' : '调用本地模型脱敏'}
            </button>
            <button
              className="border px-3 py-1 rounded text-sm"
              onClick={detect}
              disabled={!input.trim()}
            >
              检测
            </button>
            {apiType === 'auto' && (
              <span className="text-xs text-gray-500">
                自动检测: <b className="text-blue-600">{detectApiType(endpoint)}</b>
              </span>
            )}
          </div>
          {err && <span className="text-red-600 text-xs">{err}</span>}
          {msg && <span className="text-xs text-gray-500">{msg}</span>}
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
        </div>
      </div>
      {/* 红灯强制调用确认弹层 */}
      {redConfirmOpen && (
        <RedConfirmModal
          hits={liveRisk.red.hits}
          actionLabel="调用"
          onConfirm={() => { setRedConfirmOpen(false); void doRun(); }}
          onCancel={() => setRedConfirmOpen(false)}
        />
      )}
    </div>
  );
}