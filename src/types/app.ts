export type { ThemeColorTokenKey, ThemeDefinition, ThemeMode, ThemeTokenOverrides } from './theme.ts';

export type ModuleStatus = 'prototype' | 'planned';

export type ModuleGroup = 'core' | 'planned' | 'system';

export type OrbitRouteId =
  | 'dashboard'
  | 'orbit-bar'
  | 'notes'
  | 'tasks'
  | 'calendar'
  | 'music'
  | 'focus'
  | 'system'
  | 'habits'
  | 'widgets'
  | 'settings';

export interface OrbitModuleMeta {
  id: OrbitRouteId;
  name: string;
  path: string;
  status: ModuleStatus;
  group: ModuleGroup;
  phase: string;
  description: string;
  referenceNote?: string;
}
