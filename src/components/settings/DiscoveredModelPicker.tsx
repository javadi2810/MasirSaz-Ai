'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

export interface DiscoveredModelPickerProps {
  models: string[];
  freeModels?: string[];
  totalCount?: number;
  selectedModel: string;
  onSelect: (modelId: string) => void;
  darkSurface?: boolean;
  label?: string;
}

export function DiscoveredModelPicker({
  models,
  freeModels = [],
  totalCount,
  selectedModel,
  onSelect,
  darkSurface = false,
  label,
}: DiscoveredModelPickerProps) {
  const [query, setQuery] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);

  const freeSet = useMemo(() => new Set(freeModels), [freeModels]);
  const displayTotal = totalCount && totalCount > models.length ? totalCount : models.length;
  const freeCount = freeModels.length;
  const showSearch = models.length > 8;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = onlyFree && freeCount > 0 ? models.filter((m) => freeSet.has(m)) : models;
    if (!q) return source;
    return source.filter((m) => m.toLowerCase().includes(q));
  }, [models, freeSet, freeCount, onlyFree, query]);

  if (models.length === 0) return null;

  const mutedTextCls = darkSurface
    ? 'text-zinc-400'
    : 'text-zinc-500 dark:text-zinc-400';

  const inputCls = darkSurface
    ? 'bg-[#09090b] border-white/[0.08] text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60'
    : 'bg-zinc-50 border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 dark:bg-[#09090b] dark:border-white/[0.08] dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:border-emerald-500/60';

  const segmentedWrapCls = darkSurface
    ? 'bg-[#09090b] border-white/[0.08]'
    : 'bg-zinc-100 border-zinc-200 dark:bg-[#09090b] dark:border-white/[0.08]';

  const listWrapCls = darkSurface
    ? 'border-white/[0.08] divide-white/[0.06]'
    : 'border-zinc-200 divide-zinc-200/80 dark:border-white/[0.08] dark:divide-white/[0.06]';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[11.5px] font-medium tabular-nums ${mutedTextCls}`}>
          {label || `${displayTotal.toLocaleString('fa-IR')} مدل کشف‌شده از سرویس (کلیک برای انتخاب)`}
        </span>
        {freeCount > 0 && (
          <div className={`inline-flex items-center p-0.5 rounded-lg border ${segmentedWrapCls}`}>
            <button
              type="button"
              onClick={() => setOnlyFree(false)}
              className={`min-h-[34px] sm:min-h-[26px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors duration-200 tabular-nums ${
                !onlyFree
                  ? darkSurface
                    ? 'bg-white/[0.1] text-zinc-100'
                    : 'bg-white text-zinc-950 dark:bg-white/[0.1] dark:text-zinc-100'
                  : mutedTextCls
              }`}
            >
              همه ({models.length.toLocaleString('fa-IR')})
            </button>
            <button
              type="button"
              onClick={() => setOnlyFree(true)}
              className={`min-h-[34px] sm:min-h-[26px] px-2.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors duration-200 tabular-nums ${
                onlyFree
                  ? darkSurface
                    ? 'bg-white/[0.1] text-zinc-100'
                    : 'bg-white text-zinc-950 dark:bg-white/[0.1] dark:text-zinc-100'
                  : mutedTextCls
              }`}
            >
              رایگان ({freeCount.toLocaleString('fa-IR')})
            </button>
          </div>
        )}
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`جست‌وجو بین ${models.length.toLocaleString('fa-IR')} مدل...`}
            aria-label="جست‌وجو در مدل‌های کشف‌شده"
            className={`w-full min-h-[40px] sm:min-h-[34px] rounded-lg border pr-8 pl-3 py-1.5 text-[11.5px] transition-colors duration-200 focus:outline-none ${inputCls}`}
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <p className={`text-[11.5px] py-2 ${mutedTextCls}`}>مدلی با این عبارت پیدا نشد.</p>
      ) : (
        <div className={`max-h-[180px] overflow-y-auto border-t border-b divide-y ${listWrapCls}`}>
          {filtered.map((m) => {
            const isSelected = selectedModel.trim() === m;
            const isFree = freeSet.has(m);
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelect(m)}
                className={`w-full flex items-center justify-between gap-3 px-2.5 min-h-[40px] sm:min-h-[34px] text-left cursor-pointer transition-colors duration-200 ${
                  isSelected
                    ? darkSurface
                      ? 'bg-white/[0.06] text-emerald-400'
                      : 'bg-zinc-100 text-emerald-700 dark:bg-white/[0.06] dark:text-emerald-400'
                    : darkSurface
                    ? 'text-zinc-300 hover:bg-white/[0.03] hover:text-zinc-100'
                    : 'text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/[0.03] dark:hover:text-zinc-100'
                }`}
              >
                <span dir="ltr" className="font-mono text-[11px] truncate">
                  {m}
                </span>
                <span className="text-[10.5px] shrink-0 text-zinc-400 dark:text-zinc-500">
                  {isSelected ? 'انتخاب‌شده' : isFree ? 'رایگان' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
