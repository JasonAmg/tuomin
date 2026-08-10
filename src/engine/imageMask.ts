// src/engine/imageMask.ts
// 图片解码 + 敏感区域打码（供文本/文件脱敏复用，避免重复实现）。
import type { OcrWord } from './ocr';
import { maskText, type MaskOptions } from './masker';

/** 图片解码结果：统一暴露原始尺寸与可绘制源（createImageBitmap 或 HTMLImageElement） */
export interface LoadedImage {
  width: number;
  height: number;
  source: CanvasImageSource;
  close?: () => void;
}

/**
 * 加载图片到可绘制对象：优先 createImageBitmap（WebView 现代实现），
 * 失败/不可用时回退 new Image() + URL.createObjectURL（Tauri 旧 WebView 兼容）。
 */
export async function loadImageForCanvas(blob: Blob): Promise<LoadedImage> {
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
export async function maskImageRegions(
  bytes: Uint8Array,
  words: OcrWord[],
  opts: MaskOptions,
  maskAllText = false,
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
      if (!maskAllText && res.count === 0) continue;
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

/** 打码图结果封装：内存 Blob + 可预览/下载的 Object URL（调用方负责在卸载时 revoke） */
export interface MaskedImage {
  url: string;
  hitCount: number;
  blob: Blob;
}

/** 由图片字节 + OCR 词直接生成打码图，返回可供 <img> 预览和下载的对象。 */
export async function buildMaskedImage(
  bytes: Uint8Array,
  words: OcrWord[],
  opts: MaskOptions,
  maskAllText = false,
): Promise<MaskedImage> {
  const { pngData, hitCount } = await maskImageRegions(bytes, words, opts, maskAllText);
  const blob = new Blob([new Uint8Array(pngData)], { type: 'image/png' });
  return { url: URL.createObjectURL(blob), hitCount, blob };
}
