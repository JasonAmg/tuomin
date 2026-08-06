// src/App.tsx
import { useState } from 'react';
import Tabs from './components/Tabs';
import TextMode from './components/TextMode';
import FileMode from './components/FileMode';
import ModelMode from './components/ModelMode';
import SafetyLights from './components/SafetyLights';
import HistoryPanel from './components/HistoryPanel';
import { AppConfigProvider } from './context/AppConfigContext';

export default function App() {
  const [showGuide, setShowGuide] = useState(true);

  return (
    <AppConfigProvider>
      <div className="h-full flex flex-col p-4">
        <header className="flex items-center justify-between mb-4">
          <h1 className="text-lg font-bold">数据脱敏工具</h1>
          <span className="text-xs text-green-700 bg-green-50 border border-green-300 rounded px-2 py-1">数据不出本机 · 本地处理</span>
        </header>
        <div className="flex-1 flex gap-4 min-h-0">
          {showGuide ? (
            <SafetyLights onCollapse={() => setShowGuide(false)} />
          ) : (
            <button
              onClick={() => setShowGuide(true)}
              className="border rounded px-1 py-2 text-xs text-blue-600 hover:bg-gray-50 shrink-0 self-start"
              title="展开安全指南"
            >
              安全<br />指南
            </button>
          )}
          <div className="flex-1 min-h-0">
            <Tabs tabs={[
              { key: 'text', label: '文本脱敏', node: <TextMode /> },
              { key: 'file', label: '文件脱敏', node: <FileMode /> },
              { key: 'model', label: '模型脱敏', node: <ModelMode /> },
              { key: 'history', label: '历史记录', node: <HistoryPanel /> },
            ]} />
          </div>
        </div>
      </div>
    </AppConfigProvider>
  );
}
