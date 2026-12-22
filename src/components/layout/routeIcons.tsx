import {
  Activity,
  AppWindow,
  Calendar,
  CheckSquare,
  Command,
  FileText,
  LayoutDashboard,
  Music,
  Settings,
  Target,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import type { OrbitRouteId } from '../../types/app.ts';

export const ROUTE_ICONS: Record<OrbitRouteId, LucideIcon> = {
  dashboard: LayoutDashboard,
  'orbit-bar': Command,
  notes: FileText,
  tasks: CheckSquare,
  calendar: Calendar,
  music: Music,
  focus: Timer,
  system: Activity,
  habits: Target,
  widgets: AppWindow,
  settings: Settings,
};
