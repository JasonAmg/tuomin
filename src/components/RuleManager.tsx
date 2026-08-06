// src/components/RuleManager.tsx
// 自定义正则规则管理（受控组件）：列表（启用/删除）+ 表单 + 正则校验 + 实时预览测试台。
// 逻辑均为纯函数（compileCustomRule / maskText），UI 只做接线。
import type { ReactNode } from 'react';
import type { CustomRule, MaskMode, MaskSpanDetail } from '../engine/types';
import { compileCustomRule } from '../engine/customRule';
import { maskText } from '../engine/masker';

interface RuleManagerProps {
  rules: CustomRule[];
  onChange: (rules: CustomRule[]) => void;
}

/** 实时预览固定样例（输入框右侧提示） */
const SAMPLE_TEXT = '订单号123456结束';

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
  };
}

/** 校验 pattern 是否可编译；返回错误文案或 null */
function validatePattern(rule: CustomRule): string | null {
  if (!rule.pattern.trim()) return '请填写正则表达式';
  try {
    compileCustomRule(rule);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** 把样例文本按 spans 高亮（spans 已按 start 升序、无重叠） */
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

      {rules.length === 0 && <div className="text-xs text-gray-400">暂无自定义规则，点击"添加规则"创建</div>}

      {rules.map((rule) => {
        const patternError = validatePattern(rule);
        const preview = (() => {
          if (patternError) return null;
          // 预览强制启用该规则，确保 collectSpans/maskText 会扫描它
          return maskText(SAMPLE_TEXT, { types: [], mode: rule.mode, custom: [{ ...rule, enabled: true }] });
        })();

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

            {/* 行 2：pattern / flags */}
            <div className="flex items-center gap-2">
              <input
                className="border rounded px-2 py-1 text-sm font-mono flex-1"
                placeholder="正则表达式，如 \d{6}"
                value={rule.pattern}
                onChange={(e) => updateRule(rule.id, { pattern: e.target.value })}
              />
              <input
                className="border rounded px-1 py-1 text-xs w-14"
                title="正则 flags"
                value={rule.flags}
                onChange={(e) => updateRule(rule.id, { flags: e.target.value })}
              />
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

            {/* 正则校验错误（红字，就地显示） */}
            {patternError && <div className="text-xs text-red-600">{patternError}</div>}

            {/* 实时预览测试台 */}
            <div className="text-xs text-gray-500 border-t border-gray-200 pt-1.5 mt-0.5">
              <div className="mb-0.5">预览（样例：{SAMPLE_TEXT}）</div>
              {preview ? (
                <>
                  <div>命中：{highlightSample(SAMPLE_TEXT, preview.spans)}</div>
                  <div>
                    效果：<span className="font-mono bg-white border border-gray-200 rounded px-1">{preview.text}</span>（{preview.count} 处）
                  </div>
                </>
              ) : (
                <div className="text-gray-400">填写合法的正则后显示实时预览</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
