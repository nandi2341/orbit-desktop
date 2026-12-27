import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  Columns3,
  Folder,
  FolderPlus,
  List,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { TasksSortOrder, TasksTab, TasksViewMode } from '../../../stores/tasksStore.ts';
import type {
  EntityId,
  TaskAccentTone,
  TaskPriority,
  TaskProject,
  TaskStatus,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { getProjectToneStyle } from '../tasksHelpers.ts';

interface TasksToolbarProps {
  activeTab: TasksTab;
  viewMode: TasksViewMode;
  projects: readonly TaskProject[];
  selectedProjectId: EntityId | null;
  filterPriority: TaskPriority | 'all';
  filterStatus: TaskStatus | 'all';
  searchQuery: string;
  sortBy: TasksSortOrder;
  onTabChange: (tab: TasksTab) => void;
  onViewModeChange: (mode: TasksViewMode) => void;
  onProjectChange: (projectId: EntityId | null) => void;
  onCreateProject: (name: string, color: TaskAccentTone) => Promise<void>;
  onPriorityFilterChange: (priority: TaskPriority | 'all') => void;
  onStatusFilterChange: (status: TaskStatus | 'all') => void;
  onSearchChange: (query: string) => void;
  onSortChange: (sort: TasksSortOrder) => void;
  onClearFilters: () => void;
}

const TABS: readonly { id: TasksTab; label: string }[] = [
  { id: 'all', label: 'All Tasks' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Completed' },
];

const VIEW_MODES: readonly { id: TasksViewMode; label: string; Icon: typeof List }[] = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'board', label: 'Board', Icon: Columns3 },
  { id: 'calendar', label: 'Calendar', Icon: Calendar },
];

const SORT_OPTIONS: readonly { value: TasksSortOrder; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'due_date', label: 'Due date' },
  { value: 'priority', label: 'Priority' },
  { value: 'title', label: 'Title' },
];

const PROJECT_TONE_CYCLE: readonly TaskAccentTone[] = ['secondary', 'accent', 'warning', 'ready'];

