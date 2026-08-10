// src/components/LibraryManager.tsx
// 规则库管理面板（取代旧 RuleManager）：
// - 多库：内置库（general/finance/it/hr，只读）+ 用户/导入库（custom + imported.*，可编辑/删除）；
// - 库级激活开关（activeLibraries）；
// - 规则列表：可滚动、按 category 折叠、可搜索（用户明确要求的"很长很长"优化）；
// - 自定义库规则：保留旧 RuleManager 的友好编辑（关键字/长度/前缀/后缀/正则 + 掩码/替换）；
// - 导入/导出：单库 JSON 导入（按 id 合并/重命名）、单库导出下载。
import { useMemo, useState, type ReactNode } from 'react';
import type { MaskStrategy, RuleDef, RuleLibrary } from '../engine/types';
import { loadBuiltinLibraries, importLibrary, getUserLibraries } from '../engine/libraryManager';
import { useAppConfig } from '../context/AppConfigContext';

const STRATEGY_LABELS: Record<MaskStrategy, string> = {
  maskAll: '整段打码',
  keepFront: '保留前N',
  keepEnd: '保留后N',
  maskMiddle: '保留前后',
  replace: '替换',
  redact: '置空',
  keepDomain: '保留域名',
  keepSegmentsFront: '保留前N段',
  maskAmount: '金额保留',
  maskName: '姓名保留',
};

/** 友好规则类型（普通用户隐藏正则，仅高级模式暴露） */
const RULE_KINDS: { value: string; label: string; placeholder: string }[] = [
  { value: 'keyword', label: '包含关键字', placeholder: '如：订单号' },
  { value: 'digits', label: '固定长度数字', placeholder: '如：6' },
  { value: 'alnum', label: '固定长度字母+数字', placeholder: '如：8' },
  { value: 'prefix', label: '以前缀开头', placeholder: '如：NO.' },
  { value: 'suffix', label: '以后缀结尾', placeholder: '如：@company' },
  { value: 'regex', label: '高级（正则）', placeholder: '如 \\d{6}' },
];

type RuleKind = (typeof RULE_KINDS)[number]['value'];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 把简单规则的值转换成底层正则源码 */
function buildPattern(kind: RuleKind, value: string): string {
  const v = value.trim();
  if (!v) return '';
  const tail = '[^\\s,，.。;；]+';
  switch (kind) {
    case 'keyword':
      return `${escapeRegExp(v)}${tail}`;
    case 'digits': {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return '';
      return `\\d{${n}}`;
    }
    case 'alnum': {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return '';
      return `[A-Za-z0-9]{${n}}`;
    }
    case 'prefix':
      return `${escapeRegExp(v)}${tail}`;
    case 'suffix':
      return `${tail}${escapeRegExp(v)}`;
    case 'regex':
    default:
      return v;
  }
}

