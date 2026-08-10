// src/migration.ts
// v1 一次性迁移（设计 §8.2）：
// - 首次启动把 localStorage 旧 customRules（CustomRule[]）迁移为初始 custom 用户库；
// - activeLibraries 默认 = ['general']，若迁移出自定义规则则追加 'custom'；
// - 写入 migratedV1 标记，保证只迁移一次。
import { loadJSON, saveJSON, STORAGE_KEYS } from './storage';
import type { CustomRule, RuleDef, RuleLibrary } from './engine/types';
import { oldCustomRuleToRuleDef } from './engine/customRule';

export interface MigrationResult {
  activeLibraries: string[];
  userLibraries: RuleLibrary[];
  migrated: boolean;
}

const DEFAULT_ACTIVE: string[] = ['general'];

/**
 * 读取并执行 v1 迁移。幂等：已迁移过则不再处理旧数据。
 * 返回本次应使用的 activeLibraries / userLibraries（未迁移时 userLibraries 为空，由调用方从 storage 恢复）。
 */
export function migrateV1(): MigrationResult {
  const already = loadJSON<boolean>(STORAGE_KEYS.migratedV1, false);
  if (already) {
    return { activeLibraries: DEFAULT_ACTIVE, userLibraries: [], migrated: false };
  }

  const oldCustom = loadJSON<CustomRule[]>(STORAGE_KEYS.customRules, []);
  let active = [...DEFAULT_ACTIVE];
  let userLibraries: RuleLibrary[] = [];

  if (Array.isArray(oldCustom) && oldCustom.length > 0) {
    const rules: RuleDef[] = oldCustom.map(oldCustomRuleToRuleDef);
    userLibraries = [
      {
        format: 'rulelib',
        version: '1.0',
        id: 'custom',
        name: '自定义规则库',
        author: 'user',
        description: '由旧版自定义规则迁移而来',
        domain: 'custom',
        builtin: false,
        rules,
      },
    ];
    active = [...DEFAULT_ACTIVE, 'custom'];
    // 兜底持久化（Tauri 环境另由上下文写磁盘）
    saveJSON(STORAGE_KEYS.userLibraries, userLibraries);
    // 旧 key 清理（保留 read 幂等无需删除，但显式清除避免混淆）
    saveJSON(STORAGE_KEYS.customRules, []);
  }

  saveJSON(STORAGE_KEYS.migratedV1, true);
  return { activeLibraries: active, userLibraries, migrated: userLibraries.length > 0 };
}
