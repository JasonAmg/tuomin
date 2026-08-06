// src/components/FileMode.tsx
// 文件模式（P0-2 重构）：
// - 表格：TableFile 全量数据模型（多 Sheet / 多文件批量），列识别 guessColModes + colConfigs[path] 记忆，
//   全量行 maskTable 导出（xlsx/csv），覆盖确认 file_exists + ask；
// - 文本/代码：decodeBytes 编码回退 + 大文件分块 maskLargeFile + 进度条；
// - 图片：OCR 分支；
// - 拖拽：Tauri onDragDropEvent（HTML5 preventDefault 兜底阻止浏览器打开文件）；
// - 类型/自定义规则统一来自 AppConfigContext（selectedTypes / customRules），不再用局部 TYPES 常量。
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
// @ts-ignore
import { open, save, ask } from '@tauri-apps/plugin-dialog';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';
// @ts-ignore
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { maskText, type MaskOptions } from '../engine/masker';
import { ocrImage, type OcrWord } from '../engine/ocr';
import { guessColModes, maskTable, fullMask, buildOutputName, type TableFile } from '../tableUtils';
import { useAppConfig } from '../context/AppConfigContext';
import { addLogEntry } from '../activityLog';
import { addHistoryEntry } from '../history';
import type { ColMode, MaskSpanDetail } from '../engine/types';

type ExportFormat = 'xlsx' | 'csv';

const TEXT_EXT = ['txt', 'sql', 'py', 'js', 'ts', 'json', 'log', 'xml', 'yaml'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'bmp'];
const TABLE_EXT = ['csv', 'xlsx', 'xls'];
const CHUNK_SIZE = 50 * 1024 * 1024; // 50MB
const PREVIEW_LIMIT = 11; // 预览前 10 行数据（不含表头）

/** 命中类型 → 高亮底色（列级对比视图用） */
const TYPE_COLORS: Record<string, string> = {
  phone: '#fef08a',
  idcard: '#fde68a',
  bankcard: '#fecaca',
  email: '#bbf7d0',
  ip: '#a5f3fc',
  plate: '#ddd6fe',
  im: '#fbcfe8',
  name: '#fde68a',
  address: '#fecdd3',
  amount: '#fef3c7',
  custom: '#c4b5fd',
};

/** 预览单元格（脱敏前/后 + 命中明细，用于列级对比高亮） */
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

/** 图片解码结果：统一暴露原始尺寸与可绘制源（createImageBitmap 或 HTMLImageElement） */
interface LoadedImage {
  width: number;
  height: number;
  source: CanvasImageSource;
  close?: () => void;
}

/**
 * 加载图片到可绘制对象：优先 createImageBitmap（WebView 现代实现），
 * 失败/不可用时回退 new Image() + URL.createObjectURL（Tauri 旧 WebView 兼容）。
 */
async function loadImageForCanvas(blob: Blob): Promise<LoadedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
    } catch (e) {
      console.warn('createImageBitmap 失败，回退 HTMLImageElement 加载', e);
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('图片解码失败'));
      img.src = url;
    });
    return { width: img.naturalWidth, height: img.naturalHeight, source: img };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 图片打码：在 canvas 上重绘原图，并对每个命中敏感规则的 OCR 词 bbox 绘制实心遮挡块。
 * 返回 PNG 字节数组（number[]）与敏感区域数量。
 */
async function maskImageRegions(
  bytes: Uint8Array,
  words: OcrWord[],
  opts: MaskOptions,
): Promise<{ pngData: number[]; hitCount: number }> {
  // 不强制 MIME type，让浏览器按二进制内容解码，兼容 png/jpg/bmp 等多种格式
  const blob = new Blob([bytes as unknown as BlobPart]);
  const img = await loadImageForCanvas(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 canvas 2D 上下文');
    ctx.drawImage(img.source, 0, 0);

    let hitCount = 0;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.92)'; // 纯黑近不透明遮挡
    const PAD = 2; // 外扩像素，避免文字边缘露出
    for (const word of words) {
      const res = maskText(word.text, opts);
      if (res.count === 0) continue;
      // 2px 外扩 + 坐标 clamp 到图片边界
      const x0 = Math.max(0, Math.floor(word.bbox.x0) - PAD);
      const y0 = Math.max(0, Math.floor(word.bbox.y0) - PAD);
      const x1 = Math.min(canvas.width, Math.ceil(word.bbox.x1) + PAD);
      const y1 = Math.min(canvas.height, Math.ceil(word.bbox.y1) + PAD);
      if (x1 <= x0 || y1 <= y0) continue;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      hitCount += 1;
    }

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas.toBlob 返回 null'))), 'image/png');
    });
    const arr = new Uint8Array(await pngBlob.arrayBuffer());
    return { pngData: Array.from(arr), hitCount };
  } finally {
    if (img.close) img.close();
  }
}

