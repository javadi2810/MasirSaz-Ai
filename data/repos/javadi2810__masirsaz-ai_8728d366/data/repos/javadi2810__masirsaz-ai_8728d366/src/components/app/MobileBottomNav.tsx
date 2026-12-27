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
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 safe-bottom bg-white/95 dark:bg-[#09090b]/95 backdrop-blur-md border-t border-zinc-200 dark:border-white/[0.08]"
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
              className={`flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors cursor-pointer ${
                isActive
                  ? 'text-emerald-600 dark:text-[#00d294] font-semibold'
                  : 'text-zinc-500 dark:text-[#a1a1aa] font-medium hover:text-zinc-900 dark:hover:text-[#f4f4f5]'
              }`}
            >
              <span
                className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${
                  isActive ? 'bg-emerald-500/12 dark:bg-[#00d294]/12' : ''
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
          className={`flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors cursor-pointer ${
            isMoreActive
              ? 'text-emerald-600 dark:text-[#00d294] font-semibold'
              : 'text-zinc-500 dark:text-[#a1a1aa] font-medium hover:text-zinc-900 dark:hover:text-[#f4f4f5]'
          }`}
        >
          <span
            className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${
              isMoreActive ? 'bg-emerald-500/12 dark:bg-[#00d294]/12' : ''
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
