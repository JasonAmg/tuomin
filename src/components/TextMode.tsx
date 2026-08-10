// src/components/TextMode.tsx
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { maskText, collectSpans } from '../engine/masker';
import { resolveActiveRules } from '../engine/libraryManager';
import { classifyText, EMPTY_RISK, type RiskState } from '../engine/dataRisk';
import { ocrImage } from '../engine/ocr';
import { buildMaskedImage, type MaskedImage } from '../engine/imageMask';
import { useAppConfig } from '../context/AppConfigContext';
import { addHistoryEntry } from '../history';
import { detokenize, DEFAULT_TOKEN_KEY } from '../engine/tokenize';
import DetectPreview from './DetectPreview';
import SafetyBanner from './SafetyBanner';
import RedConfirmModal from './RedConfirmModal';

const EXAMPLE = '客户张三 手机13812345678 身份证11010119900307601X 邮箱alice@example.com 银行卡6222021234567890123 地址北京市海淀区中关村大街1号';

/** 输入防抖时长（毫秒） */
const LIVE_DEBOUNCE_MS = 300;

export default function TextMode() {
  const { activeLibraries, mode, setMode, liveRisk, setLiveRisk, tokenKey } = useAppConfig();
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [count, setCount] = useState(0);
  const [detectSpans, setDetectSpans] = useState<ReturnType<typeof collectSpans> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [masked, setMasked] = useState<MaskedImage | null>(null);
  const [maskAllText, setMaskAllText] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  /** 红灯弹层是否打开 */
  const [redModalOpen, setRedModalOpen] = useState(false);
  /** 红灯强制脱敏确认弹层 */
  const [redConfirmOpen, setRedConfirmOpen] = useState(false);
  /** 是否已完成检测（检测 → 脱敏流程） */
  const [detected, setDetected] = useState(false);
  /** 脱敏前的原文快照，用于还原 */
  const originalInputRef = useRef('');
  const lastOcrText = useRef('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 记录上一次判定等级，用于检测「首次进入红灯」时弹窗 */
  const prevLevelRef = useRef<RiskState['level']>('green');

  // 激活库 → 编译后的规则集（使用用户配置的 tokenKey，保证脱敏/还原一致性）
  const resolvedRules = useMemo(() => resolveActiveRules(activeLibraries, tokenKey), [activeLibraries, tokenKey]);

  // 卸载或替换打码图时释放 Object URL，避免内存泄漏
  useEffect(() => () => { if (masked) URL.revokeObjectURL(masked.url); }, [masked]);

  /** 实际执行脱敏（红灯确认后或黄绿灯直接调用） */
  const doRun = () => {
    if (!detected) return;
    const start = Date.now();
    originalInputRef.current = input;
    const res = maskText(input, { rules: resolvedRules, mode });
    setOutput(res.text);
    setCount(res.count);
    addHistoryEntry({ mode: 'text', types: activeLibraries, count: res.count, durationMs: Date.now() - start });
  };

  const run = () => {
    if (!detected) return;
    // 红灯不再硬阻止，改为弹确认框，用户确认后强制脱敏
    if (liveRisk.level === 'red') {
      setRedConfirmOpen(true);
      return;
    }
    doRun();
  };

  const detect = () => {
    if (!input.trim()) return;
    const spans = collectSpans(input, { rules: resolvedRules, mode });
    setDetectSpans(spans);
    const state = classifyText(input, spans, resolvedRules);
    setLiveRisk(state);
    setDetected(true);
    if (state.level === 'red' && prevLevelRef.current !== 'red') {
      setRedModalOpen(true);
    }
    prevLevelRef.current = state.level;
  };

  const doClear = () => {
    setInput('');
    setOutput('');
    setCount(0);
    setDetectSpans(null);
    setMsg('');
    setDetected(false);
    originalInputRef.current = '';
    if (masked) { URL.revokeObjectURL(masked.url); setMasked(null); }
    lastOcrText.current = '';
    // 重置实时风险为绿灯
    setLiveRisk(EMPTY_RISK);
    prevLevelRef.current = 'green';
    setRedModalOpen(false);
    setRedConfirmOpen(false);
  };

  /** 实时红黄绿灯判定：仅更新 liveRisk 供顶部指示灯显示，不弹窗。红灯弹窗仅在手动点击「检测」时触发 */
  const classifyLive = (text: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const spans = collectSpans(text, { rules: resolvedRules, mode });
      const state = classifyText(text, spans, resolvedRules);
      setLiveRisk(state);
      // 注意：此处不触发红灯弹窗，弹窗仅在 detect() 中手动触发
    }, LIVE_DEBOUNCE_MS);
  };

  const copy = () => navigator.clipboard.writeText(output);

  // 仅当粘贴的是图片时才拦截：读取剪贴板图片 → OCR → 填入并脱敏 + 生成打码图。
  // 纯文本粘贴照常由 textarea 默认行为处理，避免误伤。
  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgItem = Array.from(items).find((it) => it.kind === 'file' && it.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    await pasteImage(file);
  };

  const pasteImage = async (file: File) => {
    setBusy(true);
    setMsg('正在识别图片文字…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ocr = await ocrImage(bytes);
      if (!ocr.text || ocr.text.trim() === '') {
        setMsg('图片未识别到文字');
        setBusy(false);
        return;
      }
      lastOcrText.current = ocr.text;
      setInput(ocr.text);
      setOutput('');
      setCount(0);
      // OCR 后只填充文本 + 触发检测，但不自动脱敏
      // 必须用户手动点击「检测」→「脱敏」
      setDetected(false);
      setDetectSpans(null);
      classifyLive(ocr.text);
      setMsg(`已从粘贴图片识别 ${ocr.words.length} 个文字区域，请点击「检测」后脱敏`);
      // 同时生成打码图（覆盖敏感区域），供直接下载
      try {
        if (masked) URL.revokeObjectURL(masked.url);
        const m = await buildMaskedImage(bytes, ocr.words, { rules: resolvedRules, mode }, maskAllText);
        setMasked(m);
      } catch (err) {
        console.warn('打码图生成失败', err);
      }
    } catch (err) {
      console.error('粘贴图片识别失败', err);
      setMsg(`图片识别失败：${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // 手动编辑输入框时，旧的打码图已与文字不一致，主动失效
  // 输入变化时重置为绿灯，检测需手动点击「检测」按钮才触发红黄绿灯判定
  const onInputChange = (v: string) => {
    setInput(v);
    setDetected(false);
    setOutput('');
    setCount(0);
    // 注意：不清空 originalInputRef — 保持原文引用直到用户手动清空
    if (v !== lastOcrText.current && masked) {
      URL.revokeObjectURL(masked.url);
      setMasked(null);
    }
    // 清空时立即重置为绿灯
    if (v.trim() === '') {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setLiveRisk(EMPTY_RISK);
      prevLevelRef.current = 'green';
      setRedModalOpen(false);
      originalInputRef.current = '';
    } else {
      // 有输入时：清空旧检测结果，重置为绿灯，等待手动点击检测
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setLiveRisk(EMPTY_RISK);
      prevLevelRef.current = 'green';
    }
    setDetectSpans(null);
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <SafetyBanner />
      <div className="grid grid-cols-2 gap-4 flex-1 min-h-0">
        <div className="flex flex-col gap-2 min-h-0">
          <textarea
            className="flex-1 border rounded p-2 font-mono text-sm"
            placeholder="粘贴需要脱敏的文本…（也可直接 Ctrl+V 粘贴截图，自动识别文字并脱敏）"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onPaste={handlePaste}
          />
          <div className="text-xs text-gray-500">
            提示：直接把截图粘贴进来即可，免截图保存再上传
          </div>
          <div className="flex gap-2 items-center text-sm flex-wrap">
            <span>方式:</span>
            <label><input type="radio" name="mode" checked={mode === 'mask'} onChange={() => setMode('mask')} /> 掩码</label>
            <label><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 替换</label>
            {mode === 'replace' && (
              <span className="text-gray-400 text-xs">替换使用固定算法（保留格式、可逆）</span>
            )}
          </div>
          <div className="flex gap-2 items-center text-xs text-gray-600">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={maskAllText} onChange={(e) => setMaskAllText(e.target.checked)} />
              图片全部文字打码（不认识的英文也遮挡）
            </label>
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <button
              className={`${liveRisk.level === 'red' ? 'bg-red-600' : 'bg-blue-600'} text-white px-3 py-1 rounded text-sm ${!detected ? 'opacity-40 cursor-not-allowed' : ''}`}
              onClick={run}
              disabled={busy || !detected}
              title={!detected ? '请先点击「检测」' : liveRisk.level === 'red' ? '红灯数据：点击强制脱敏（需确认）' : ''}
            >
              {liveRisk.level === 'red' ? '强制脱敏' : '脱敏'}
            </button>
            <button
              className="border px-3 py-1 rounded text-sm"
              onClick={detect}
              disabled={busy}
            >
              检测
            </button>
            <button
              className="border px-3 py-1 rounded text-sm"
              onClick={() => onInputChange(EXAMPLE)}
              disabled={busy}
            >
              示例
            </button>
            <button
              className="border px-3 py-1 rounded text-sm text-green-700 border-green-300 hover:bg-green-50"
              onClick={() => {
                if (!input && !originalInputRef.current) {
                  setMsg('无内容可还原');
                  return;
                }
                if (originalInputRef.current) {
                  // 优先从保存的原文恢复
                  setInput(originalInputRef.current);
                  setOutput('');
                  setCount(0);
                  setDetectSpans(null);
                  setDetected(false);
                  setLiveRisk(EMPTY_RISK);
                  prevLevelRef.current = 'green';
                  originalInputRef.current = '';
                  setMsg('已还原为原文');
                } else {
                  // 原文已丢失，尝试 detokenize 回退（适用于替换模式下的可逆密文）
                  const effectiveKey = tokenKey?.trim() || DEFAULT_TOKEN_KEY;
                  try {
                    const restored = detokenize(input, effectiveKey);
                    if (restored !== input) {
                      setInput(restored);
                      setMsg('已通过可逆算法还原');
                    } else {
                      setMsg('无法还原：当前内容非可逆密文');
                    }
                  } catch {
                    setMsg('还原失败');
                  }
                }
              }}
              title="将脱敏结果还原为原文"
            >
              还原
            </button>
            {confirmClear ? (
              <div className="flex items-center gap-1 text-xs">
                <span className="text-red-600">确定清空？</span>
                <button
                  className="border border-red-500 text-red-600 px-2 py-0.5 rounded"
                  onClick={() => { doClear(); setConfirmClear(false); }}
                >
                  是
                </button>
                <button
                  className="border px-2 py-0.5 rounded text-gray-500"
                  onClick={() => setConfirmClear(false)}
                >
                  否
                </button>
              </div>
            ) : (
              <button className="border px-3 py-1 rounded text-sm" onClick={() => setConfirmClear(true)}>清空</button>
            )}
          </div>
          {busy && <div className="text-xs text-blue-600">识别中…</div>}
          {msg && <div className="text-xs text-gray-600">{msg}</div>}
        </div>
        <div className="flex flex-col gap-2 min-h-0">
          <textarea className="flex-1 border rounded p-2 font-mono text-sm bg-gray-50" readOnly value={output} placeholder="脱敏结果…" />
          <div className="flex justify-between items-center text-sm">
            <span>替换 {count} 处</span>
            <button className="border px-3 py-1 rounded" onClick={copy}>复制结果</button>
          </div>
          {masked && (
            <div className="border rounded p-2 flex flex-col gap-1">
              <div className="text-xs text-gray-600">打码图预览（{masked.hitCount} 处敏感区域已遮挡）</div>
              <img src={masked.url} alt="打码图" className="max-h-40 object-contain border rounded bg-white" />
              <a className="text-blue-600 text-xs underline self-start" href={masked.url} download="masked.png">下载打码图</a>
            </div>
          )}
          {detectSpans !== null && <DetectPreview text={input} spans={detectSpans} riskLevel={liveRisk.level} />}
        </div>
      </div>
      {/* 红灯警示弹层：检测到红灯时提示（可点击强制脱敏） */}
      {redModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="bg-white border-2 border-red-500 rounded-lg shadow-xl p-6 max-w-md w-full">
            <div className="flex items-center gap-2 text-red-600 font-bold text-lg mb-3">
              <span>⛔</span>
              <span>红灯数据警示</span>
              <span className="ml-auto text-xs font-normal text-orange-600 bg-orange-50 border border-orange-300 rounded px-1.5 py-0.5">测试版</span>
            </div>
            <p className="text-gray-800 mb-4 leading-relaxed text-sm">
              检测到红灯数据：
              {(() => {
                const hits = liveRisk.red.hits;
                const MAX = 6;
                const shown = hits.slice(0, MAX).join('、');
                const extra = hits.length > MAX ? ` 等 ${hits.length} 项` : '';
                return `${shown}${extra}。`;
              })()}
              <br />
              <span className="text-gray-600">这些数据风险等级高，不建议输入公网AI。本工具提供「强制掩码与替换」能力，点击「强制脱敏」需确认后执行。</span>
            </p>
            <div className="flex justify-end">
              <button
                className="bg-red-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-red-700"
                onClick={() => setRedModalOpen(false)}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 红灯强制脱敏确认弹层 */}
      {redConfirmOpen && (
        <RedConfirmModal
          hits={liveRisk.red.hits}
          actionLabel="脱敏"
          onConfirm={() => { setRedConfirmOpen(false); doRun(); }}
          onCancel={() => setRedConfirmOpen(false)}
        />
      )}
    </div>
  );
}
