// src/components/FileMode.tsx
// 文件模式（P0-2 重构）：
// - 表格：TableFile 全量数据模型（多 Sheet / 多文件批量），列识别 guessColModes + colConfigs[path] 记忆，
//   全量行 maskTable 导出（xlsx/csv），覆盖确认 file_exists + ask；
// - 文本/代码：decodeBytes 编码回退 + 大文件分块 maskLargeFile + 进度条；
// - 图片：OCR 分支；
// - 拖拽：Tauri onDragDropEvent（HTML5 preventDefault 兜底阻止浏览器打开文件）；
// - 类型/自定义规则统一来自 AppConfigContext（selectedTypes / customRules），不再用局部 TYPES 常量。
import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
// @ts-ignore
import { open, save, ask } from '@tauri-apps/plugin-dialog';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';
// @ts-ignore
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { maskText, collectSpans, type MaskOptions } from '../engine/masker';
import { resolveActiveRules } from '../engine/libraryManager';
import { ocrImage } from '../engine/ocr';
import { guessColModes, maskTable, fullMask, buildOutputName, detectHeaderRow, tableHeaders, type TableFile } from '../tableUtils';
import { tokenize, DEFAULT_TOKEN_KEY } from '../engine/tokenize';
import { maskImageRegions } from '../engine/imageMask';
import { isMetaFile, stripDocumentMetadata } from '../engine/officeMeta';
import { isOfficeContentDoc, processDocx, processPptx } from '../engine/officeContent';
import { useAppConfig } from '../context/AppConfigContext';
import { addLogEntry } from '../activityLog';
import { addHistoryEntry } from '../history';
import SafetyBanner from './SafetyBanner';
import RedConfirmModal from './RedConfirmModal';
import { classifyText, EMPTY_RISK, type RiskState } from '../engine/dataRisk';
import type { ColMode, MaskSpanDetail } from '../engine/types';

type ExportFormat = 'xlsx' | 'csv';

const TEXT_EXT = ['txt', 'sql', 'py', 'js', 'ts', 'json', 'log', 'xml', 'yaml'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'bmp'];
const TABLE_EXT = ['csv', 'xlsx', 'xls'];
const DOC_EXT = ['doc', 'docx', 'ppt', 'pptx', 'pdf'];
const CHUNK_SIZE = 50 * 1024 * 1024; // 50MB
const PREVIEW_LIMIT = 11; // 预览前 10 行数据（不含表头）

/** 预览单元格（脱敏前/后 + 命中明细） */
interface PreviewCell {
  original: string;
  masked: string;
  spans: MaskSpanDetail[];
}

function decodeBytes(buf: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch {
      return new TextDecoder().decode(buf);
    }
  }
}

function extOf(p: string): string {
  return p.split('.').pop()?.toLowerCase() ?? '';
}

function shortName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

