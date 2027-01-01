import {
  Activity,
  BarChart3,
  Calendar,
  CheckSquare,
  Clock,
  FileText,
  Music,
  Orbit,
  Timer,
} from 'lucide-react';
import type { WidgetCatalogItem, WidgetId } from '../../types/widgetCenter.ts';

export function getWidgetIcon(id: WidgetId) {
  switch (id) {
    case 'clock-date':
      return Clock;
    case 'calendar':
      return Calendar;
    case 'notes':
      return FileText;
    case 'tasks':
      return CheckSquare;
    case 'music-player':
      return Music;
    case 'focus-timer':
      return Timer;
    case 'habits':
      return BarChart3;
    case 'system-monitor':
      return Activity;
    case 'orbit-singularity':
      return Orbit;
  }
}

export function getWidgetToneTextClass(tone: WidgetCatalogItem['toneToken']): string {
  switch (tone) {
    case 'info':
      return 'text-info';
    case 'accent-secondary':
      return 'text-accent-secondary';
    case 'warning':
      return 'text-warning';
    case 'ready':
      return 'text-ready';
    case 'danger':
      return 'text-danger';
    default:
      return 'text-accent';
  }
}

export function getWidgetToneBgClass(tone: WidgetCatalogItem['toneToken']): string {
  switch (tone) {
    case 'info':
      return 'bg-info';
    case 'accent-secondary':
      return 'bg-accent-secondary';
    case 'warning':
      return 'bg-warning';
    case 'ready':
      return 'bg-ready';
    case 'danger':
      return 'bg-danger';
    default:
      return 'bg-accent';
  }
}
