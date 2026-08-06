// src/context/AppConfigContext.tsx
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { BuiltinType, MaskMode, CustomRule, ColMode } from '../engine/types';
import { loadJSON, saveJSON, STORAGE_KEYS } from '../storage';

/** 共享配置：跨文本/文件/模型模式统一的状态（只存配置，不存内容） */
export interface AppConfig {
  selectedTypes: BuiltinType[];
  mode: MaskMode;
  customRules: CustomRule[];
  /** key = 文件绝对路径；value = 列索引 → 处理方式 */
  colConfigs: Record<string, Record<number, ColMode>>;
}

export interface AppConfigCtx extends AppConfig {
  setSelectedTypes: (t: BuiltinType[]) => void;
  setMode: (m: MaskMode) => void;
  setCustomRules: (r: CustomRule[]) => void;
  setColConfigsFor: (filePath: string, cfg: Record<number, ColMode>) => void;
}

/** 默认选中全部内置类型（文件模式按 RULES 全集处理） */
const DEFAULT_TYPES: BuiltinType[] = ['phone', 'idcard', 'bankcard', 'email', 'name', 'address', 'ip', 'plate', 'im', 'amount'];

const AppConfigContext = createContext<AppConfigCtx | null>(null);

export function AppConfigProvider({ children }: { children: ReactNode }): JSX.Element {
  // 初始化时从 localStorage 恢复；缺失/损坏走默认值（storage.ts 内部已容错）
  const [selectedTypes, setSelectedTypesState] = useState<BuiltinType[]>(() =>
    loadJSON<BuiltinType[]>(STORAGE_KEYS.selectedTypes, DEFAULT_TYPES),
  );
  const [mode, setModeState] = useState<MaskMode>(() =>
    loadJSON<MaskMode>(STORAGE_KEYS.mode, 'mask'),
  );
  const [customRules, setCustomRulesState] = useState<CustomRule[]>(() =>
    loadJSON<CustomRule[]>(STORAGE_KEYS.customRules, []),
  );
  const [colConfigs, setColConfigsState] = useState<Record<string, Record<number, ColMode>>>(() =>
    loadJSON<Record<string, Record<number, ColMode>>>(STORAGE_KEYS.colConfigs, {}),
  );

  // 每次变更同步持久化（只存配置，不存内容）
  const setSelectedTypes = (t: BuiltinType[]): void => {
    setSelectedTypesState(t);
    saveJSON(STORAGE_KEYS.selectedTypes, t);
  };
  const setMode = (m: MaskMode): void => {
    setModeState(m);
    saveJSON(STORAGE_KEYS.mode, m);
  };
  const setCustomRules = (r: CustomRule[]): void => {
    setCustomRulesState(r);
    saveJSON(STORAGE_KEYS.customRules, r);
  };
  const setColConfigsFor = (filePath: string, cfg: Record<number, ColMode>): void => {
    setColConfigsState((prev) => {
      const next = { ...prev, [filePath]: cfg };
      saveJSON(STORAGE_KEYS.colConfigs, next);
      return next;
    });
  };

  const value = useMemo<AppConfigCtx>(
    () => ({ selectedTypes, mode, customRules, colConfigs, setSelectedTypes, setMode, setCustomRules, setColConfigsFor }),
    [selectedTypes, mode, customRules, colConfigs],
  );

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

/** 读取共享配置；必须在 AppConfigProvider 内使用 */
export function useAppConfig(): AppConfigCtx {
  const ctx = useContext(AppConfigContext);
  if (!ctx) {
    throw new Error('useAppConfig 必须在 <AppConfigProvider> 内使用');
  }
  return ctx;
}
