// src/storage.ts
// localStorage 封装：key 统一带 `dm.` 前缀，只存配置/元数据，绝不存敏感内容。
// 所有读写均 try/catch 容错：key 缺失、JSON 损坏、隐私模式/存储满等异常一律回退，
// 绝不向上抛出导致业务中断。

/** 预定义的存储 key（统一 `dm.` 前缀，避免与其他应用冲突） */
export const STORAGE_KEYS = {
  // —— 遗留（迁移期保留，新 UI 不再使用 selectedTypes/customRules） ——
  selectedTypes: 'dm.selectedTypes',
  customRules: 'dm.customRules',
  // —— 规则库模型 ——
  mode: 'dm.mode',
  activeLibraries: 'dm.activeLibraries',
  userLibraries: 'dm.userLibraries', // 非 Tauri 环境下的用户/导入库兜底持久化
  migratedV1: 'dm.migratedV1',
  // —— 其他 ——
  colConfigs: 'dm.colConfigs',
  colRules: 'dm.colRules',
  tokenKey: 'dm.tokenKey',
  history: 'dm.history',
  log: 'dm.log',
} as const;

/**
 * 读取并解析 JSON。
 * @param key 完整 key（含 `dm.` 前缀，建议使用 STORAGE_KEYS）
 * @param fallback key 不存在或解析失败时返回的默认值
 */
export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/**
 * 序列化并写入。写入失败（存储满/隐私模式等）时静默忽略，不影响主流程。
 */
export function saveJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 静默降级：配置持久化失败不应阻断脱敏主流程
  }
}

/** 删除指定 key。key 不存在或存储不可用时静默忽略。 */
export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // 静默忽略
  }
}
