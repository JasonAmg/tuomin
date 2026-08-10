// src/context/AppConfigContext.tsx
import { createContext, useContext, useMemo, useState, useEffect, type ReactNode } from 'react';
import type { MaskMode, ColMode, RuleLibrary } from '../engine/types';
import type { RiskState } from '../engine/dataRisk';
import { EMPTY_RISK } from '../engine/dataRisk';
import { loadJSON, saveJSON, STORAGE_KEYS } from '../storage';
import { migrateV1 } from '../migration';
import {
  setUserLibraries as setEngineUserLibraries,
  persistUserLibraries,
} from '../engine/libraryManager';

/** 共享配置：跨文本/文件/模型模式统一的状态（只存配置，不存内容） */
export interface AppConfig {
  /** 激活的库 id 列表（取代旧 selectedTypes 勾选模型） */
  activeLibraries: string[];
  /** 用户/导入库（custom + 导入命名空间），随应用数据目录持久化 */
  userLibraries: RuleLibrary[];
  mode: MaskMode;
  /** key = 文件绝对路径；value = 列索引 → 处理方式 */
  colConfigs: Record<string, Record<number, ColMode>>;
  /** 用户列规则库：key = 列名（大小写不敏感），value = 处理方式；加载表格时优先匹配 */
  colRules: Record<string, ColMode>;
  /** 替换模式全局密钥：用于可逆替换（tokenization）；空字符串表示不启用 */
  tokenKey: string;
  /** 实时红黄绿灯风险状态（文本输入时联动） */
  liveRisk: RiskState;
}

export interface AppConfigCtx extends AppConfig {
  setActiveLibraries: (ids: string[] | ((prev: string[]) => string[])) => void;
  toggleLibrary: (id: string) => void;
  setUserLibraries: (libs: RuleLibrary[] | ((prev: RuleLibrary[]) => RuleLibrary[])) => void;
  setMode: (m: MaskMode) => void;
  setColConfigsFor: (filePath: string, cfg: Record<number, ColMode>) => void;
  setColRule: (header: string, mode: ColMode) => void;
  removeColRule: (header: string) => void;
  setTokenKey: (key: string) => void;
  /** 更新实时风险状态（文本模式输入时调用） */
  setLiveRisk: (r: RiskState) => void;
}

const DEFAULT_ACTIVE: string[] = ['general'];

const AppConfigContext = createContext<AppConfigCtx | null>(null);

export function AppConfigProvider({ children }: { children: ReactNode }): JSX.Element {
  // 启动时执行一次性 v1 迁移（幂等）
  const m = useMemo(() => migrateV1(), []);

  const [activeLibraries, setActiveLibrariesState] = useState<string[]>(() =>
    m.migrated ? m.activeLibraries : loadJSON<string[]>(STORAGE_KEYS.activeLibraries, DEFAULT_ACTIVE),
  );
  const [userLibraries, setUserLibrariesState] = useState<RuleLibrary[]>(() =>
    m.migrated ? m.userLibraries : loadJSON<RuleLibrary[]>(STORAGE_KEYS.userLibraries, []),
  );
  const [mode, setModeState] = useState<MaskMode>(() => loadJSON<MaskMode>(STORAGE_KEYS.mode, 'mask'));
  const [colConfigs, setColConfigsState] = useState<Record<string, Record<number, ColMode>>>(() =>
    loadJSON<Record<string, Record<number, ColMode>>>(STORAGE_KEYS.colConfigs, {}),
  );
  const [colRules, setColRulesState] = useState<Record<string, ColMode>>(() =>
    loadJSON<Record<string, ColMode>>(STORAGE_KEYS.colRules, {}),
  );
  const [tokenKey, setTokenKeyState] = useState<string>(() =>
    loadJSON<string>(STORAGE_KEYS.tokenKey, ''),
  );
  const [liveRisk, setLiveRiskState] = useState<RiskState>(() => EMPTY_RISK);

  // 同步引擎内存缓存（resolveActiveRules 读取它）
  useEffect(() => {
    setEngineUserLibraries(userLibraries);
  }, [userLibraries]);

  // 持久化
  const setActiveLibraries = (ids: string[] | ((prev: string[]) => string[])): void => {
    setActiveLibrariesState((prev) => {
      const next = typeof ids === 'function' ? ids(prev) : ids;
      saveJSON(STORAGE_KEYS.activeLibraries, next);
      return next;
    });
  };
  const toggleLibrary = (id: string): void => {
    setActiveLibraries((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };
  const setUserLibraries = (libs: RuleLibrary[] | ((prev: RuleLibrary[]) => RuleLibrary[])): void => {
    setUserLibrariesState((prev) => {
      const next = typeof libs === 'function' ? libs(prev) : libs;
      saveJSON(STORAGE_KEYS.userLibraries, next);
      // 磁盘持久化（best-effort，Tauri 环境生效；非 Tauri 静默忽略）
      void persistUserLibraries(next);
      return next;
    });
  };
  const setMode = (m: MaskMode): void => {
    setModeState(m);
    saveJSON(STORAGE_KEYS.mode, m);
  };
  const setColConfigsFor = (filePath: string, cfg: Record<number, ColMode>): void => {
    setColConfigsState((prev) => {
      const next = { ...prev, [filePath]: cfg };
      saveJSON(STORAGE_KEYS.colConfigs, next);
      return next;
    });
  };
  const setColRule = (header: string, mode: ColMode): void => {
    const key = header.trim();
    if (!key) return;
    setColRulesState((prev) => {
      const next = { ...prev, [key]: mode };
      saveJSON(STORAGE_KEYS.colRules, next);
      return next;
    });
  };
  const removeColRule = (header: string): void => {
    const key = header.trim();
    setColRulesState((prev) => {
      const { [key]: _, ...rest } = prev;
      saveJSON(STORAGE_KEYS.colRules, rest);
      return rest;
    });
  };
  const setTokenKey = (key: string): void => {
    setTokenKeyState(key);
    saveJSON(STORAGE_KEYS.tokenKey, key);
  };
  const setLiveRisk = (r: RiskState): void => {
    setLiveRiskState(r);
  };

  const value = useMemo<AppConfigCtx>(
    () => ({ activeLibraries, userLibraries, mode, colConfigs, colRules, tokenKey, liveRisk, setActiveLibraries, toggleLibrary, setUserLibraries, setMode, setColConfigsFor, setColRule, removeColRule, setTokenKey, setLiveRisk }),
    [activeLibraries, userLibraries, mode, colConfigs, colRules, tokenKey, liveRisk],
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