export function TasksToolbar({
  activeTab,
  viewMode,
  projects,
  selectedProjectId,
  filterPriority,
  filterStatus,
  searchQuery,
  sortBy,
  onTabChange,
  onViewModeChange,
  onProjectChange,
  onCreateProject,
  onPriorityFilterChange,
  onStatusFilterChange,
  onSearchChange,
  onSortChange,
  onClearFilters,
}: TasksToolbarProps) {
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectDraft, setProjectDraft] = useState('');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  const projectRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const anyOpen = projectMenuOpen || filterMenuOpen || sortMenuOpen;
    if (!anyOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (projectMenuOpen && projectRef.current && !projectRef.current.contains(target)) {
        setProjectMenuOpen(false);
      }
      if (filterMenuOpen && filterRef.current && !filterRef.current.contains(target)) {
        setFilterMenuOpen(false);
      }
      if (sortMenuOpen && sortRef.current && !sortRef.current.contains(target)) {
        setSortMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProjectMenuOpen(false);
        setFilterMenuOpen(false);
        setSortMenuOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [projectMenuOpen, filterMenuOpen, sortMenuOpen]);

  async function handleProjectSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = projectDraft.trim();
    if (!trimmed) return;
    const tone = PROJECT_TONE_CYCLE[projects.length % PROJECT_TONE_CYCLE.length];
    await onCreateProject(trimmed, tone);
    setProjectDraft('');
    setCreatingProject(false);
  }

  const selectedProject = selectedProjectId
    ? projects.find((project) => project.id === selectedProjectId)
    : undefined;
  const currentSortLabel = SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label ?? 'Manual';
  const activeFilterCount =
    (filterPriority !== 'all' ? 1 : 0) + (filterStatus !== 'all' ? 1 : 0);

  return (
    <div className="flex flex-col">
      {/* Row 1: Tabs + View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5">
        <nav aria-label="Task views" className="-mb-px flex items-center gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'relative shrink-0 px-3 py-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring',
                  isActive ? 'text-text-primary' : 'text-text-muted hover:text-text-primary',
                )}
              >
                {tab.label}
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-[2px] rounded-pill bg-accent"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div
          role="group"
          aria-label="Layout view"
          className="my-2 inline-flex shrink-0 items-center rounded-md border border-border-subtle bg-bg/60 p-0.5"
        >
          {VIEW_MODES.map(({ id, label, Icon }) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onViewModeChange(id)}
                aria-pressed={active}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  active
                    ? 'border border-accent-border bg-accent-soft text-text-primary'
                    : 'border border-transparent text-text-muted hover:text-text-primary',
                )}
              >
                <Icon
                  size={13}
                  strokeWidth={1.85}
                  className={active ? 'text-accent' : undefined}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border-subtle px-5 py-3">
        {/* Search */}
        <div className="relative flex w-full min-w-[200px] items-center sm:w-[270px]">
          <Search
            size={14}
            strokeWidth={1.85}
            className="pointer-events-none absolute left-2.5 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search tasks…"
            aria-label="Search tasks"
            className="h-8 w-full rounded-md border border-border-subtle bg-bg/70 pr-7 pl-8 text-xs text-text-primary placeholder:text-text-muted transition-colors duration-[var(--duration-fast)] hover:border-border-strong focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
          />
          {searchQuery.trim().length > 0 ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
            >
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Project dropdown */}
          <div ref={projectRef} className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => setProjectMenuOpen((prev) => !prev)}
              aria-expanded={projectMenuOpen}
              aria-haspopup="menu"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-bg/70 px-2.5 text-xs font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
            >
              <Folder size={13} strokeWidth={1.85} className="text-text-muted" aria-hidden="true" />
              <span className="max-w-[120px] truncate">
                {selectedProject ? selectedProject.name : 'All projects'}
              </span>
              <ChevronDown size={12} strokeWidth={1.85} className="text-text-muted" aria-hidden="true" />
            </button>

            {creatingProject ? (
              <form onSubmit={handleProjectSubmit} className="flex items-center gap-1">
                <input
                  type="text"
                  value={projectDraft}
                  onChange={(event) => setProjectDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      setProjectDraft('');
                      setCreatingProject(false);
                    }
                  }}
                  placeholder="Project name"
                  aria-label="New project name"
                  autoFocus
                  className="h-8 w-32 rounded-md border border-accent-border bg-bg px-2 text-xs text-text-primary placeholder:text-text-muted focus-visible:outline-none"
                />
                <button
                  type="submit"
                  disabled={!projectDraft.trim()}
                  aria-label="Save project"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-accent text-text-on-accent disabled:opacity-40"
                >
                  <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProjectDraft('');
                    setCreatingProject(false);
                  }}
                  aria-label="Cancel project creation"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle text-text-muted hover:bg-surface-hover hover:text-text-primary"
                >
                  <X size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreatingProject(true)}
                aria-label="Create new project"
                title="New project"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-bg/70 text-text-muted transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
              >
                <FolderPlus size={14} strokeWidth={1.85} aria-hidden="true" />
              </button>
            )}

            {projectMenuOpen ? (
              <div
                role="menu"
                aria-label="Filter by project"
                className="absolute top-9 left-0 z-[var(--z-header)] w-44 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
              >
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selectedProjectId === null}
                  onClick={() => {
                    onProjectChange(null);
                    setProjectMenuOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs',
                    selectedProjectId === null
                      ? 'bg-accent-soft font-medium text-text-primary'
                      : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <span>All projects</span>
                  {selectedProjectId === null ? (
                    <Check size={12} className="text-accent" aria-hidden="true" />
                  ) : null}
                </button>

                {projects.map((project) => {
                  const active = selectedProjectId === project.id;
                  const tone = getProjectToneStyle(project.color);
                  return (
                    <button
                      key={project.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onProjectChange(project.id);
                        setProjectMenuOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs',
                        active
                          ? 'bg-accent-soft font-medium text-text-primary'
                          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                      )}
                    >
                      <span
                        className={cn('h-1.5 w-1.5 shrink-0 rounded-pill', tone.dot)}
                        aria-hidden="true"
                      />
                      <span className="flex-1 truncate">{project.name}</span>
                      {active ? <Check size={12} className="text-accent" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Filter popover */}
          <div ref={filterRef} className="relative">
            <button
              type="button"
              onClick={() => setFilterMenuOpen((prev) => !prev)}
              aria-expanded={filterMenuOpen}
              aria-haspopup="dialog"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                activeFilterCount > 0
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border-subtle bg-bg/70 text-text-secondary hover:border-border-strong hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>Filter</span>
              {activeFilterCount > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-accent px-1 text-[10px] font-semibold text-text-on-accent tabular-nums">
                  {activeFilterCount}
                </span>
              ) : null}
            </button>

            {filterMenuOpen ? (
              <div
                role="dialog"
                aria-label="Filter tasks"
                className="absolute top-9 right-0 z-[var(--z-header)] w-56 rounded-md border border-border-strong bg-surface-elevated p-3 shadow-elevated"
              >
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold tracking-[0.04em] text-text-muted uppercase">
                      Priority
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(['all', 'high', 'medium', 'low'] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => onPriorityFilterChange(value)}
                          className={cn(
                            'rounded-sm border px-2 py-1 text-[11px] font-medium capitalize transition-colors',
                            filterPriority === value
                              ? 'border-accent-border bg-accent-soft text-text-primary'
                              : 'border-border-subtle bg-bg/60 text-text-secondary hover:bg-surface-hover',
                          )}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold tracking-[0.04em] text-text-muted uppercase">
                      Status
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { value: 'all', label: 'All' },
                          { value: 'todo', label: 'To Do' },
                          { value: 'in_progress', label: 'In Progress' },
                          { value: 'done', label: 'Completed' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onStatusFilterChange(opt.value)}
                          className={cn(
                            'rounded-sm border px-2 py-1 text-[11px] font-medium transition-colors',
                            filterStatus === opt.value
                              ? 'border-accent-border bg-accent-soft text-text-primary'
                              : 'border-border-subtle bg-bg/60 text-text-secondary hover:bg-surface-hover',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {activeFilterCount > 0 || selectedProjectId !== null ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClearFilters();
                        setFilterMenuOpen(false);
                      }}
                      className="w-full rounded-sm border border-border-subtle px-2 py-1 text-xs font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    >
                      Clear all filters
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Sort dropdown */}
          <div ref={sortRef} className="relative">
            <button
              type="button"
              onClick={() => setSortMenuOpen((prev) => !prev)}
              aria-expanded={sortMenuOpen}
              aria-haspopup="menu"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-bg/70 px-2.5 text-xs font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
            >
              <ArrowUpDown size={13} strokeWidth={1.85} className="text-text-muted" aria-hidden="true" />
              <span>Sort: {currentSortLabel}</span>
              <ChevronDown size={12} strokeWidth={1.85} className="text-text-muted" aria-hidden="true" />
            </button>

            {sortMenuOpen ? (
              <div
                role="menu"
                aria-label="Sort tasks"
                className="absolute top-9 right-0 z-[var(--z-header)] w-36 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
              >
                {SORT_OPTIONS.map((option) => {
                  const active = sortBy === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onSortChange(option.value);
                        setSortMenuOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs',
                        active
                          ? 'bg-accent-soft font-medium text-text-primary'
                          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                      )}
                    >
                      <span>{option.label}</span>
                      {active ? <Check size={12} className="text-accent" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
