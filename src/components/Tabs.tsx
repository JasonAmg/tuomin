// src/components/Tabs.tsx
import { useState, type ReactNode } from 'react';

export default function Tabs({ tabs }: { tabs: { key: string; label: string; node: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].key);
  return (
    <div className="flex flex-col h-full">
      <div className="flex gap-2 border-b mb-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={`px-4 py-2 text-sm ${active === t.key ? 'border-b-2 border-blue-600 font-medium' : 'text-gray-500'}`}
            onClick={() => setActive(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        {tabs.find((t) => t.key === active)?.node}
      </div>
    </div>
  );
}
