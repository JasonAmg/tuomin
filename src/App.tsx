// src/App.tsx
import { useEffect } from 'react';
import Tabs from './components/Tabs';
import TextMode from './components/TextMode';
import FileMode from './components/FileMode';
import ModelMode from './components/ModelMode';
import LibraryManager from './components/LibraryManager';
import SafetyLights from './components/SafetyLights';
import HistoryPanel from './components/HistoryPanel';
import { AppConfigProvider } from './context/AppConfigContext';
import { checkForUpdates } from './updater';

export default function App() {
  // 启动后静默检查一次更新
  useEffect(() => {
    checkForUpdates(false).catch(() => {});
  }, []);

  return (
    <AppConfigProvider>
      <div className="h-full flex flex-col p-4 gap-3">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold">数据脱敏工具</h1>
            <span className="text-xs text-orange-600 bg-orange-50 border border-orange-300 rounded px-1.5 py-0.5 font-medium">测试版</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="text-xs border border-blue-300 text-blue-700 bg-blue-50 rounded px-2 py-1 hover:bg-blue-100"
              onClick={() => checkForUpdates(true)}
            >
              检查更新
            </button>
            <span className="text-xs text-green-700 bg-green-50 border border-green-300 rounded px-2 py-1">数据不出本机 · 本地处理</span>
          </div>
        </header>
        <SafetyLights />
        <div className="flex-1 min-h-0">
          <Tabs tabs={[
            { key: 'text', label: '文本脱敏', node: <TextMode /> },
            { key: 'file', label: '文件脱敏', node: <FileMode /> },
            { key: 'rulelib', label: '规则库', node: <LibraryManager /> },
            { key: 'model', label: '模型脱敏', node: <ModelMode /> },
            { key: 'history', label: '历史记录', node: <HistoryPanel /> },
          ]} />
        </div>
      </div>
    </AppConfigProvider>
  );
}
