// src/components/RedConfirmModal.tsx
// 红灯数据强制脱敏确认弹层（测试版）
// 红灯不再硬阻止脱敏，改为「强制掩码与替换」+ 用户免责确认。
// 用户必须勾选「我已知晓风险，自行负责」方可继续。

import { useState } from 'react';

interface RedConfirmModalProps {
  /** 红灯命中摘要（去重） */
  hits: string[];
  /** 业务动作描述，如「脱敏」「导出」「发送给模型」 */
  actionLabel: string;
  /** 用户确认后执行 */
  onConfirm: () => void;
  /** 取消 */
  onCancel: () => void;
}

export default function RedConfirmModal({ hits, actionLabel, onConfirm, onCancel }: RedConfirmModalProps) {
  const [checked, setChecked] = useState(false);

  // 展示命中（最多 8 条）
  const display = hits.slice(0, 8);
  const extra = hits.length - display.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
      <div className="bg-white border-2 border-red-500 rounded-lg shadow-xl p-6 max-w-lg w-full">
        {/* 标题 */}
        <div className="flex items-center gap-2 text-red-600 font-bold text-lg mb-3">
          <span>⛔</span>
          <span>红灯数据强制{actionLabel}确认</span>
          <span className="ml-auto text-xs font-normal text-orange-600 bg-orange-50 border border-orange-300 rounded px-1.5 py-0.5">测试版</span>
        </div>

        {/* 命中明细 */}
        <p className="text-gray-800 mb-2 text-sm font-medium">检测到红灯数据：</p>
        <div className="bg-red-50 border border-red-200 rounded p-2 mb-4 max-h-32 overflow-y-auto">
          {display.length > 0 ? (
            <ul className="text-xs text-red-700 space-y-0.5">
              {display.map((h, i) => (
                <li key={i} className="font-mono break-all">• {h}</li>
              ))}
              {extra > 0 && <li className="text-red-400">…及其他 {extra} 项</li>}
            </ul>
          ) : (
            <span className="text-xs text-red-500">高风险敏感信息</span>
          )}
        </div>

        {/* 风险说明 */}
        <div className="text-xs text-gray-600 leading-relaxed mb-4 space-y-1">
          <p>上述数据风险等级为<span className="text-red-600 font-medium">红灯</span>（含身份证号、银行卡号、核心机密等），常规不建议脱敏后使用。</p>
          <p>本工具为<span className="text-orange-600 font-medium">测试版</span>，提供「强制掩码与替换」能力，但掩码/替换可能存在残留风险，无法保证 100% 不可逆。</p>
          <p className="text-gray-500">请确认您理解上述风险，并对{actionLabel}结果自行负责。</p>
        </div>

        {/* 免责勾选 */}
        <label className="flex items-start gap-2 mb-4 cursor-pointer text-sm">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-gray-700">
            我已知晓数据风险等级，理解强制脱敏的局限性，自愿进行{actionLabel}并<span className="text-red-600 font-medium">自行承担全部责任</span>。
          </span>
        </label>

        {/* 按钮 */}
        <div className="flex justify-end gap-2">
          <button
            className="border border-gray-300 px-4 py-2 rounded text-sm hover:bg-gray-50"
            onClick={onCancel}
          >
            取消
          </button>
          <button
            className={`px-4 py-2 rounded text-sm font-medium text-white ${checked ? 'bg-red-600 hover:bg-red-700' : 'bg-red-300 cursor-not-allowed'}`}
            disabled={!checked}
            onClick={onConfirm}
          >
            强制{actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
