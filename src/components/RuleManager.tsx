// src/components/RuleManager.tsx
// 自定义规则管理（受控组件）：对普通用户隐藏正则，提供关键字/长度/前缀/后缀等常见模式，
// 仅在“高级（正则）”模式下才暴露 pattern。所有简单模式最终仍编译为 RegExp，保持引擎不变。
import { useState, type ReactNode } from 'react';
import type { CustomRule, CustomRuleKind, MaskMode, MaskSpanDetail } from '../engine/types';
import { compileCustomRule } from '../engine/customRule';
import { maskText } from '../engine/masker';

interface RuleManagerProps {
  rules: CustomRule[];
  onChange: (rules: CustomRule[]) => void;
}

const RULE_KINDS: { value: CustomRuleKind; label: string; placeholder: string }[] = [
  { value: 'keyword', label: '包含关键字', placeholder: '如：订单号' },
  { value: 'digits', label: '固定长度数字', placeholder: '如：6' },
  { value: 'alnum', label: '固定长度字母+数字', placeholder: '如：8' },
  { value: 'prefix', label: '以前缀开头', placeholder: '如：NO.' },
  { value: 'suffix', label: '以后缀结尾', placeholder: '如：@company' },
  { value: 'regex', label: '高级（正则）', placeholder: '如 \\d{6}' },
];

