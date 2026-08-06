// src/engine/ocr.ts
// 图片 OCR：识别文本 + 词级包围盒（供图片打码脱敏使用）。
import { createWorker } from 'tesseract.js';

/** 单个识别词及其在原图中的包围盒（左上角为原点） */
export interface OcrWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/** OCR 结果：全文文本 + 词级包围盒列表 */
export interface OcrResult {
  text: string;
  words: OcrWord[];
}

export async function ocrImage(data: Uint8Array): Promise<OcrResult> {
  const worker = await createWorker('chi_sim+eng', 1, {
    langPath: './tessdata',
    workerPath: './tesseract/worker.min.js',
    corePath: './tesseract-core/',
    gzip: true,
    logger: (m) => console.log('[tesseract]', m),
  });
  // TS 5.7+ 下 Uint8Array 默认 ArrayBufferLike，与 BlobPart 不兼容，需断言
  const blob = new Blob([data as unknown as BlobPart], { type: 'image/png' });
  // blocks:true 让 tesseract.js 返回词级层级（blocks→paragraphs→lines→words，每词含 bbox）；
  // 默认输出仅 text，拿不到包围盒。
  const { data: result } = await worker.recognize(blob, {}, { blocks: true });
  await worker.terminate();

  const words: OcrWord[] = [];

  // 优先使用运行时扁平化的 data.words（部分版本提供，如 v5/v6 的 Page.words）
  const flatWords = (result as unknown as { words?: Array<{ text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }> }).words;
  if (Array.isArray(flatWords) && flatWords.length > 0) {
    for (const w of flatWords) {
      if (w && typeof w.text === 'string' && w.bbox) {
        words.push({ text: w.text, bbox: { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 } });
      }
    }
  }

  // v7 无顶层 words：从 blocks 层级展平（blocks → paragraphs → lines → words）
  if (words.length === 0 && Array.isArray(result.blocks)) {
    for (const block of result.blocks) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          for (const w of line.words ?? []) {
            if (w && typeof w.text === 'string' && w.bbox) {
              words.push({ text: w.text, bbox: { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 } });
            }
          }
        }
      }
    }
  }

  return { text: result.text, words };
}
