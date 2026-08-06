// src/components/FileMode.tsx
import { useState } from 'react';
import * as XLSX from 'xlsx';
// @ts-ignore
import { open } from '@tauri-apps/plugin-dialog';
// @ts-ignore
import { invoke } from '@tauri-apps/api/core';
import { maskText } from '../engine/masker';
import { RULES } from '../engine/rules';
import type { BuiltinType, MaskMode } from '../engine/types';

type ColMode = 'keep' | 'mask' | 'replace';
const TEXT_EXT = ['txt', 'sql', 'py', 'js', 'ts', 'json', 'log', 'xml', 'yaml'];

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

export default function FileMode() {
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<string[][]>([]);
  const [colModes, setColModes] = useState<Record<number, ColMode>>({});
  const [mode] = useState<MaskMode>('mask');
  const [msg, setMsg] = useState('');

  const pickFile = async () => {
    const selected = await open({ multiple: true, filters: [{ name: '数据文件', extensions: ['csv', 'xlsx', 'xls', ...TEXT_EXT] }] });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length === 0) return;

    // 文本/代码文件：逐个处理
    const textPaths = paths.filter((p) => TEXT_EXT.includes(p.split('.').pop()?.toLowerCase() ?? ''));
    if (textPaths.length > 0) {
      let done = 0;
      let total = 0;
      for (const path of textPaths) {
        const bytes = await invoke<number[]>('read_file', { path });
        const buf = new Uint8Array(bytes);
        const text = decodeBytes(buf);
        const res = maskText(text, { types: RULES.map((r) => r.type), mode, custom: [] });
        const outName = path + '.masked.txt';
        await invoke('write_file', { path: outName, data: Array.from(new TextEncoder().encode(res.text)) });
        done += 1;
        total += res.count;
      }
      setMsg(`已脱敏 ${done} 个文本/代码文件，共替换 ${total} 处；请检查密钥/密码/内网IP是否已清除`);
      return;
    }

    // 表格：仅处理第一个文件
    const path = paths[0];
    const bytes = await invoke<number[]>('read_file', { path });
    const buf = new Uint8Array(bytes);
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (rows.length === 0) { setMsg('文件为空'); return; }
    const head = rows[0].map((h, i) => String(h || `列${i + 1}`));
    setHeaders(head);
    setPreview(rows.slice(0, 11).map((r) => r.map((c) => String(c))));
    // 自动识别敏感列
    const guessed: Record<number, ColMode> = {};
    head.forEach((h, i) => {
      const lower = h.toLowerCase();
      if (/(手机|phone|tel)/.test(lower)) guessed[i] = 'mask';
      else if (/(身份证|id|idcard)/.test(lower)) guessed[i] = 'mask';
      else if (/(邮箱|email|mail)/.test(lower)) guessed[i] = 'mask';
      else if (/(银行卡|bank|card|账号|account)/.test(lower)) guessed[i] = 'mask';
      else if (/(姓名|name|用户)/.test(lower)) guessed[i] = 'mask';
      else if (/(地址|addr|address)/.test(lower)) guessed[i] = 'mask';
    });
    setColModes(guessed);
    setMsg(`已加载 ${rows.length} 行，自动识别 ${Object.keys(guessed).length} 个敏感列${paths.length > 1 ? '（多选时仅处理第一个表格文件）' : ''}`);
  };

  const applyAndExport = async () => {
    const result = preview.map((row) =>
      row.map((cell, i) => {
        const cm = colModes[i];
        if (!cm || cm === 'keep') return cell;
        const types: BuiltinType[] = ['phone', 'idcard', 'email', 'bankcard', 'name', 'address'];
        const res = maskText(cell, { types, mode: cm === 'mask' ? 'mask' : 'replace', custom: [] });
        return res.text;
      }),
    );
    const ws = XLSX.utils.aoa_to_sheet(result);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'masked');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const outName = await saveDialog();
    if (outName) {
      await invoke('write_file', { path: outName, data: Array.from(out) });
      setMsg(`已导出: ${outName}`);
    }
  };

  const saveDialog = async () => {
    // @ts-ignore
    const { save } = await import('@tauri-apps/plugin-dialog');
    return (await save({ filters: [{ name: 'Excel', extensions: ['xlsx'] }] })) as string | null;
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex gap-2 items-center">
        <button className="bg-blue-600 text-white px-3 py-1 rounded text-sm" onClick={pickFile}>选择文件</button>
        <button className="border px-3 py-1 rounded text-sm" onClick={applyAndExport}>导出脱敏结果</button>
        <span className="text-xs text-gray-500">{msg}</span>
      </div>
      {headers.length > 0 && (
        <div className="overflow-auto border rounded">
          <table className="text-xs w-full">
            <thead>
              <tr>
                {headers.map((h, i) => (
                  <th key={i} className="border p-1 bg-gray-100">
                    <div>{h}</div>
                    <select
                      value={colModes[i] ?? 'keep'}
                      onChange={(e) => setColModes((m) => ({ ...m, [i]: e.target.value as ColMode }))}
                      className="mt-1 border rounded"
                    >
                      <option value="keep">保留</option>
                      <option value="mask">掩码</option>
                      <option value="replace">替换</option>
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.slice(1).map((row, ri) => (
                <tr key={ri}>
                  {row.map((c, ci) => (
                    <td key={ci} className="border p-1 font-mono">{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
