// src/components/HistoryPanel.tsx
// 历史记录 + 脱敏日志展示（仅元数据，不含敏感内容）。
import { useState } from 'react';
import { getHistory, clearHistory } from '../history';
import { getLogs, exportLogs } from '../activityLog';
import type { HistoryEntry, LogEntry } from '../engine/types';

export default function HistoryPanel() {
  const [history, setHistory] = useState<HistoryEntry[]>(() => getHistory());
  const [logs, setLogs] = useState<LogEntry[]>(() => getLogs());
  const [msg, setMsg] = useState('');

  const refresh = () => {
    setHistory(getHistory());
    setLogs(getLogs());
  };

  const onClearHistory = () => {
    clearHistory();
    setHistory([]);
    setMsg('历史已清空');
  };

  const onExportLogs = async () => {
    try {
      const res = await exportLogs();
      if (res.ok) setMsg(`日志已导出: ${res.path}`);
      else if (res.reason === 'empty') setMsg('暂无日志可导出');
      else setMsg('导出取消');
    } catch (e) {
      setMsg(`导出失败: ${String(e)}`);
    }
  };

  const fmtTs = (ts: string): string => {
    try {
      return new Date(ts).toLocaleString();
    } catch {
      return ts;
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full overflow-auto">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">操作记录</span>
        <button className="border px-2 py-0.5 rounded text-xs" onClick={refresh}>刷新</button>
        <button className="border px-2 py-0.5 rounded text-xs" onClick={onClearHistory}>清空历史</button>
        <button className="border px-2 py-0.5 rounded text-xs" onClick={onExportLogs}>导出日志</button>
        {msg && <span className="text-xs text-gray-500">{msg}</span>}
      </div>

      {/* 历史（上限 100 条） */}
      <section>
        <div className="text-xs text-gray-500 mb-1">历史记录（{history.length}/100，仅元数据）</div>
        {history.length === 0 ? (
          <div className="text-xs text-gray-400 border rounded p-3">暂无历史记录</div>
        ) : (
          <table className="w-full text-xs border rounded">
            <thead>
              <tr className="bg-gray-100 text-left">
                <th className="border p-1">时间</th>
                <th className="border p-1">模式</th>
                <th className="border p-1">类型</th>
                <th className="border p-1">处数</th>
                <th className="border p-1">文件/路径</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={i} className="bg-white">
                  <td className="border p-1 whitespace-nowrap">{fmtTs(h.ts)}</td>
                  <td className="border p-1">{h.mode}</td>
                  <td className="border p-1">{h.types.join(', ') || '-'}</td>
                  <td className="border p-1">{h.count}</td>
                  <td className="border p-1 break-all">{h.outputPath ?? h.fileName ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 日志（上限 500 条） */}
      <section>
        <div className="text-xs text-gray-500 mb-1">脱敏日志（{logs.length}/500，不含敏感内容）</div>
        {logs.length === 0 ? (
          <div className="text-xs text-gray-400 border rounded p-3">暂无日志</div>
        ) : (
          <table className="w-full text-xs border rounded">
            <thead>
              <tr className="bg-gray-100 text-left">
                <th className="border p-1">时间</th>
                <th className="border p-1">文件</th>
                <th className="border p-1">行数</th>
                <th className="border p-1">处数</th>
                <th className="border p-1">耗时(ms)</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l, i) => (
                <tr key={i} className="bg-white">
                  <td className="border p-1 whitespace-nowrap">{fmtTs(l.ts)}</td>
                  <td className="border p-1 break-all">{l.fileName}</td>
                  <td className="border p-1">{l.rows ?? '-'}</td>
                  <td className="border p-1">{l.count}</td>
                  <td className="border p-1">{l.durationMs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
