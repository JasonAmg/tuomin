// src/components/SafetyBanner.tsx
// 输入安全提示条：字符数 + 红灯关键词命中警告（黄色警告条，仅提示不阻断）。
import { checkInput } from '../safety';

interface SafetyBannerProps {
  text: string;
}

export default function SafetyBanner({ text }: SafetyBannerProps) {
  const { charCount, redHits, redCount } = checkInput(text);

  return (
    <div
      className={`flex items-center gap-3 px-3 py-1.5 rounded border text-sm ${
        redCount > 0
          ? 'bg-yellow-50 border-yellow-300 text-yellow-800'
          : 'bg-gray-50 border-gray-200 text-gray-600'
      }`}
    >
      <span>字符数：{charCount}</span>
      {redCount > 0 ? (
        <span className="font-medium">⚠ 检测到敏感关键词：{redHits.join('、')}</span>
      ) : (
        <span className="text-green-700">✓ 未检测到红灯关键词</span>
      )}
    </div>
  );
}
