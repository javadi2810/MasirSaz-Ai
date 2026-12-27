import {
  Blocks,
  FolderGit2,
  Lightbulb,
  ListChecks,
  MessageSquare,
  ScanSearch,
  Settings,
} from 'lucide-react';
import type { ActiveTab } from '@/types';

export interface NavItem {
  id: ActiveTab;
  label: string;
  icon: typeof ListChecks;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'roadmap', label: 'نقشه راه', icon: ListChecks },
  { id: 'review', label: 'نقد و ایرادات', icon: ScanSearch },
  { id: 'design', label: 'اسکیل و اتصالات', icon: Blocks },
  { id: 'ideas', label: 'ایده‌ها', icon: Lightbulb },
  { id: 'chat', label: 'گفتگو با AI', icon: MessageSquare },
  { id: 'repo', label: 'ریپازیتوری', icon: FolderGit2 },
  { id: 'settings', label: 'تنظیمات', icon: Settings },
];
