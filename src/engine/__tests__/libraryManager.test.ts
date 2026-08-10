// src/engine/__tests__/libraryManager.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import {
  BUILTIN_LIBRARIES,
  loadBuiltinLibraries,
  resolveActiveRules,
  mergeRules,
  mergeLibrary,
  importLibrary,
  setUserLibraries,
  getUserLibraries,
} from '../libraryManager';
import { maskText } from '../masker';
import type { RuleDef, RuleLibrary } from '../types';

beforeEach(() => {
  setUserLibraries([]); // 隔离：每个用例从空用户库开始
});

describe('内置库', () => {
  it('包含 general/finance/it/hr 四个库', () => {
    const ids = BUILTIN_LIBRARIES.map((l) => l.id).sort();
    expect(ids).toEqual(['finance', 'general', 'hr', 'it']);
    expect(loadBuiltinLibraries()).toHaveLength(4);
  });
  it('内置库规则非空且字段完整', () => {
    for (const lib of BUILTIN_LIBRARIES) {
      expect(lib.rules.length).toBeGreaterThan(0);
      for (const r of lib.rules) {
        expect(r.id).toBeTruthy();
        expect(r.regex).toBeTruthy();
        expect(r.strategy).toBeTruthy();
      }
    }
  });
});

describe('resolveActiveRules', () => {
  it('仅激活 general 时返回通用库全部规则（按 priority 降序）', () => {
    const rules = resolveActiveRules(['general']);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules[0].id).toBe('gen.idcard'); // priority 100 最高
    expect(rules.every((r) => r.regex instanceof RegExp)).toBe(true);
  });
  it('激活多个库取并集', () => {
    const rules = resolveActiveRules(['general', 'finance']);
    const ids = rules.map((r) => r.id);
    expect(ids).toContain('gen.idcard');
    expect(ids).toContain('fin.bankaccount');
  });
  it('未激活的库不被包含', () => {
    const rules = resolveActiveRules([]);
    expect(rules).toHaveLength(0);
  });
});

describe('mergeRules / mergeLibrary', () => {
  const a: RuleDef = { id: 'custom.a', name: 'A', domain: 'custom', category: 'x', regex: 'a', flags: 'g', strategy: 'maskAll', priority: 1, enabled: true, builtin: false };
  const a2: RuleDef = { ...a, name: 'A2' };
  const b: RuleDef = { ...a, id: 'custom.b', name: 'B' };

  it('mergeRules 同名更新、新追加', () => {
    const { rules, updated, added } = mergeRules([a], [a2, b]);
    expect(rules).toHaveLength(2);
    expect(updated).toBe(1);
    expect(added).toBe(1);
    expect(rules.find((r) => r.id === 'custom.a')!.name).toBe('A2');
  });
  it('mergeLibrary 无 existing 视为新增库', () => {
    const { lib, added } = mergeLibrary(undefined, { format: 'rulelib', version: '1.0', id: 'my', name: '我的', author: 'x', domain: 'custom', builtin: false, rules: [a] });
    expect(lib.id).toBe('my');
    expect(added).toBe(1);
  });
});

describe('importLibrary 按 id 合并 + 冲突重命名', () => {
  const makeLib = (id: string, rules: RuleDef[]): RuleLibrary => ({
    format: 'rulelib', version: '1.0', id, name: id, author: 'x', domain: 'custom', builtin: false, rules,
  });
  const a: RuleDef = { id: 'custom.a', name: 'A', domain: 'custom', category: 'x', regex: 'a', flags: 'g', strategy: 'maskAll', priority: 1, enabled: true, builtin: false };
  const b: RuleDef = { ...a, id: 'custom.b', name: 'B' };

  it('allowRename=false 时按 id 合并到现有库（更新+追加）', async () => {
    await importLibrary(makeLib('my', [a]));
    const res = await importLibrary(makeLib('my', [a, b]), { allowRename: false });
    expect(res.libId).toBe('my');
    expect(res.updated).toBe(1);
    expect(res.added).toBe(1);
    const my = getUserLibraries().find((l) => l.id === 'my')!;
    expect(my.rules).toHaveLength(2);
  });

  it('库 id 冲突时自动重命名', async () => {
    await importLibrary(makeLib('my', [a]));
    const res = await importLibrary(makeLib('my', [b])); // 再次导入同 id
    expect(res.libId).toBe('imported.my');
    expect(getUserLibraries().some((l) => l.id === 'my')).toBe(true);
    expect(getUserLibraries().some((l) => l.id === 'imported.my')).toBe(true);
  });
});

describe('端到端：captureGroup 仅掩码捕获组', () => {
  it('password= 字面量保留，仅值被掩码', () => {
    const rules = resolveActiveRules(['general']);
    const r = maskText('password=hunter2 and user=foo', { rules, mode: 'mask' });
    expect(r.text).toBe('password=******* and user=foo');
  });
  it('keepDomain：邮箱仅本地部分打星', () => {
    const rules = resolveActiveRules(['general']);
    const r = maskText('email alice@b.com done', { rules, mode: 'mask' });
    expect(r.text).toBe('email a****@b.com done');
  });
  it('激活 finance 可识别上下文限定的发票号码', () => {
    const rules = resolveActiveRules(['finance']);
    const r = maskText('发票号码: 12345678 完毕', { rules, mode: 'mask' });
    expect(r.text).toBe('发票号码: *****678 完毕');
  });
});
