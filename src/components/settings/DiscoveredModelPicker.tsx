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
    : 'text-slate-500 dark:text-zinc-400';

  const inputCls = darkSurface
    ? 'bg-[#0e1015] border-white/[0.12] text-zinc-100 placeholder:text-zinc-500 focus:border-[#00d294]/60'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 dark:bg-[#0e1015] dark:border-white/[0.12] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-[#00d294]/60';

  const filterBtnBase = 'px-2 py-0.5 rounded-md text-[10px] font-medium cursor-pointer border transition-colors';

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[10.5px] font-medium ${mutedTextCls}`}>
          {label || `${displayTotal.toLocaleString('fa-IR')} مدل کشف‌شده از سرویس (کلیک برای انتخاب):`}
        </span>
        {freeCount > 0 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setOnlyFree(false)}
              className={`${filterBtnBase} ${
                !onlyFree
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : darkSurface
                  ? 'border-white/[0.1] text-zinc-400 hover:text-zinc-200'
                  : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              همه ({models.length.toLocaleString('fa-IR')})
            </button>
            <button
              type="button"
              onClick={() => setOnlyFree(true)}
              className={`${filterBtnBase} ${
                onlyFree
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : darkSurface
                  ? 'border-white/[0.1] text-zinc-400 hover:text-zinc-200'
                  : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              رایگان ({freeCount.toLocaleString('fa-IR')})
            </button>
          </div>
        )}
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`جست‌وجو بین ${models.length.toLocaleString('fa-IR')} مدل...`}
            aria-label="جست‌وجو در مدل‌های کشف‌شده"
            className={`w-full rounded-lg border pr-8 pl-2.5 py-1.5 text-[11px] focus:outline-none ${inputCls}`}
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <p className={`text-[10.5px] py-1 ${mutedTextCls}`}>مدلی با این عبارت پیدا نشد.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 max-h-[168px] overflow-y-auto pl-0.5 pt-0.5">
          {filtered.map((m) => {
            const isSelected = selectedModel.trim() === m;
            const isFree = freeSet.has(m);
            return (
              <button
                key={m}
                type="button"
                dir="ltr"
                onClick={() => onSelect(m)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-mono text-[10.5px] cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-700 dark:text-emerald-300'
                    : darkSurface
                    ? 'bg-[#0e1015] border-white/[0.12] text-zinc-300 hover:border-emerald-500/50 hover:text-zinc-100'
                    : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500/60 hover:text-slate-900 dark:bg-[#0e1015] dark:border-white/[0.12] dark:text-zinc-300 dark:hover:border-emerald-500/50 dark:hover:text-zinc-100'
                }`}
              >
                {isFree && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    title="رایگان"
                  />
                )}
                <span>{m}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