function nextId(): string {
  return `custom.rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function emptyRule(): RuleDef {
  return {
    id: nextId(),
    name: '',
    domain: 'custom',
    category: '自定义',
    regex: '',
    flags: 'g',
    strategy: 'maskMiddle',
    keepFront: 3,
    keepEnd: 4,
    priority: 200,
    enabled: true,
    builtin: false,
  };
}

/** 单条自定义规则的友好编辑行 */
function RuleEditor({
  rule,
  onChange,
  onRemove,
}: {
  rule: RuleDef;
  onChange: (r: RuleDef) => void;
  onRemove: () => void;
}): ReactNode {
  const [kind, setKind] = useState<RuleKind>('keyword');
  const [simpleValue, setSimpleValue] = useState('');
  const isReplace = rule.strategy === 'replace';

  const applyKind = (k: RuleKind, val: string) => {
    setKind(k);
    setSimpleValue(val);
    if (k !== 'regex') {
      const pattern = buildPattern(k, val);
      onChange({ ...rule, regex: pattern });
    }
  };

  return (
    <div className="border rounded p-2 flex flex-col gap-1.5 bg-white">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={rule.enabled}
          onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
          title="启用该规则"
        />
        <input
          className="border rounded px-2 py-1 text-sm flex-1"
          placeholder="规则名称（如：订单号）"
          value={rule.name}
          onChange={(e) => onChange({ ...rule, name: e.target.value })}
        />
        <select
          className="border rounded px-1 py-1 text-xs"
          value={isReplace ? 'replace' : 'mask'}
          onChange={(e) => {
            const rep = e.target.value === 'replace';
            onChange(rep ? { ...rule, strategy: 'replace', replaceWith: rule.replaceWith ?? '[已脱敏]' } : { ...rule, strategy: 'maskMiddle', keepFront: rule.keepFront ?? 3, keepEnd: rule.keepEnd ?? 4 });
          }}
        >
          <option value="mask">掩码</option>
          <option value="replace">替换</option>
        </select>
        <button
          type="button"
          className="border border-red-300 text-red-500 px-2 py-0.5 rounded text-xs hover:bg-red-50"
          onClick={onRemove}
        >
          删除
        </button>
      </div>
      <div className="flex items-center gap-2">
        <select
          className="border rounded px-1 py-1 text-xs shrink-0"
          value={kind}
          onChange={(e) => applyKind(e.target.value as RuleKind, simpleValue)}
        >
          {RULE_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        {kind === 'regex' ? (
          <input
            className="border rounded px-2 py-1 text-sm font-mono flex-1"
            placeholder={RULE_KINDS.find((k) => k.value === 'regex')!.placeholder}
            value={rule.regex}
            onChange={(e) => onChange({ ...rule, regex: e.target.value })}
          />
        ) : (
          <input
            className="border rounded px-2 py-1 text-sm flex-1"
            placeholder={RULE_KINDS.find((k) => k.value === kind)?.placeholder ?? ''}
            value={simpleValue}
            onChange={(e) => applyKind(kind, e.target.value)}
          />
        )}
      </div>
      {isReplace ? (
        <div className="flex items-center gap-2 text-xs text-gray-600">
          <span>替换为</span>
          <input
            className="border rounded px-2 py-1 text-sm flex-1"
            placeholder="替换后的固定文本"
            value={rule.replaceWith ?? ''}
            onChange={(e) => onChange({ ...rule, replaceWith: e.target.value })}
          />
        </div>
      ) : (
        <div className="flex items-center gap-2 text-xs text-gray-600">
          <span>保留前</span>
          <input
            type="number"
            min={0}
            className="border rounded px-1 py-0.5 w-16"
            value={rule.keepFront ?? 0}
            onChange={(e) => onChange({ ...rule, keepFront: Math.max(0, Number(e.target.value) || 0) })}
          />
          <span>保留后</span>
          <input
            type="number"
            min={0}
            className="border rounded px-1 py-0.5 w-16"
            value={rule.keepEnd ?? 0}
            onChange={(e) => onChange({ ...rule, keepEnd: Math.max(0, Number(e.target.value) || 0) })}
          />
          <span className="text-gray-400">（中间替换为 *）</span>
        </div>
      )}
      {rule.regex && !isValidRegex(rule.regex) && <div className="text-xs text-red-600">正则表达式无效</div>}
    </div>
  );
}

function isValidRegex(s: string): boolean {
  try {
    new RegExp(s);
    return true;
  } catch {
    return false;
  }
}

/** 规则行（只读展示；用户库可点编辑进入 RuleEditor） */
function RuleRow({ rule, onEdit }: { rule: RuleDef; onEdit?: () => void }): ReactNode {
  return (
    <div
      className={`flex items-center gap-2 text-xs px-2 py-1 hover:bg-gray-50 rounded ${onEdit ? 'cursor-pointer' : ''}`}
      onClick={onEdit}
      title={onEdit ? '点击编辑' : undefined}
    >
      <span className="font-medium text-gray-700 truncate max-w-[40%]">{rule.name}</span>
      <span className="text-gray-400 font-mono truncate">{rule.id}</span>
      <span className="ml-auto text-gray-500 whitespace-nowrap">{STRATEGY_LABELS[rule.strategy] ?? rule.strategy}</span>
      {!rule.enabled && <span className="text-amber-500">已停用</span>}
      {onEdit && <span className="text-blue-500 text-[10px]">编辑</span>}
    </div>
  );
}

function slugify(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

function newLibrary(name: string): RuleLibrary {
  const slug = slugify(name) || 'lib';
  return {
    format: 'rulelib',
    version: '1.0',
    id: `user.${slug}_${Date.now().toString(36)}`,
    name,
    author: 'user',
    domain: 'custom',
    builtin: false,
    rules: [],
  };
}

/** 将内置库深拷贝为可编辑的用户库副本（fork），保留原始规则 id 以便覆盖 */
function forkBuiltinLib(lib: RuleLibrary): RuleLibrary {
  return {
    ...lib,
    id: `user.${lib.id}`,
    name: `${lib.name}（可编辑）`,
    builtin: false,
    rules: lib.rules.map((r) => ({ ...r, builtin: false })),
  };
}

export default function LibraryManager() {
  const { activeLibraries, toggleLibrary, setActiveLibraries, userLibraries, setUserLibraries } = useAppConfig();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [importMsg, setImportMsg] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creatingLib, setCreatingLib] = useState(false);
  const [newLibName, setNewLibName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const builtin = useMemo(() => loadBuiltinLibraries(), []);
  const allLibraries = useMemo<RuleLibrary[]>(() => [...builtin, ...userLibraries], [builtin, userLibraries]);

  /** 已被 fork 的内置库 id 集合（存在 user.<id> 副本时，隐藏原内置库） */
  const forkedBuiltinIds = useMemo(() => {
    const set = new Set<string>();
    for (const ul of userLibraries) {
      if (ul.id.startsWith('user.')) {
        const originalId = ul.id.slice(5);
        if (builtin.some((b) => b.id === originalId)) set.add(originalId);
      }
    }
    return set;
  }, [userLibraries, builtin]);

  /** 显示的库列表：内置库已 fork 后隐藏原库，只显示可编辑副本 */
  const visibleLibraries = useMemo(
    () => allLibraries.filter((lib) => !(lib.builtin && forkedBuiltinIds.has(lib.id))),
    [allLibraries, forkedBuiltinIds],
  );

  const q = query.trim().toLowerCase();

  const toggleExpand = (id: string) => setExpanded((p) => ({ ...p, [id]: !p[id] }));

  /** 过滤某库规则（搜索）；无搜索时返回全部 */
  const filterRules = (lib: RuleLibrary): RuleDef[] => {
    if (!q) return lib.rules;
    return lib.rules.filter((r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q));
  };

  const isLibExpanded = (lib: RuleLibrary): boolean => {
    if (q) return filterRules(lib).length > 0; // 搜索时自动展开有命中的库
    return expanded[lib.id] ?? false;
  };

  /** 按 category 分组 */
  const groupByCategory = (rules: RuleDef[]): Record<string, RuleDef[]> => {
    const g: Record<string, RuleDef[]> = {};
    for (const r of rules) (g[r.category] ??= []).push(r);
    return g;
  };

  // —— 用户库管理 ——
  const ensureCustomLib = () => {
    setUserLibraries((prev) => {
      if (prev.some((l) => l.id === 'custom')) return prev;
      const custom: RuleLibrary = { format: 'rulelib', version: '1.0', id: 'custom', name: '自定义规则库', author: 'user', domain: 'custom', builtin: false, rules: [] };
      return [...prev, custom];
    });
    setActiveLibraries((prev) => prev.includes('custom') ? prev : [...prev, 'custom']);
  };

  const createLibrary = () => {
    const name = newLibName.trim();
    if (!name) return;
    const lib = newLibrary(name);
    setUserLibraries([...userLibraries, lib]);
    setActiveLibraries([...activeLibraries, lib.id]);
    setExpanded((p) => ({ ...p, [lib.id]: true }));
    setNewLibName('');
    setCreatingLib(false);
  };

  const cancelCreateLibrary = () => {
    setNewLibName('');
    setCreatingLib(false);
  };

  const confirmDeleteLibrary = (lib: RuleLibrary) => {
    setUserLibraries((prev) => prev.filter((l) => l.id !== lib.id));
    setActiveLibraries((prev) => prev.filter((id) => id !== lib.id));
    setDeletingId(null);
  };

  const cancelDeleteLibrary = () => setDeletingId(null);

  /**
   * 确保内置库存在可编辑副本（fork）。
   * - 若 fork 已存在，直接返回 fork id；
   * - 否则创建 fork，停用原内置库，激活 fork。
   * 返回可编辑库的 id。
   */
  const ensureFork = (lib: RuleLibrary): string => {
    const forkId = `user.${lib.id}`;
    // 使用函数式更新避免 stale closure
    let alreadyExists = false;
    setUserLibraries((prev) => {
      const existing = prev.find((l) => l.id === forkId);
      if (existing) {
        alreadyExists = true;
        return prev;
      }
      const forked = forkBuiltinLib(lib);
      return [...prev, forked];
    });
    if (!alreadyExists) {
      // 停用原内置库，激活 fork
      setActiveLibraries((prev) => {
        const next = prev.filter((id) => id !== lib.id);
        if (!next.includes(forkId)) next.push(forkId);
        return next;
      });
      setExpanded((p) => ({ ...p, [forkId]: true }));
    }
    return forkId;
  };

  const addRule = (lib: RuleLibrary) => {
    const newRule = emptyRule();
    if (lib.builtin) {
      const forkId = `user.${lib.id}`;
      // 一次性完成：fork（如不存在）+ 追加新规则
      setUserLibraries((prev) => {
        const existing = prev.find((l) => l.id === forkId);
        if (existing) {
          return prev.map((l) => (l.id === forkId ? { ...l, rules: [...l.rules, newRule] } : l));
        }
        const forked = forkBuiltinLib(lib);
        forked.rules = [...forked.rules, newRule];
        return [...prev, forked];
      });
      setActiveLibraries((prev) => {
        const next = prev.filter((id) => id !== lib.id);
        if (!next.includes(forkId)) next.push(forkId);
        return next;
      });
      setExpanded((p) => ({ ...p, [forkId]: true }));
      setEditingId(newRule.id);
      return;
    }
    // 用户库：直接追加
    ensureCustomLib();
    const targetId = lib.id === 'custom' || userLibraries.some((l) => l.id === lib.id) ? lib.id : 'custom';
    setUserLibraries((prev) => {
      const target = prev.find((l) => l.id === targetId);
      const rules = [...(target?.rules ?? []), newRule];
      return prev.map((l) => (l.id === targetId ? { ...l, rules } : l));
    });
    setEditingId(newRule.id);
    setExpanded((p) => ({ ...p, [targetId]: true }));
  };

  const editRule = (libId: string, ruleId: string, r: RuleDef) => {
    setUserLibraries((prev) =>
      prev.map((l) => (l.id === libId ? { ...l, rules: l.rules.map((x) => (x.id === ruleId ? r : x)) } : l)),
    );
  };

  const removeRule = (libId: string, ruleId: string) => {
    setUserLibraries((prev) =>
      prev.map((l) => (l.id === libId ? { ...l, rules: l.rules.filter((x) => x.id !== ruleId) } : l)),
    );
  };

  // —— 导入 ——
  const onImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as RuleLibrary;
      if (!parsed || parsed.format !== 'rulelib' || !Array.isArray(parsed.rules)) {
        setImportMsg('文件格式不正确：需为 rulelib 格式的 JSON（含 rules 数组）');
        return;
      }
      const res = await importLibrary(parsed);
      setUserLibraries(getUserLibraries());
      if (!activeLibraries.includes(res.libId)) setActiveLibraries([...activeLibraries, res.libId]);
      setImportMsg(`已导入「${parsed.name}」→ 库 id: ${res.libId}（更新 ${res.updated} / 新增 ${res.added}）`);
    } catch (e) {
      setImportMsg(`导入失败：${String(e)}`);
    }
  };

  // —— 导出 ——
  const exportLib = (lib: RuleLibrary) => {
    const blob = new Blob([JSON.stringify(lib, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rulelib.${lib.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border rounded p-2 flex flex-col gap-2 bg-white h-full min-h-0">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-gray-600">规则库（{allLibraries.length}）</span>
        <input
          className="border rounded px-2 py-1 text-xs flex-1"
          placeholder="搜索规则名称 / id…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {creatingLib ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              className="border rounded px-2 py-0.5 text-xs w-32"
              placeholder="规则库名称"
              value={newLibName}
              onChange={(e) => setNewLibName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') createLibrary();
                if (e.key === 'Escape') cancelCreateLibrary();
              }}
            />
            <button
              type="button"
              className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50"
              onClick={createLibrary}
            >
              确认
            </button>
            <button
              type="button"
              className="border px-2 py-0.5 rounded text-xs text-gray-500 hover:bg-gray-50"
              onClick={cancelCreateLibrary}
            >
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50"
            onClick={() => setCreatingLib(true)}
          >
            新建库
          </button>
        )}
        <label className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50 cursor-pointer">
          导入
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImportFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {importMsg && <div className="text-xs text-blue-600 bg-blue-50 rounded px-2 py-1">{importMsg}</div>}

      {/* 可滚动库列表 */}
      <div className="overflow-auto flex-1 min-h-0 flex flex-col gap-2 pr-1">
        {visibleLibraries.map((lib) => {
          const matched = filterRules(lib);
          if (q && matched.length === 0) return null;
          const isUserLib = !lib.builtin;
          const isActive = activeLibraries.includes(lib.id);
          const expandedNow = isLibExpanded(lib);
          const groups = groupByCategory(matched);
          return (
            <div key={lib.id} className="border rounded p-2 bg-gray-50 flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={() => toggleLibrary(lib.id)}
                  title={lib.builtin ? '激活/停用内置库' : '激活/停用用户库'}
                />
                <span className="text-sm font-medium">{lib.name}</span>
                <span className="text-[10px] px-1 rounded bg-gray-200 text-gray-600">{lib.domain}</span>
                {lib.builtin && <span className="text-[10px] px-1 rounded bg-blue-100 text-blue-600">内置</span>}
                {!lib.builtin && lib.id.startsWith('user.') && builtin.some((b) => b.id === lib.id.slice(5)) && (
                  <span className="text-[10px] px-1 rounded bg-green-100 text-green-600">可编辑副本</span>
                )}
                <span className="text-[10px] text-gray-400">{matched.length} 规则</span>
                <button
                  type="button"
                  className="ml-auto text-xs text-gray-500 hover:text-gray-700"
                  onClick={() => toggleExpand(lib.id)}
                >
                  {expandedNow ? '收起' : '展开'}
                </button>
                {isUserLib &&
                  (deletingId === lib.id ? (
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-red-600">确定删除？</span>
                      <button
                        type="button"
                        className="text-xs border border-red-500 text-red-600 px-1.5 py-0.5 rounded hover:bg-red-50"
                        onClick={() => confirmDeleteLibrary(lib)}
                      >
                        确认
                      </button>
                      <button
                        type="button"
                        className="text-xs border px-1.5 py-0.5 rounded text-gray-500 hover:bg-gray-50"
                        onClick={cancelDeleteLibrary}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="text-xs border border-red-300 text-red-500 px-1.5 py-0.5 rounded hover:bg-red-50"
                      onClick={() => setDeletingId(lib.id)}
                      title="删除该规则库"
                    >
                      删除
                    </button>
                  ))}
                <button
                  type="button"
                  className="text-xs border px-1.5 py-0.5 rounded hover:bg-white"
                  onClick={() => exportLib(lib)}
                  title="导出为 JSON"
                >
                  导出
                </button>
              </div>
              {lib.description && <div className="text-[10px] text-gray-400">{lib.description}</div>}

              {expandedNow && (
                <div className="flex flex-col gap-1 mt-1">
                  {Object.entries(groups).map(([cat, rules]) => (
                    <div key={cat}>
                      <div className="text-[10px] font-semibold text-gray-500 mt-1">{cat}</div>
                      {rules.map((r) => {
                        if (isUserLib && (editingId === r.id || !r.name)) {
                          return (
                            <RuleEditor
                              key={r.id}
                              rule={r}
                              onChange={(nr) => editRule(lib.id, r.id, nr)}
                              onRemove={() => {
                                removeRule(lib.id, r.id);
                                setEditingId(null);
                              }}
                            />
                          );
                        }
                        return (
                          <RuleRow
                            key={r.id}
                            rule={r}
                            onEdit={() => {
                              if (lib.builtin) {
                                // fork 后 editingId 与 fork 副本中的同 id 规则匹配
                                // ensureFork 会展开副本库；下一帧渲染时副本库的规则会进入 RuleEditor
                                ensureFork(lib);
                                setEditingId(r.id);
                              } else {
                                setEditingId(r.id);
                              }
                            }}
                          />
                        );
                      })}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50 self-start mt-1"
                    onClick={() => addRule(lib)}
                  >
                    + 添加规则
                  </button>
                </div>
              )}
              {!expandedNow && (
                <button
                  type="button"
                  className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50 self-start"
                  onClick={() => {
                    setExpanded((p) => ({ ...p, [lib.id]: true }));
                    addRule(lib);
                  }}
                >
                  + 添加规则
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
