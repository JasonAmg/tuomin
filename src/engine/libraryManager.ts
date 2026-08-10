// src/engine/libraryManager.ts
// 规则库管理：内置库（静态 import）+ 用户/导入库（内存缓存 + 应用数据目录持久化）。
// 提供激活库并集解析、导入按 id 合并、库 id 冲突重命名、导出。

import type { RuleDef, RuleLibrary, ResolvedRule, RiskLevel } from './types';
import { BUILTIN_LIBRARIES } from '../rules/builtin';
import { DEFAULT_TOKEN_KEY } from './tokenize';

/** 对外重新导出内置库（测试与上游消费方从本模块统一取用） */
export { BUILTIN_LIBRARIES } from '../rules/builtin';

/** 用户/导入库内存缓存（应用启动时由 loadUserLibrariesFromDisk 填充；测试可直接 setUserLibraries） */
let userLibrariesCache: RuleLibrary[] = [];

/**
 * 推断规则的风险等级（当 RuleDef.risk 缺省时）。
 * 依据：
 *  - finance / hr 域默认 yellow（内部敏感，脱敏可用）；
 *  - general 域中「身份信息 / 联系信息 / 位置信息」类属明确个人敏感信息，推断为 red；
 *  - general 域中「企业信息 / 业务数据 / 供应商合同」类属内部敏感，推断为 yellow；
 *  - 其余（如 general 的 IT资产）不推断，交由显式 risk 控制（避免对低风险规则过度告警）。
 */
export function inferRisk(def: RuleDef): RiskLevel | undefined {
  if (def.domain === 'finance' || def.domain === 'hr') return 'yellow';
  if (def.domain === 'general') {
    const redCats = ['身份信息', '联系信息', '位置信息'];
    if (redCats.includes(def.category)) return 'red';
    const yellowCats = ['企业信息', '业务数据', '供应商/合同'];
    if (yellowCats.includes(def.category)) return 'yellow';
  }
  return undefined;
}


export function setUserLibraries(libs: RuleLibrary[]): void {
  userLibrariesCache = libs;
}

export function getUserLibraries(): RuleLibrary[] {
  return userLibrariesCache;
}

/** 内置库（随包发布、只读） */
export function loadBuiltinLibraries(): RuleLibrary[] {
  return BUILTIN_LIBRARIES;
}

/**
 * 从应用数据目录读取用户/导入库（rulelib.<id>.json）。
 * 环境无 Tauri / 读取失败时静默返回空数组，绝不抛错。
 */
export async function loadUserLibrariesFromDisk(): Promise<RuleLibrary[]> {
  try {
    const { appDataDir } = await import('@tauri-apps/api/path');
    const { readDir, readTextFile } = await import('@tauri-apps/plugin-fs');
    const dir = await appDataDir();
    const entries = await readDir(dir);
    const libs: RuleLibrary[] = [];
    for (const entry of entries) {
      if (!entry.name || !entry.name.startsWith('rulelib.') || !entry.name.endsWith('.json')) continue;
      try {
        const text = await readTextFile(`${dir}/${entry.name}`);
        const parsed = JSON.parse(text) as RuleLibrary;
        if (parsed && parsed.format === 'rulelib' && Array.isArray(parsed.rules)) {
          libs.push(parsed);
        }
      } catch {
        // 单个文件损坏不影响其余
      }
    }
    userLibrariesCache = libs;
    return libs;
  } catch {
    // 非 Tauri 环境（如测试）或读取失败：返回空
    return [];
  }
}

/** 合并规则数组：按 id 合并，同名更新、新追加 */
export function mergeRules(existing: RuleDef[], incoming: RuleDef[]): { rules: RuleDef[]; updated: number; added: number } {
  const map = new Map<string, RuleDef>();
  for (const r of existing) map.set(r.id, r);
  let updated = 0;
  let added = 0;
  for (const r of incoming) {
    if (map.has(r.id)) {
      map.set(r.id, r);
      updated++;
    } else {
      map.set(r.id, r);
      added++;
    }
  }
  return { rules: Array.from(map.values()), updated, added };
}

