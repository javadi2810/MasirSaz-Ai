'use client';

import { memo } from 'react';
import { FolderGit2, ListChecks, Menu, MessageSquare, ScanSearch } from 'lucide-react';
import type { ActiveTab } from '@/types';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  mobileMenuOpen: boolean;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenMobileMenu: () => void;
}

const QUICK_TABS = [
  { id: 'roadmap', label: 'نقشه', icon: ListChecks },
  { id: 'review', label: 'نقد', icon: ScanSearch },
  { id: 'chat', label: 'چت', icon: MessageSquare },
  { id: 'repo', label: 'ریپو', icon: FolderGit2 },
] as const;

export const MobileBottomNav = memo(function MobileBottomNav({
  activeTab,
  mobileMenuOpen,
  onSelectTab,
  onOpenMobileMenu,
}: MobileBottomNavProps) {
  const isMoreActive =
    mobileMenuOpen ||
    activeTab === 'design' ||
    activeTab === 'ideas' ||
    activeTab === 'settings';

  return (
    <nav
      aria-label="ناوبری سریع موبایل"
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 safe-bottom bg-white/95 dark:bg-[#09090b]/95 backdrop-blur-md border-t border-zinc-200/80 dark:border-white/[0.07]"
    >
      <div className="grid grid-cols-5 h-16 px-1">
        {QUICK_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors duration-200 cursor-pointer ${
                isActive
                  ? 'text-zinc-950 dark:text-zinc-50 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 font-medium hover:text-zinc-950 dark:hover:text-zinc-100'
              }`}
            >
              <span
                className={`flex items-center justify-center w-9 h-7 rounded-md transition-colors duration-200 ${
                  isActive
                    ? 'bg-zinc-100 dark:bg-white/[0.1] text-emerald-700 dark:text-emerald-400'
                    : ''
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
              </span>
              <span className="leading-none">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors duration-200 cursor-pointer ${
            isMoreActive
              ? 'text-zinc-950 dark:text-zinc-50 font-semibold'
              : 'text-zinc-600 dark:text-zinc-400 font-medium hover:text-zinc-950 dark:hover:text-zinc-100'
          }`}
        >
          <span
            className={`flex items-center justify-center w-9 h-7 rounded-md transition-colors duration-200 ${
              isMoreActive
                ? 'bg-zinc-100 dark:bg-white/[0.1] text-emerald-700 dark:text-emerald-400'
                : ''
            }`}
          >
            <Menu className="w-[18px] h-[18px]" />
          </span>
          <span className="leading-none">منو</span>
        </button>
      </div>
    </nav>
  );
});
