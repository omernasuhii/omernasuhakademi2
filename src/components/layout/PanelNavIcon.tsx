// FILE: src/components/layout/PanelNavIcon.tsx
import type { ComponentType } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BellRing,
  BookMarked,
  BookOpen,
  Brain,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Compass,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  MessageSquareText,
  QrCode,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  Tag,
  Target,
  Ticket,
  Timer,
  UserCircle,
  Users,
  Wallet,
} from 'lucide-react';
import type { PanelNavIconName } from '@/lib/config/panel-navigation.config';

type LucideIconComponent = ComponentType<{
  size?: number;
  strokeWidth?: number;
  className?: string;
  'aria-hidden'?: boolean;
}>;

const PANEL_NAV_ICON_MAP: Record<PanelNavIconName, LucideIconComponent> = {
  LayoutDashboard,
  CalendarDays,
  FileSpreadsheet,
  BookOpen,
  Timer,
  Brain,
  Sparkles,
  Compass,
  Users,
  CalendarClock,
  GraduationCap,
  Ticket,
  Building2,
  Store,
  Wallet,
  UserCircle,
  Target,
  FileText,
  BarChart3,
  ClipboardList,
  MessageSquareText,
  ShieldCheck,
  Settings,
  Inbox,
  BellRing,
  AlertTriangle,
  QrCode,
  Tag,
  Award,
  BookMarked,
  SlidersHorizontal,
};

export interface PanelNavIconProps {
  name: PanelNavIconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function PanelNavIcon({
  name,
  size = 18,
  strokeWidth = 1.9,
  className,
}: PanelNavIconProps) {
  const IconComponent = PANEL_NAV_ICON_MAP[name] ?? LayoutDashboard;
  return (
    <IconComponent
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden={true}
    />
  );
}