/** 生成不冲突的规则 id */
function nextId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 新建规则草稿的默认值 */
function emptyRule(): CustomRule {
  return {
    id: nextId(),
    name: '',
    pattern: '',
    flags: 'g',
    mode: 'mask',
    keepStart: 3,
    keepEnd: 4,
    replacement: '[已脱敏]',
    enabled: true,
    kind: 'keyword',
    simpleValue: '',
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 把简单规则的值转换成底层正则源码 */
function buildPattern(kind: CustomRuleKind, value: string): string {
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

/** 根据 kind + simpleValue 推导并返回规则 patch；regex 模式不覆盖用户手写的 pattern */
function deriveSimpleRule(nextKind: CustomRuleKind, nextValue: string): Partial<CustomRule> {
  if (nextKind === 'regex') {
    return { kind: nextKind, simpleValue: nextValue };
  }
  const pattern = buildPattern(nextKind, nextValue);
  return { kind: nextKind, simpleValue: nextValue, pattern };
}

/** 校验规则是否可编译/可用；返回错误文案或 null */
function validateRule(r: CustomRule): string | null {
  if (!r.name.trim()) return '请填写规则名称';
  if (!r.pattern.trim()) {
    if (r.kind === 'regex') return '请填写正则表达式';
    const item = RULE_KINDS.find((k) => k.value === r.kind);
    return item ? `请填写${item.label}内容` : '规则内容不能为空';
  }
  try {
    compileCustomRule(r);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** 把样例文本按 spans 高亮 */
function highlightSample(text: string, spans: MaskSpanDetail[]): ReactNode {
  if (spans.length === 0) return <span className="text-gray-500">{text}</span>;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) parts.push(text.slice(cursor, span.start));
    parts.push(
      <mark key={span.start} className="bg-yellow-200 px-0.5 rounded">
        {text.slice(span.start, span.end)}
      </mark>,
    );
    cursor = span.end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <span>{parts}</span>;
}

export default function RuleManager({ rules, onChange }: RuleManagerProps) {
  const [sample, setSample] = useState('订单号123456结束');

  const addRule = (): void => {
    onChange([...rules, emptyRule()]);
  };

  const updateRule = (id: string, patch: Partial<CustomRule>): void => {
    onChange(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRule = (id: string): void => {
    onChange(rules.filter((r) => r.id !== id));
  };

  return (
    <div className="border rounded p-2 flex flex-col gap-2 bg-white">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-600">自定义规则（{rules.length}）</span>
        <button
          type="button"
          className="border border-blue-500 text-blue-600 px-2 py-0.5 rounded text-xs hover:bg-blue-50"
          onClick={addRule}
        >
          + 添加规则
        </button>
      </div>

      {rules.length === 0 && <div className="text-xs text-gray-400">暂无自定义规则，点击“添加规则”创建</div>}

      <div className="flex items-center gap-2 text-xs text-gray-500 bg-gray-50 p-1.5 rounded">
        <span>预览样例：</span>
        <input
          className="border rounded px-2 py-0.5 text-xs flex-1"
          value={sample}
          onChange={(e) => setSample(e.target.value)}
          placeholder="输入一段文本用于实时预览"
        />
      </div>

      {rules.map((rule) => {
        const kind = rule.kind ?? 'regex';
        const error = validateRule(rule);
        const preview = (() => {
          if (error && !rule.pattern.trim()) return null;
          try {
            return maskText(sample, { types: [], mode: rule.mode, custom: [{ ...rule, enabled: true }] });
          } catch {
            return null;
          }
        })();
        const simplePlaceholder = RULE_KINDS.find((k) => k.value === kind)?.placeholder ?? '';

        return (
          <div key={rule.id} className="border rounded p-2 flex flex-col gap-1.5 bg-gray-50">
            {/* 行 1：启用 / 名称 / 方式 / 删除 */}
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-gray-600" title="启用该规则">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                />
                启用
              </label>
              <input
                className="border rounded px-2 py-1 text-sm flex-1"
                placeholder="规则名称（如：订单号）"
                value={rule.name}
                onChange={(e) => updateRule(rule.id, { name: e.target.value })}
              />
              <select
                className="border rounded px-1 py-1 text-xs"
                value={rule.mode}
                onChange={(e) => updateRule(rule.id, { mode: e.target.value as MaskMode })}
              >
                <option value="mask">掩码</option>
                <option value="replace">替换</option>
              </select>
              <button
                type="button"
                className="border border-red-300 text-red-500 px-2 py-0.5 rounded text-xs hover:bg-red-50"
                onClick={() => removeRule(rule.id)}
              >
                删除
              </button>
            </div>

            {/* 行 2：规则类型 + 内容 */}
            <div className="flex items-center gap-2">
              <select
                className="border rounded px-1 py-1 text-xs shrink-0"
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as CustomRuleKind;
                  updateRule(rule.id, deriveSimpleRule(next, rule.simpleValue ?? ''));
                }}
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
                  placeholder={simplePlaceholder}
                  value={rule.pattern}
                  onChange={(e) => updateRule(rule.id, { pattern: e.target.value })}
                />
              ) : (
                <input
                  className="border rounded px-2 py-1 text-sm flex-1"
                  placeholder={simplePlaceholder}
                  value={rule.simpleValue ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateRule(rule.id, deriveSimpleRule(kind, val));
                  }}
                />
              )}
              <label className="flex items-center gap-1 text-xs text-gray-600 shrink-0">
                <input
                  type="checkbox"
                  checked={(rule.flags || '').includes('g')}
                  onChange={(e) => {
                    const hasG = e.target.checked;
                    const flags = rule.flags.replace(/g/g, '');
                    updateRule(rule.id, { flags: hasG ? flags + 'g' : flags });
                  }}
                />
                全局匹配
              </label>
            </div>

            {/* 行 3：掩码保留位 / 替换串 */}
            {rule.mode === 'mask' ? (
              <div className="flex items-center gap-2 text-xs text-gray-600">
                <span>保留前</span>
                <input
                  type="number"
                  min={0}
                  className="border rounded px-1 py-0.5 w-16"
                  value={rule.keepStart ?? 0}
                  onChange={(e) => updateRule(rule.id, { keepStart: Math.max(0, Number(e.target.value) || 0) })}
                />
                <span>保留后</span>
                <input
                  type="number"
                  min={0}
                  className="border rounded px-1 py-0.5 w-16"
                  value={rule.keepEnd ?? 0}
                  onChange={(e) => updateRule(rule.id, { keepEnd: Math.max(0, Number(e.target.value) || 0) })}
                />
                <span className="text-gray-400">（中间替换为 *）</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-gray-600">
                <span>替换为</span>
                <input
                  className="border rounded px-2 py-1 text-sm flex-1"
                  placeholder="替换后的固定文本"
                  value={rule.replacement ?? ''}
                  onChange={(e) => updateRule(rule.id, { replacement: e.target.value })}
                />
              </div>
            )}

            {/* 校验错误 */}
            {error && <div className="text-xs text-red-600">{error}</div>}

            {/* 实时预览 */}
            <div className="text-xs text-gray-500 border-t border-gray-200 pt-1.5 mt-0.5">
              {preview ? (
                <>
                  <div>命中：{highlightSample(sample, preview.spans)}</div>
                  <div>
                    效果：<span className="font-mono bg-white border border-gray-200 rounded px-1">{preview.text}</span>（{preview.count} 处）
                  </div>
                </>
              ) : (
                <div className="text-gray-400">填写规则后显示实时预览</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