/** 合并两个库：existing 为 undefined 视为新增库 */
export function mergeLibrary(existing: RuleLibrary | undefined, incoming: RuleLibrary): { lib: RuleLibrary; updated: number; added: number } {
  if (!existing) {
    const { rules, added } = mergeRules([], incoming.rules);
    return { lib: { ...incoming, rules }, updated: 0, added };
  }
  const { rules, updated, added } = mergeRules(existing.rules, incoming.rules);
  return {
    lib: {
      ...existing,
      rules,
      name: existing.name,
      description: existing.description ?? incoming.description,
    },
    updated,
    added,
  };
}

/** 激活库并集 → 编译后的 ResolvedRule[]（仅 enabled，按 priority 降序） */
export function resolveActiveRules(active: string[], globalTokenKey?: string): ResolvedRule[] {
  // 未显式设置密钥时使用内置默认密钥，保证替换模式开箱即用且可逆
  const key = globalTokenKey?.trim() ? globalTokenKey : DEFAULT_TOKEN_KEY;
  const all = [...loadBuiltinLibraries(), ...userLibrariesCache].filter((l) => active.includes(l.id));
  const out: ResolvedRule[] = [];
  for (const lib of all) {
    for (const r of lib.rules) {
      if (!r.enabled) continue;
      let regex: RegExp;
      try {
        regex = new RegExp(r.regex, r.flags);
      } catch {
        continue; // 正则无效跳过该规则
      }
      out.push({
        id: r.id,
        regex,
        strategy: r.strategy,
        params: {
          keepFront: r.keepFront,
          keepEnd: r.keepEnd,
          keepLocalFront: r.keepLocalFront,
          keepSegmentsFront: r.keepSegmentsFront,
          delimiter: r.delimiter,
          replaceWith: r.replaceWith,
        },
        fakeKind: r.fakeKind,
        tokenKey: r.tokenKey ?? (r.fakeKind || r.replaceWith ? undefined : key),
        captureGroup: r.captureGroup ?? 0,
        priority: r.priority,
        risk: r.risk ?? inferRisk(r),
        name: r.name,
      });
    }
  }
  out.sort((a, b) => b.priority - a.priority);
  return out;
}

export interface MergeResult {
  updated: number;
  added: number;
  libId: string;
}

/** 写出库到应用数据目录（rulelib.<id>.json）。无 Tauri 时静默跳过。 */
export async function exportLibrary(lib: RuleLibrary): Promise<void> {
  try {
    const { appDataDir } = await import('@tauri-apps/api/path');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const dir = await appDataDir();
    await writeTextFile(`${dir}/rulelib.${lib.id}.json`, JSON.stringify(lib, null, 2));
  } catch {
    // 非 Tauri 环境：忽略持久化
  }
}

/** 批量写出所有用户/导入库（best-effort，逐个静默失败不阻断）。 */
export async function persistUserLibraries(libs: RuleLibrary[]): Promise<void> {
  for (const lib of libs) {
    await exportLibrary(lib);
  }
}

/**
 * 导入库：按 id 合并。
 * - 若库 id 与现有库冲突：默认自动重命名（imported.<id> 或 <id>_n），避免覆盖用户/内置库。
 * - 规则级：按 id 合并（同名更新、新追加）。
 * - 落盘（best-effort），并同步更新内存缓存。
 */
export async function importLibrary(incoming: RuleLibrary, opts?: { allowRename?: boolean }): Promise<MergeResult> {
  const allowRename = opts?.allowRename ?? true;
  const userLibs = getUserLibraries();
  let libId = incoming.id;
  const conflict = userLibs.find((l) => l.id === libId);
  if (conflict && allowRename) {
    let candidate = `imported.${libId}`;
    let n = 2;
    while (userLibs.some((l) => l.id === candidate) || candidate === incoming.id) {
      candidate = `${incoming.id}_${n}`;
      n++;
    }
    libId = candidate;
  }
  const existing = userLibs.find((l) => l.id === libId);
  const { lib, updated, added } = mergeLibrary(existing, { ...incoming, id: libId });
  // 更新内存缓存
  const idx = userLibs.findIndex((l) => l.id === libId);
  if (idx >= 0) userLibs[idx] = lib;
  else userLibs.push(lib);
  setUserLibraries(userLibs);
  // 落盘（best-effort）
  await exportLibrary(lib);
  return { updated, added, libId };
}
