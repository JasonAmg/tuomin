// src/components/SafetyBanner.tsx
// 实时风险提示条：优先读取 AppConfigCtx.liveRisk，展示当前风险等级与命中摘要。
// 红灯时显示醒目的红色警示条；黄灯黄色警告条；绿灯普通提示。
// 兼容：其它模式（如模型模式）传入 text 时，仍做基础红灯关键词检测（不低于 liveRisk 的提示力度）。
import { useAppConfig } from '../context/AppConfigContext';
import { checkInput } from '../safety';

interface SafetyBannerProps {
  /** 可选：传入文本时叠加基础红灯关键词检测（兼容模型等非文本模式） */
  text?: string;
}

export default function SafetyBanner({ text }: SafetyBannerProps) {
  const { liveRisk } = useAppConfig();
  const { level, red, yellow } = liveRisk;

  // 第一优先级：实时风险为红灯（文本模式联动）→ 红色警示条
  if (level === 'red') {
    return (
      <div className="flex items-center gap-3 px-3 py-1.5 rounded border text-sm bg-red-600 border-red-700 text-white font-medium shadow">
        <span>⛔ 红灯</span>
        <span>
          {red.hits.length > 0 ? `检测到红灯数据：${red.hits.join('、')}` : '检测到红灯数据'}
          ，不得以任何形式输入公网AI！
        </span>
      </div>
    );
  }

  // 兼容：传入 text 时叠加基础关键词检测（模型等模式的非文本输入）
  if (text != null) {
    const { redHits, redCount } = checkInput(text);
    if (redCount > 0) {
      return (
        <div className="flex items-center gap-3 px-3 py-1.5 rounded border text-sm bg-yellow-50 border-yellow-300 text-yellow-800">
          <span>字符数：{text.length}</span>
          <span className="font-medium">⚠ 检测到敏感关键词：{redHits.join('、')}</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-3 px-3 py-1.5 rounded border text-sm bg-gray-50 border-gray-200 text-gray-600">
        <span>字符数：{text.length}</span>
        <span className="text-green-700">✓ 未检测到红灯关键词</span>
      </div>
    );
  }

  // 文本模式（无 text 传入）：基于 liveRisk
  if (level === 'yellow') {
    return (
      <div className="flex items-center gap-3 px-3 py-1.5 rounded border text-sm bg-yellow-50 border-yellow-300 text-yellow-800">
        <span>⚠ 黄灯</span>
        <span className="font-medium">
          {yellow.hits.length > 0 ? `命中：${yellow.hits.join('、')}` : '检测到黄灯数据'}
          ，建议脱敏后再输入公网AI
        </span>
      </div>
    );
  }

  const summary = liveRisk.green.hits.length > 0
    ? `已识别公开信息：${liveRisk.green.hits.join('、')}`
    : '未检测到敏感数据';
  return (
    <div className="flex items-center gap-3 px-3 py-1.5 rounded border text-sm bg-gray-50 border-gray-200 text-gray-600">
      <span>✓ 绿灯</span>
      <span className="text-green-700">{summary}</span>
    </div>
  );
}