export default function FileMode() {
  const { selectedTypes, mode, customRules, colConfigs, setColConfigsFor } = useAppConfig();
  const [files, setFiles] = useState<TableFile[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('xlsx');
  const [msg, setMsg] = useState('');
  const [progress, setProgress] = useState<number | null>(null);

  const active = files[activeIdx] ?? null;
  const activeColModes = useMemo<Record<number, ColMode>>(() => {
    if (!active) return {};
    return colConfigs[active.path] ?? {};
  }, [active, colConfigs]);
  const activeHints = useMemo<Record<number, string>>(() => {
    if (!active) return {};
    return guessColModes(active.headers, active.rows.slice(1)).hints;
  }, [active]);

  /** 脱敏选项：类型/方式/自定义规则统一来自共享配置 */
  const opts = { types: selectedTypes, mode, custom: customRules };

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
    const opts = { types: selectedTypes, mode, custom: customRules };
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

  /** 读取表格文件：多 Sheet 循环生成 TableFile（rows 为全量，含表头行） */
  const loadTableFiles = async (paths: string[]): Promise<TableFile[]> => {
    const loaded: TableFile[] = [];
    for (const path of paths) {
      try {
        const bytes = await invoke<number[]>('read_file', { path });
        const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' });
        for (const sheetName of wb.SheetNames) {
          const ws = wb.Sheets[sheetName];
          const rows: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
          if (rows.length === 0) continue;
          const headers = rows[0].map((h, i) => (h === undefined || h === null ? `列${i + 1}` : String(h)));
          loaded.push({ path, sheetName, headers, rows });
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
    const textPaths = paths.filter((p) => TEXT_EXT.includes(extOf(p)));
    const imagePaths = paths.filter((p) => IMAGE_EXT.includes(extOf(p)));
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
      const res = maskText(text, { types: selectedTypes, mode, custom: customRules });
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
      const res = maskText(ocr.text, { types: selectedTypes, mode, custom: customRules });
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
          types: selectedTypes,
          mode,
          custom: customRules,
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

    if (textPaths.length > 0 || imagePaths.length > 0) {
      const msgs: string[] = [];
      if (textPaths.length > 0) msgs.push(textDone > 0 ? `文本/代码 ${textDone} 个，共替换 ${textTotal} 处` : '文本/代码文件未写入（已取消覆盖）');
      if (imageDone > 0 || imageMaskedFiles > 0) {
        if (imagePaths.length === 1 && imageDone === 1 && imageMaskedFiles === 1) {
          msgs.push(`OCR 完成：脱敏文本 → ${shortName(imageTxtOut)}；打码图 → ${shortName(imagePngOut)}（${imageMaskedTotal} 处敏感区域）`);
        } else {
          const parts: string[] = [];
          if (imageDone > 0) parts.push(`脱敏文本 ${imageDone} 个，共替换 ${imageTotal} 处`);
          if (imageMaskedFiles > 0) parts.push(`打码图 ${imageMaskedFiles} 个（${imageMaskedTotal} 处敏感区域）`);
          msgs.push(`图片 OCR 完成：${parts.join('；')}`);
        }
      }
      setMsg(`已脱敏：${msgs.join('；')}；请检查密钥/密码/内网IP是否已清除`);
    }

    if (tablePaths.length === 0) return;
    const tfs = await loadTableFiles(tablePaths);
    if (tfs.length === 0) {
      setMsg('表格文件为空或无法解析');
      return;
    }
    // 列识别初始化：仅当该路径尚无记忆配置时写入（用户改过的配置优先保留）
    for (const f of tfs) {
      if (!colConfigs[f.path]) {
        const { modes } = guessColModes(f.headers, f.rows.slice(1));
        setColConfigsFor(f.path, modes);
      }
    }
    setFiles(tfs);
    setActiveIdx(0);
    const fileCount = new Set(tfs.map((t) => t.path)).size;
    setMsg(`已加载 ${tfs.length} 个表格（${fileCount} 个文件，含多 Sheet），全量 ${tfs[0].rows.length - 1} 行数据已就绪，可调整列配置后导出`);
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
    const selected = await open({ multiple: true, filters: [{ name: '数据文件', extensions: ['csv', 'xlsx', 'xls', ...TEXT_EXT, ...IMAGE_EXT] }] });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await handlePaths(paths);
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
    const format = exportFormat;
    const start = Date.now();
    const opts = { types: selectedTypes, mode, custom: customRules };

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
        const res = maskTable(tf.rows, cfg, opts);
        pathCount += res.count;
        return { sheetName: tf.sheetName, rows: res.rows };
      });
      totalCount += pathCount;

      // 统一成功判定：该路径全部目标文件写入成功才算成功
      let ok = false;
      if (format === 'xlsx') {
        const wb = XLSX.utils.book_new();
        for (const ms of maskedSheets) {
          const ws = XLSX.utils.aoa_to_sheet(ms.rows);
          XLSX.utils.book_append_sheet(wb, ws, ms.sheetName);
        }
        // type:'array' 返回 ArrayBuffer，必须经 Uint8Array 转 number[]（旧版直接 Array.from 会写出空文件）
        const out = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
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
          const ws = XLSX.utils.aoa_to_sheet(ms.rows);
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
        addLogEntry({ fileName: path, rows: tfs[0].rows.length - 1, count: pathCount, durationMs: Date.now() - start });
      }
    }

    if (done > 0) {
      addHistoryEntry({ mode: 'file', types: selectedTypes, count: totalCount, durationMs: Date.now() - start, fileName: exported.join(', ') });
      setMsg(`导出完成 ${done} 个文件，共替换 ${totalCount} 处`);
    } else {
      setMsg('导出已取消（未写入任何文件）');
    }
  };

  /** 预览行：对 mask/replace 列做脱敏并保留 spans（列级对比高亮） */
  const previewRows = useMemo<PreviewCell[][]>(() => {
    if (!active) return [];
    const cfg = activeColModes;
    return active.rows
      .slice(1, PREVIEW_LIMIT)
      .filter((row): row is string[] => Array.isArray(row))
      .map((row) =>
        row.map((cell, ci) => {
          const c = cell == null ? '' : String(cell);
          const cm = cfg[ci];
          if (!cm || cm === 'keep') return { original: c, masked: c, spans: [] };
          if (cm === 'full') return { original: c, masked: fullMask(c), spans: [] };
          const res = maskText(c, { ...opts, mode: cm === 'replace' ? 'replace' : 'mask' });
          return { original: c, masked: res.text, spans: res.spans };
        }),
      );
  }, [active, activeColModes, selectedTypes, mode, customRules]);

  const renderCell = (cell: PreviewCell, ci: number) => {
    const cm = activeColModes[ci];
    const masked = cm !== undefined && cm !== 'keep';
    if (!masked) {
      return (
        <td key={ci} className="border p-1 font-mono whitespace-pre-wrap break-all">{cell.original}</td>
      );
    }
    // 仅当掩码后文本与原文等长时，span 的原文偏移才与 masked 文本对齐，可安全高亮；
    // replace（或自定义替换）改变长度时按原偏移高亮会错位，此时只显示脱敏后文本。
    if (cell.masked.length !== cell.original.length) {
      return (
        <td key={ci} className="border p-1 font-mono whitespace-pre-wrap break-all" title={`原值：${cell.original}`}>
          {cell.masked}
        </td>
      );
    }
    const parts: ReactNode[] = [];
    let last = 0;
    for (const s of cell.spans) {
      if (s.start > last) parts.push(cell.masked.slice(last, s.start));
      parts.push(
        <mark
          key={`${s.start}-${s.end}`}
          className="rounded px-0.5"
          style={{ background: TYPE_COLORS[s.type] ?? '#fef08a' }}
          title={`${s.label}：${s.value}`}
        >
          {cell.masked.slice(s.start, s.end)}
        </mark>,
      );
      last = s.end;
    }
    if (last < cell.masked.length) parts.push(cell.masked.slice(last));
    return (
      <td key={ci} className="border p-1 font-mono whitespace-pre-wrap break-all" title={`原值：${cell.original}`}>
        {parts}
      </td>
    );
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex gap-2 items-center flex-wrap">
        <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm" onClick={pickFile}>选择文件</button>
        <button className="border px-3 py-1 rounded text-sm" onClick={applyAndExport}>导出脱敏结果</button>
        <select
          className="border rounded text-sm px-1 py-1"
          value={exportFormat}
          onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
          title="导出格式"
        >
          <option value="xlsx">xlsx</option>
          <option value="csv">csv</option>
        </select>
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

      <div className="border border-dashed rounded p-2 text-center text-xs text-gray-400 select-none">
        支持拖拽文件到窗口（表格 xlsx/xls/csv、文本/代码、图片 OCR）
      </div>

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
            <span className="text-gray-500">全量 {active.rows.length - 1} 行 · 导出基于完整数据（非仅预览）</span>
          </div>
          <div className="overflow-auto border rounded flex-1 min-h-0">
            <table className="text-xs w-full">
              <thead>
                <tr>
                  {active.headers.map((h, i) => (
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
    </div>
  );
}