export default function FileMode() {
  const { activeLibraries, mode, colConfigs, setColConfigsFor, colRules, setColRule, setLiveRisk } = useAppConfig();
  // 激活库 → 编译后的规则集（文本/图片/大文件即时处理用固定算法；表格预览与导出按导出密钥）
  const resolvedRules = useMemo(() => resolveActiveRules(activeLibraries), [activeLibraries]);
  const [files, setFiles] = useState<TableFile[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('xlsx');
  const [msg, setMsg] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  // 文档（Word/PPT/PDF）处理结果，用于在界面内展示预览/输出路径
  const [docResults, setDocResults] = useState<{ in: string; out: string; type: 'content' | 'meta' }[]>([]);
  // 导出密钥（可选）：导出时用此密钥做可逆替换，日后用同一密钥还原；留空使用内置固定算法
  const [exportKey, setExportKey] = useState('');
  /** 是否已完成检测 */
  const [detected, setDetected] = useState(false);
  /** 文件检测的风险状态摘要 */
  const [fileRiskState, setFileRiskState] = useState<RiskState>(EMPTY_RISK);
  /** 检测到的文件级风险详情：path → RiskState */
  const fileRiskMapRef = useRef<Map<string, RiskState>>(new Map());
  /** 红灯强制导出确认弹层 */
  const [redConfirmOpen, setRedConfirmOpen] = useState(false);

  const active = files[activeIdx] ?? null;
  const activeColModes = useMemo<Record<number, ColMode>>(() => {
    if (!active) return {};
    return colConfigs[active.path] ?? {};
  }, [active, colConfigs]);
  const activeHeaders = useMemo(() => (active ? tableHeaders(active) : []), [active]);
  const activeHints = useMemo<Record<number, string>>(() => {
    if (!active) return {};
    return guessColModes(activeHeaders, active.rows.slice(active.headerRowIndex + 1), colRules).hints;
  }, [active, activeHeaders, colRules]);

  /** 扫描单个文件的风险等级（用于检测 → 脱敏流程） */
  const scanFileRisk = async (path: string): Promise<RiskState | null> => {
    const ext = extOf(path);
    try {
      if (TABLE_EXT.includes(ext)) {
        const bytes = await invoke<number[]>('read_file', { path });
        const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' });
        const texts: string[] = [];
        for (const sheetName of wb.SheetNames) {
          const ws = wb.Sheets[sheetName];
          const rows: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
          // 采样：表头 + 前 5 行数据
          const sampleRows = rows.slice(0, Math.min(rows.length, 6));
          for (const row of sampleRows) {
            for (const cell of row) {
              const s = String(cell ?? '');
              if (s) texts.push(s);
            }
          }
        }
        if (texts.length === 0) return null;
        const fullText = texts.join(' ');
        const spans = collectSpans(fullText, { rules: resolvedRules, mode });
        return classifyText(fullText, spans, resolvedRules);
      } else if (TEXT_EXT.includes(ext)) {
        const bytes = await invoke<number[]>('read_file', { path });
        const text = decodeBytes(new Uint8Array(bytes));
        const spans = collectSpans(text, { rules: resolvedRules, mode });
        return classifyText(text, spans, resolvedRules);
      } else if (IMAGE_EXT.includes(ext)) {
        const bytes = await invoke<number[]>('read_file', { path });
        const ocr = await ocrImage(new Uint8Array(bytes));
        if (!ocr.text) return null;
        const spans = collectSpans(ocr.text, { rules: resolvedRules, mode });
        return classifyText(ocr.text, spans, resolvedRules);
      }
    } catch {
      return null;
    }
    return null;
  };

  /** 对已加载文件执行检测：扫描风险等级，更新 liveRisk */
  const detectFiles = async () => {
    const allPaths = new Set<string>();
    files.forEach((f) => allPaths.add(f.path));
    const results: Map<string, RiskState> = new Map();
    let worstLevel: import('../engine/types').RiskLevel = 'green';
    const levelRank: Record<import('../engine/types').RiskLevel, number> = { green: 0, yellow: 1, red: 2 };
    const allRedHits: string[] = [];
    const allYellowHits: string[] = [];
    const allGreenHits: string[] = [];

    for (const path of allPaths) {
      const state = await scanFileRisk(path);
      if (state) {
        results.set(path, state);
        if (levelRank[state.level] > levelRank[worstLevel]) worstLevel = state.level;
        if (state.level === 'red') allRedHits.push(...state.red.hits);
        if (state.level === 'yellow') allYellowHits.push(...state.yellow.hits);
        else allGreenHits.push(...state.green.hits);
      }
    }

    // 合并为一个综合 RiskState
    const merged: RiskState = {
      level: worstLevel,
      red: { hits: [...new Set(allRedHits)] },
      yellow: { hits: [...new Set(allYellowHits)] },
      green: { hits: [...new Set(allGreenHits)] },
      message: worstLevel === 'red'
        ? '检测到红灯数据，强制导出需确认（测试版）'
        : worstLevel === 'yellow'
          ? '检测到黄灯数据，脱敏后可用'
          : '未检测到敏感数据，可放心使用',
    };
    setFileRiskState(merged);
    fileRiskMapRef.current = results;
    setDetected(true);
    setLiveRisk(merged);

    if (results.size === 0) {
      setMsg('已加载文件（表格），未检测到可读内容的风险');
    } else {
      const fileCount = results.size;
      const redCount = Array.from(results.values()).filter((r) => r.level === 'red').length;
      const yellowCount = Array.from(results.values()).filter((r) => r.level === 'yellow').length;
      if (redCount > 0) {
        setMsg(`检测完成 ${fileCount} 个文件：${redCount} 个红灯（强制导出需确认）、${yellowCount} 个黄灯`);
      } else {
        setMsg(`检测完成 ${fileCount} 个文件：${yellowCount} 个黄灯。可安全脱敏导出`);
      }
    }
  };

  /** 覆盖确认（设计 §8.5）：file_exists → ask；确认后才允许写 */
  const confirmOverwrite = async (path: string): Promise<boolean> => {
    try {
      const exists = await invoke<boolean>('file_exists', { path });
      if (exists) {
        try {
          const ok = await ask(`文件已存在，是否覆盖？\n${path}`, { title: '覆盖确认', kind: 'warning' });
          if (!ok) return false;
        } catch {
          // 对话框权限/调用失败时，为避免阻断导出，默认允许覆盖写
          console.warn('覆盖确认对话框失败，默认继续写入:', path);
        }
      }
    } catch {
      // file_exists 失败时继续直接写，避免阻断主流程
    }
    return true;
  };

  /** 写文件前统一覆盖确认：file_exists → ask → write_file */
  const writeWithConfirm = async (path: string, data: number[]): Promise<boolean> => {
    if (!(await confirmOverwrite(path))) return false;
    await invoke('write_file', { path, data });
    return true;
  };

  /**
   * 大文件分块脱敏（分块语义与旧版一致；单块内正则跨块边界可能漏检，属已知限制）。
   * 覆盖确认与 writeWithConfirm 一致：先 file_exists + ask，取消则返回 null（不写、不记日志）。
   */
  const maskLargeFile = async (path: string): Promise<number | null> => {
    const size = await invoke<number>('file_size', { path });
    const out = buildOutputName(path);
    if (!(await confirmOverwrite(out))) {
      setProgress(null);
      return null;
    }
    await invoke('write_file', { path: out, data: [] }); // 清空旧输出，避免 append 追加
    let offset = 0;
    let carry = '';
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const opts = { rules: resolvedRules, mode };
    let total = 0;
    while (offset < size) {
      const bytes = await invoke<number[]>('read_file_chunk', { path, offset, size: CHUNK_SIZE });
      const chunkText = carry + decoder.decode(new Uint8Array(bytes), { stream: true });
      let split = chunkText.length;
      const lastNewline = chunkText.lastIndexOf('\n');
      if (lastNewline > -1) split = lastNewline + 1;
      carry = chunkText.slice(split);
      const res = maskText(chunkText.slice(0, split), opts);
      total += res.count;
      await invoke('write_file_append', { path: out, data: Array.from(encoder.encode(res.text)) });
      offset += bytes.length;
      setProgress(Math.round((offset / size) * 100));
    }
    if (carry) {
      const res = maskText(carry, opts);
      total += res.count;
      await invoke('write_file_append', { path: out, data: Array.from(encoder.encode(res.text)) });
    }
    setProgress(null);
    addLogEntry({ fileName: path, count: total, durationMs: 0 });
    return total;
  };

  /** 读取表格文件：多 Sheet 循环生成 TableFile（rows 为全量，headerRowIndex 自动识别） */
  const loadTableFiles = async (paths: string[]): Promise<TableFile[]> => {
    const loaded: TableFile[] = [];
    for (const path of paths) {
      try {
        const bytes = await invoke<number[]>('read_file', { path });
        const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' });
        for (const sheetName of wb.SheetNames) {
          const ws = wb.Sheets[sheetName];
          const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
          // 强制转换所有单元格为字符串（数字/日期等统一转为字符串，避免后续处理类型错误）
          const rows: string[][] = rawRows.map((row) =>
            (row || []).map((cell) => {
              if (cell === null || cell === undefined) return '';
              return typeof cell === 'string' ? cell : String(cell);
            })
          );
          if (rows.length === 0) continue;
          const headerRowIndex = detectHeaderRow(rows);
          loaded.push({ path, sheetName, headerRowIndex, rows });
        }
      } catch (e) {
        setMsg(`读取失败: ${path}（${String(e)}）`);
      }
    }
    return loaded;
  };

  /** 统一处理路径集合：文本/代码/图片直接脱敏写出；表格进入全量模型待导出 */
  const handlePaths = async (paths: string[]) => {
    try {
      await doHandlePaths(paths);
    } catch (e) {
      console.error('处理文件失败:', e);
      setMsg(`处理失败: ${String(e)}`);
    }
  };

  const doHandlePaths = async (paths: string[]) => {
    if (paths.length === 0) return;
    // 每次新处理清空旧文档结果，避免与本次结果混淆
    setDocResults([]);
    const textPaths = paths.filter((p) => TEXT_EXT.includes(extOf(p)));
    const imagePaths = paths.filter((p) => IMAGE_EXT.includes(extOf(p)));
    const docPaths = paths.filter((p) => DOC_EXT.includes(extOf(p)));
    const tablePaths = paths.filter((p) => TABLE_EXT.includes(extOf(p)));

    let textDone = 0;
    let textTotal = 0;
    for (const path of textPaths) {
      const size = await invoke<number>('file_size', { path });
      if (size > CHUNK_SIZE) {
        const n = await maskLargeFile(path);
        if (n !== null) {
          textDone += 1;
          textTotal += n;
        }
        continue;
      }
      const bytes = await invoke<number[]>('read_file', { path });
      const text = decodeBytes(new Uint8Array(bytes));
      const res = maskText(text, { rules: resolvedRules, mode });
      const outName = buildOutputName(path);
      if (await writeWithConfirm(outName, Array.from(new TextEncoder().encode(res.text)))) {
        textDone += 1;
        textTotal += res.count;
        addLogEntry({ fileName: path, count: res.count, durationMs: 0 });
      }
    }

    let imageDone = 0;
    let imageTotal = 0;
    let imageMaskedFiles = 0;
    let imageMaskedTotal = 0;
    let imageTxtOut = '';
    let imagePngOut = '';
    for (const path of imagePaths) {
      const bytes = await invoke<number[]>('read_file', { path });
      let ocr: Awaited<ReturnType<typeof ocrImage>>;
      try {
        ocr = await ocrImage(new Uint8Array(bytes));
      } catch (e) {
        setMsg(`图片 OCR 失败: ${shortName(path)}（${String(e)}）`);
        console.error('ocrImage failed:', path, e);
        continue;
      }
      if (!ocr.text || ocr.words.length === 0) {
        setMsg(`图片未识别到文字: ${shortName(path)}`);
        continue;
      }
      const res = maskText(ocr.text, { rules: resolvedRules, mode });
      const outName = buildOutputName(path);
      if (await writeWithConfirm(outName, Array.from(new TextEncoder().encode(res.text)))) {
        imageDone += 1;
        imageTotal += res.count;
        imageTxtOut = outName;
        addLogEntry({ fileName: path, count: res.count, durationMs: 0 });
      }
      // 打码图输出：对命中敏感规则的 OCR 词区域绘制实心遮挡块，保存 <path>.masked.png
      try {
        const { pngData, hitCount } = await maskImageRegions(new Uint8Array(bytes), ocr.words, {
          rules: resolvedRules,
          mode,
        });
        const pngPath = `${path}.masked.png`;
        if (hitCount === 0) {
          setMsg(`图片已识别 ${ocr.words.length} 个区域，但未命中敏感规则；请检查类型选择`);
        }
        if (await writeWithConfirm(pngPath, pngData)) {
          imageMaskedFiles += 1;
          imageMaskedTotal += hitCount;
          imagePngOut = pngPath;
        }
      } catch (e) {
        setMsg(`打码图生成失败: ${shortName(path)}（${String(e)}）`);
        console.error('maskImageRegions failed:', path, e);
      }
    }

    // 文档（Word/PPT/PDF）：docx/pptx 在前端解压 XML 做正文内容脱敏；doc/pdf 仅清除元数据。
    const contentDocPaths = docPaths.filter((p) => isOfficeContentDoc(p));
    const metaDocPaths = docPaths.filter((p) => !isOfficeContentDoc(p));

    const opts = { rules: resolvedRules, mode };

    let contentDocDone = 0;
    let contentDocCount = 0;
    const contentDocOuts: { in: string; out: string; count: number }[] = [];
    for (const path of contentDocPaths) {
      try {
        const bytes = await invoke<number[]>('read_file', { path });
        const processFn = extOf(path) === 'pptx' ? processPptx : processDocx;
        let count = 0;
        const outBytes = await processFn(new Uint8Array(bytes), (text: string) => {
          const res = maskText(text, opts);
          count += res.count;
          return res.text;
        });
        const outName = buildOutputName(path);
        if (await writeWithConfirm(outName, Array.from(outBytes))) {
          contentDocDone += 1;
          contentDocCount += count;
          contentDocOuts.push({ in: path, out: outName, count });
          addLogEntry({ fileName: path, count, durationMs: 0 });
        }
      } catch (e) {
        setMsg(`文档内容脱敏失败: ${shortName(path)}（${String(e)}）`);
        console.error('process office content failed:', path, e);
      }
    }

    let metaDocDone = 0;
    const metaDocOuts: { in: string; out: string }[] = [];
    for (const path of metaDocPaths) {
      try {
        const out = await stripDocumentMetadata(path);
        metaDocDone += 1;
        metaDocOuts.push({ in: path, out });
      } catch (e) {
        setMsg(`文档元数据清除失败: ${shortName(path)}（${String(e)}）`);
        console.error('stripDocumentMetadata failed:', path, e);
      }
    }

    const summaryMsgs: string[] = [];
    if (textPaths.length > 0) summaryMsgs.push(textDone > 0 ? `文本/代码 ${textDone} 个，共替换 ${textTotal} 处` : '文本/代码文件未写入（已取消覆盖）');
    if (imageDone > 0 || imageMaskedFiles > 0) {
      if (imagePaths.length === 1 && imageDone === 1 && imageMaskedFiles === 1) {
        summaryMsgs.push(`OCR 完成：脱敏文本 → ${shortName(imageTxtOut)}；打码图 → ${shortName(imagePngOut)}（${imageMaskedTotal} 处敏感区域）`);
      } else {
        const parts: string[] = [];
        if (imageDone > 0) parts.push(`脱敏文本 ${imageDone} 个，共替换 ${imageTotal} 处`);
        if (imageMaskedFiles > 0) parts.push(`打码图 ${imageMaskedFiles} 个（${imageMaskedTotal} 处敏感区域）`);
        summaryMsgs.push(`图片 OCR 完成：${parts.join('；')}`);
      }
    }
    const allDocOuts: { in: string; out: string; type: 'content' | 'meta' }[] = [];
    if (contentDocDone > 0) {
      for (const d of contentDocOuts) allDocOuts.push({ in: d.in, out: d.out, type: 'content' });
      summaryMsgs.push(`文档正文已脱敏 ${contentDocDone} 个，共替换 ${contentDocCount} 处：${contentDocOuts.map((d) => shortName(d.out)).join(', ')}`);
    }
    if (metaDocDone > 0) {
      for (const d of metaDocOuts) allDocOuts.push({ in: d.in, out: d.out, type: 'meta' });
      summaryMsgs.push(`文档元数据已清除 ${metaDocDone} 个：${metaDocOuts.map((d) => shortName(d.out)).join(', ')}`);
    }
    setDocResults(allDocOuts);
    if (summaryMsgs.length > 0) setMsg(`已处理：${summaryMsgs.join('；')}；请检查密钥/密码/内网IP是否已清除`);

    if (tablePaths.length === 0) return;
    const tfs = await loadTableFiles(tablePaths);
    if (tfs.length === 0) {
      setMsg('表格文件为空或无法解析');
      return;
    }
    // 列识别初始化：仅当该路径尚无记忆配置时写入（用户改过的配置优先保留）
    for (const f of tfs) {
      if (!colConfigs[f.path]) {
        const headers = tableHeaders(f);
        const { modes } = guessColModes(headers, f.rows.slice(f.headerRowIndex + 1), colRules);
        setColConfigsFor(f.path, modes);
      }
    }
    setFiles(tfs);
    setActiveIdx(0);
    const fileCount = new Set(tfs.map((t) => t.path)).size;
    setMsg(`已加载 ${tfs.length} 个表格（${fileCount} 个文件，含多 Sheet），全量 ${tfs[0].rows.length - tfs[0].headerRowIndex - 1} 行数据已就绪`);
    // 自动触发检测：加载完成后立即扫描风险
    void detectFiles();
  };

  // 拖拽：优先 Tauri onDragDropEvent；HTML5 preventDefault 兜底阻止浏览器默认打开文件。
  // 用 ref 持有最新 handlePaths，避免 effect 闭包捕获过期配置。
  const handlePathsRef = useRef(handlePaths);
  handlePathsRef.current = handlePaths;
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    (async () => {
      try {
        const win = getCurrentWebviewWindow();
        const u = await win.onDragDropEvent((event) => {
          if (event.payload.type === 'drop') {
            void handlePathsRef.current(event.payload.paths);
          }
        });
        if (disposed) {
          u();
        } else {
          unlisten = u;
        }
      } catch (e) {
        console.warn('onDragDropEvent 不可用，回退 HTML5（File.path 需 Tauri 提供）', e);
      }
    })();
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const pickFile = async () => {
    const selected = await open({ multiple: true, filters: [{ name: '数据文件 / 图片 / 文档', extensions: ['csv', 'xlsx', 'xls', ...TEXT_EXT, ...IMAGE_EXT, ...DOC_EXT] }] });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await handlePaths(paths);
  };

  /** 清除 Office/PDF 文档元数据（Tauri 命令；非桌面环境 best-effort 提示） */
  const pickMetaFile = async () => {
    try {
      const selected = await open({ multiple: true, filters: [{ name: '文档', extensions: DOC_EXT }] });
      if (!selected) return;
      const paths = (Array.isArray(selected) ? selected : [selected]).filter(isMetaFile);
      if (paths.length === 0) {
        setMsg('请选择 docx/xlsx/pptx/pdf 文档');
        return;
      }
      let ok = 0;
      const outs: string[] = [];
      for (const p of paths) {
        try {
          const out = await stripDocumentMetadata(p);
          ok += 1;
          outs.push(out);
        } catch (e) {
          setMsg(`元数据清除失败: ${shortName(p)}（${String(e)}）`);
        }
      }
      if (ok > 0) setMsg(`已清除 ${ok} 个文档元数据 → ${outs.map(shortName).join(', ')}`);
    } catch (e) {
      console.warn('元数据清除对话框失败:', e);
      setMsg('元数据清除需在桌面版（Tauri）中运行');
    }
  };

  /** 列配置修改：实时写入 Context（colConfigs[path]，按绝对路径记忆） */
  const setColModesLocal = (idx: number, cm: ColMode) => {
    if (!active) return;
    const next = { ...(colConfigs[active.path] ?? {}), [idx]: cm };
    setColConfigsFor(active.path, next);
  };

  /** csv 多 Sheet 输出名：a.masked.csv 冲突时按 sheet 名区分（a.masked.工作表1.csv） */
  const csvOutputName = (tf: TableFile, multiSheet: boolean): string => {
    const base = buildOutputName(tf.path, 'csv');
    if (!multiSheet) return base;
    const dot = base.lastIndexOf('.');
    const safe = tf.sheetName.replace(/[\\/:*?"<>|]/g, '_');
    return `${base.slice(0, dot)}.${safe}${base.slice(dot)}`;
  };

  const saveDialog = async (format: ExportFormat, defaultName: string): Promise<string | null> => {
    const filters = format === 'xlsx'
      ? [{ name: 'Excel 工作簿', extensions: ['xlsx'] }]
      : [{ name: 'CSV', extensions: ['csv'] }];
    try {
      const chosen = await save({ defaultPath: defaultName, filters });
      return (chosen as string | null) ?? null;
    } catch (e) {
      console.warn('保存对话框失败，回退默认路径:', e);
      return null;
    }
  };

  /**
   * 全量导出（P0 正确性核心）：基于全量 rows（非 preview）脱敏。
   * - 每个输入文件各导出一个输出（xlsx 按路径合并多 Sheet；csv 每 Sheet 一个文件）；
   * - 单文件时弹保存对话框（默认名 = buildOutputName），取消则回退默认名；
   * - 写入前统一 file_exists + ask 覆盖确认。
   */
  const applyAndExport = async () => {
    if (files.length === 0) {
      setMsg('请先选择表格文件');
      return;
    }
    // 红灯不再硬阻止，改为弹确认框
    if (fileRiskState.level === 'red') {
      setRedConfirmOpen(true);
      return;
    }
    await doExportActual();
  };

  /** 实际执行导出（红灯确认后或黄绿灯直接调用） */
  const doExportActual = async () => {
    const format = exportFormat;
    const start = Date.now();
    // 导出时按导出密钥编译规则（留空 = 固定算法）；tokenKey 同时用于 replace 列 fallback
    const tokenKey = exportKey || DEFAULT_TOKEN_KEY;
    const opts = { rules: resolveActiveRules(activeLibraries, exportKey), mode, tokenKey };

    try {
      await doExport(format, opts, start);
    } catch (e) {
      console.error('导出异常:', e);
      setMsg(`导出失败: ${String(e)}`);
    }
  };

  const doExport = async (format: ExportFormat, opts: MaskOptions, start: number) => {

    const byPath = new Map<string, TableFile[]>();
    for (const f of files) {
      const arr = byPath.get(f.path) ?? [];
      arr.push(f);
      byPath.set(f.path, arr);
    }

    let totalCount = 0;
    let done = 0;
    const exported: string[] = [];

    for (const [path, tfs] of byPath) {
      // 按 path 单独累计处数，避免跨文件累计写入日志
      let pathCount = 0;
      const maskedSheets = tfs.map((tf) => {
        const cfg = colConfigs[tf.path] ?? {};
        const res = maskTable(tf.rows, cfg, opts, tf.headerRowIndex);
        pathCount += res.count;
        return { sheetName: tf.sheetName, rows: res.rows };
      });
      totalCount += pathCount;

      // 统一成功判定：该路径全部目标文件写入成功才算成功
      let ok = false;
      if (format === 'xlsx') {
        const wb = XLSX.utils.book_new();
        for (const ms of maskedSheets) {
          // 确保所有单元格都是字符串类型（防止数字类型导致写入问题）
          const safeRows = ms.rows.map((row) =>
            (row || []).map((cell) => {
              if (cell === null || cell === undefined) return '';
              return typeof cell === 'string' ? cell : String(cell);
            })
          );
          const ws = XLSX.utils.aoa_to_sheet(safeRows);
          XLSX.utils.book_append_sheet(wb, ws, ms.sheetName);
        }
        // type:'array' 返回 ArrayBuffer，安全转换为 Uint8Array
        const rawOutput = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        const outBuffer = rawOutput instanceof ArrayBuffer ? rawOutput : new Uint8Array(rawOutput);
        const out = new Uint8Array(outBuffer);
        let outName = buildOutputName(path, 'xlsx');
        if (byPath.size === 1) {
          const chosen = await saveDialog('xlsx', outName);
          if (chosen) outName = chosen;
        }
        ok = await writeWithConfirm(outName, Array.from(out));
        if (ok) exported.push(outName);
      } else {
        const multiSheet = tfs.length > 1;
        const written: string[] = [];
        for (const ms of maskedSheets) {
          const safeRows = ms.rows.map((row) =>
            (row || []).map((cell) => {
              if (cell === null || cell === undefined) return '';
              return typeof cell === 'string' ? cell : String(cell);
            })
          );
          const ws = XLSX.utils.aoa_to_sheet(safeRows);
          const csvText = XLSX.utils.sheet_to_csv(ws);
          const tf = tfs.find((t) => t.sheetName === ms.sheetName)!;
          let outName = csvOutputName(tf, multiSheet);
          if (byPath.size === 1 && !multiSheet) {
            const chosen = await saveDialog('csv', outName);
            if (chosen) outName = chosen;
          }
          if (await writeWithConfirm(outName, Array.from(new TextEncoder().encode(csvText)))) {
            written.push(outName);
          }
        }
        // 全部 sheet 写入成功才算该文件成功
        ok = written.length === maskedSheets.length;
        if (ok) exported.push(...written);
      }

      if (ok) {
        done += 1;
        addLogEntry({ fileName: path, rows: tfs[0].rows.length - tfs[0].headerRowIndex - 1, count: pathCount, durationMs: Date.now() - start });
      }
    }

    if (done > 0) {
      addHistoryEntry({ mode: 'file', types: activeLibraries, count: totalCount, durationMs: Date.now() - start, fileName: exported.join(', ') });
      setMsg(`导出完成 ${done} 个文件，共替换 ${totalCount} 处`);
    } else {
      setMsg('导出已取消（未写入任何文件）');
    }
  };

  /** 预览行：对 mask/replace 列做脱敏并保留 spans（列级对比高亮） */
  const previewRows = useMemo<PreviewCell[][]>(() => {
    if (!active) return [];
    const cfg = activeColModes;
    // 预览与导出共用同一套规则（导出密钥为空时即固定算法）
    const rules = resolveActiveRules(activeLibraries, exportKey);
    const tokenKey = exportKey || DEFAULT_TOKEN_KEY;
    return active.rows
      .slice(active.headerRowIndex + 1, active.headerRowIndex + PREVIEW_LIMIT)
      .filter((row): row is string[] => Array.isArray(row))
      .map((row) =>
        row.map((cell, ci) => {
          const c = cell == null ? '' : String(cell);
          const cm = cfg[ci];
          if (!cm || cm === 'keep') return { original: c, masked: c, spans: [] };
          if (cm === 'full') return { original: c, masked: fullMask(c), spans: [] };
          const res = maskText(c, { rules, mode: cm === 'replace' ? 'replace' : 'mask', tokenKey });
          // replace 模式未命中规则时，仅对含字母/数字的标识符类单元格 fallback tokenize；
          // 预览需与 maskTable 导出保持一致。
          if (cm === 'replace' && res.count === 0 && c !== '') {
            const fallback = /[a-zA-Z0-9]/.test(c) ? tokenize(c, tokenKey) : c;
            return { original: c, masked: fallback, spans: [] };
          }
          return { original: c, masked: res.text, spans: res.spans };
        }),
      );
  }, [active, activeColModes, activeLibraries, mode, exportKey]);

  const renderCell = (cell: PreviewCell, ci: number) => {
    const cm = activeColModes[ci];
    const masked = cm !== undefined && cm !== 'keep';
    if (!masked) {
      return (
        <td key={ci} className="border p-1 font-mono whitespace-pre-wrap break-all">{cell.original}</td>
      );
    }
    // 预览仅显示脱敏后文本，不叠加命中高亮（避免 replace 模式下出现紫色/黄色阴影干扰阅读）
    return (
      <td key={ci} className="border p-1 font-mono whitespace-pre-wrap break-all" title={`原值：${cell.original}`}>
        {cell.masked}
      </td>
    );
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <SafetyBanner text={files.length > 0 ? (active?.rows.flat().join(' ') ?? '') : undefined} />
      <div className="flex gap-2 items-center flex-wrap">
        <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm" onClick={pickFile}>选择文件</button>
        <button
          className={`${fileRiskState.level === 'red' ? 'bg-red-600 text-white' : 'border'} px-3 py-1 rounded text-sm ${!detected ? 'opacity-40 cursor-not-allowed' : ''}`}
          onClick={applyAndExport}
          disabled={!detected}
          title={!detected ? '请先点击「检测」' : fileRiskState.level === 'red' ? '红灯数据：点击强制导出（需确认）' : ''}
        >
          {fileRiskState.level === 'red' ? '强制导出脱敏结果' : '导出脱敏结果'}
        </button>
        <button
          className="border px-3 py-1 rounded text-sm text-amber-600 border-amber-300 hover:bg-amber-50"
          onClick={detectFiles}
          disabled={files.length === 0}
          title="扫描所有已加载文件的风险等级"
        >
          检测风险
        </button>
        <button className="border px-3 py-1 rounded text-sm" onClick={pickMetaFile} title="清除 docx/xlsx/pptx/pdf 的作者/公司等元数据">清除文档元数据</button>
        {active && (
          <>
            <span className="text-gray-300">|</span>
            <button
              className="border px-2 py-1 rounded text-xs text-purple-700 border-purple-300 hover:bg-purple-50"
              onClick={() => {
                const next: Record<number, ColMode> = {};
                for (let i = 0; i < activeHeaders.length; i++) next[i] = 'replace';
                setColConfigsFor(active.path, next);
                setMsg(`已将「${shortName(active.path)}」全部 ${activeHeaders.length} 列设为替换`);
              }}
              title="一键将当前表格所有列设为替换"
            >
              全局替换
            </button>
            <button
              className="border px-2 py-1 rounded text-xs text-blue-700 border-blue-300 hover:bg-blue-50"
              onClick={() => {
                const next: Record<number, ColMode> = {};
                for (let i = 0; i < activeHeaders.length; i++) next[i] = 'mask';
                setColConfigsFor(active.path, next);
                setMsg(`已将「${shortName(active.path)}」全部 ${activeHeaders.length} 列设为掩码`);
              }}
              title="一键将当前表格所有列设为掩码"
            >
              全局掩码
            </button>
          </>
        )}
        <select
          className="border rounded text-sm px-1 py-1"
          value={exportFormat}
          onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
          title="导出格式"
        >
          <option value="xlsx">xlsx</option>
          <option value="csv">csv</option>
        </select>
        <div className="flex items-center gap-1 text-xs">
          <span className="text-gray-500">导出密钥</span>
          <input
            type="text"
            className="border rounded px-1 py-0.5 w-28 font-mono text-xs"
            value={exportKey}
            onChange={(e) => setExportKey(e.target.value)}
            placeholder="可选"
            title="导出时用此密钥做可逆替换（预览同步生效）；留空使用内置固定算法。日后可用同一密钥还原"
          />
        </div>
        {progress !== null && (
          <div className="flex items-center gap-2">
            <div className="w-40 h-2 bg-gray-200 rounded overflow-hidden">
              <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} />
            </div>
            <span className="text-xs">{progress}%</span>
          </div>
        )}
        <span className="text-xs text-gray-500">{msg}</span>
      </div>

      {files.length === 0 && docResults.length === 0 && (
        <div className="border border-dashed rounded p-2 text-center text-xs text-gray-400 select-none">
          支持拖拽文件到窗口（表格 xlsx/xls/csv、文本/代码、图片 OCR、Word/PPT 正文脱敏、PDF 元数据清除）
        </div>
      )}

      {docResults.length > 0 && (
        <div className="border rounded p-3 bg-gray-50 text-xs">
          <div className="font-medium mb-2">文档处理结果（Word/PPT/PDF）</div>
          <div className="space-y-2">
            {docResults.map(({ in: src, out, type }) => (
              <div key={out} className="flex flex-col gap-0.5">
                <div className="text-gray-500">源文件：{shortName(src)}</div>
                <div className="text-blue-700">输出：{shortName(out)}</div>
                <div className={type === 'content' ? 'text-green-700' : 'text-amber-600'}>
                  {type === 'content' ? '✓ 正文内容已脱敏（docx/pptx）' : '仅元数据已清除（doc/pdf）'}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 text-amber-600">请检查密钥/密码/内网IP是否已清除。</div>
        </div>
      )}

      {files.length > 0 && active && (
        <>
          <div className="flex gap-1 flex-wrap items-center text-xs">
            {files.map((f, i) => {
              const samePathCount = files.filter((x) => x.path === f.path).length;
              return (
                <button
                  key={`${f.path}::${f.sheetName}`}
                  onClick={() => setActiveIdx(i)}
                  className={i === activeIdx ? 'bg-blue-600 text-white px-2 py-1 rounded' : 'border px-2 py-1 rounded'}
                >
                  {shortName(f.path)}
                  {samePathCount > 1 ? ` / ${f.sheetName}` : ''}
                </button>
              );
            })}
            <span className="text-gray-500">全量 {active.rows.length - active.headerRowIndex - 1} 行 · 导出基于完整数据（非仅预览）</span>
            <div className="flex items-center gap-1 ml-2">
              <span className="text-gray-500">表头在第</span>
              <select
                className="border rounded px-1 py-0.5"
                value={active.headerRowIndex}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  const next = files.map((f, i) => (i === activeIdx ? { ...f, headerRowIndex: idx } : f));
                  setFiles(next);
                  const updated = next[activeIdx];
                  if (updated) {
                    const headers = tableHeaders(updated);
                    const { modes } = guessColModes(headers, updated.rows.slice(idx + 1), colRules);
                    setColConfigsFor(updated.path, modes);
                  }
                }}
                title="自动识别不准时可手动修正；修正后会重新识别列处理方式"
              >
                {active.rows.slice(0, 10).map((_, i) => (
                  <option key={i} value={i}>第 {i + 1} 行</option>
                ))}
              </select>
              <span>行</span>
            </div>
          </div>
          <div className="overflow-auto border rounded flex-1 min-h-0">
            <table className="text-xs w-full">
              <thead>
                <tr>
                  {activeHeaders.map((h, i) => (
                    <th key={i} className="border p-1 bg-gray-100 min-w-[7rem] align-top">
                      <div>{h}</div>
                      <select
                        value={activeColModes[i] ?? 'keep'}
                        onChange={(e) => setColModesLocal(i, e.target.value as ColMode)}
                        className="mt-1 border rounded"
                      >
                        <option value="keep">保留</option>
                        <option value="mask">掩码</option>
                        <option value="replace">替换</option>
                        <option value="full">整列打码</option>
                      </select>
                      <button
                        type="button"
                        className="text-[10px] text-blue-600 hover:underline mt-0.5"
                        onClick={() => {
                          setColRule(h, activeColModes[i] ?? 'mask');
                          setMsg(`已将「${h}」保存到列规则库（${activeColModes[i] ?? '掩码'}）`);
                        }}
                        title="以后遇到同名列自动采用当前处理方式"
                      >
                        加入列规则库
                      </button>
                      {activeHints[i] && <div className="text-[10px] text-amber-600 mt-0.5">{activeHints[i]}</div>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, ri) => (
                  <tr key={ri}>{(Array.isArray(row) ? row : []).map((cell, ci) => renderCell(cell, ci))}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {/* 红灯强制导出确认弹层 */}
      {redConfirmOpen && (
        <RedConfirmModal
          hits={fileRiskState.red.hits}
          actionLabel="导出"
          onConfirm={() => { setRedConfirmOpen(false); void doExportActual(); }}
          onCancel={() => setRedConfirmOpen(false)}
        />
      )}
    </div>
  );
}
