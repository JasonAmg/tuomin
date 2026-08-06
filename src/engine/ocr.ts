// src/engine/ocr.ts
import { createWorker } from 'tesseract.js';

export async function ocrImage(data: Uint8Array): Promise<string> {
  const worker = await createWorker('chi_sim+eng', 1, {
    langPath: './tessdata',
    workerPath: './tesseract/worker.min.js',
    corePath: './tesseract-core/',
  });
  // TS 5.7+ 下 Uint8Array 默认 ArrayBufferLike，与 BlobPart 不兼容，需断言
  const blob = new Blob([data as unknown as BlobPart], { type: 'image/png' });
  const { data: result } = await worker.recognize(blob);
  await worker.terminate();
  return result.text;
}
