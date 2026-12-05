import {
  BarChart3,
  Baby,
  Blocks,
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  History,
  LayoutDashboard,
  Receipt,
  School,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { NavIcon } from "@/config/navigation";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  students: GraduationCap,
  admissions: ClipboardList,
  classes: School,
  fees: Receipt,
  invoices: FileText,
  payments: CreditCard,
  reports: BarChart3,
  users: Users,
  settings: Settings,
  children: Baby,
  calendar: CalendarDays,
  audit: History,
  "ui-kit": Blocks,
};

export function NavIconGlyph({ icon, className }: { icon: NavIcon; className?: string }) {
  const Icon = ICONS[icon];
  return <Icon aria-hidden className={className} />;
}
