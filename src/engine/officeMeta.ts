// src/engine/officeMeta.ts
// 前端桥接：调用 Tauri Rust 命令 strip_document_metadata 清除 Office/PDF 元数据。
// 非 Tauri 环境（开发预览 / 测试）下命令不存在，调用会抛错——调用方应 best-effort 捕获。
import { invoke } from '@tauri-apps/api/core';

export const META_EXT = ['docx', 'xlsx', 'pptx', 'pdf'];

export function isMetaFile(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return META_EXT.includes(ext);
}

/**
 * 清除文档元数据，返回输出路径（同目录 `<原名>.cleaned.<ext>`）。
 * 需在 Tauri 运行时调用；非 Tauri 环境会 reject，调用方捕获并提示。
 */
export async function stripDocumentMetadata(path: string): Promise<string> {
  return invoke<string>('strip_document_metadata', { path });
}
