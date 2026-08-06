// src/components/DiffView.tsx
// 通用行级 diff 视图：原文 vs 脱敏结果，三色行（same 灰 / add 绿 / remove 红）+ 行号。
import { diffLines } from '../diff';

interface DiffViewProps {
  before: string;
  after: string;
}

const LINE_STYLE: Record<string, string> = {
  same: 'bg-gray-50 text-gray-600',
  add: 'bg-green-100 text-green-800',
  remove: 'bg-red-100 text-red-700',
};

export default function DiffView({ before, after }: DiffViewProps) {
  const lines = diffLines(before.split('\n'), after.split('\n'));

  return (
    <div className="border rounded overflow-auto max-h-64 bg-white">
      <table className="w-full font-mono text-xs">
        <tbody>
          {lines.map((line, i) => (
            <tr key={i} className={LINE_STYLE[line.type] ?? 'bg-gray-50'}>
              <td className="select-none text-gray-400 text-right pr-2 pl-1 w-10 border-r border-gray-200">{i + 1}</td>
              <td className="whitespace-pre-wrap px-2 py-0.5">{line.text || ' '}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
