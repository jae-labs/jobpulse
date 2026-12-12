import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import {
  Search,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  SlidersHorizontal,
  RefreshCw,
  X,
  Columns2,
  Rows3,
  Map as MapIcon,
} from 'lucide-react';
import type { Job, JobStatus, JobFilterStatus, OverviewMetrics } from '../../types/job';
import { STATUS_LIST } from '../../types/job';
import { JobCard } from './JobCard';
import { JobDetailInspector } from './JobDetailInspector';
import { Button, Card, EmptyState, Pill, Range, TextField } from '@jae-labs/ui';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import { useJobByIdQuery, useJobsInfiniteQuery, useUpdateJobSavedMutation } from '../../hooks/useQueries';
import { formatNumber } from '../../lib/i18n';
import { getSectorLabel } from '../../lib/sectors';
import { statusPillTone } from '../../lib/statusTone';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useJobFilters, type SortField } from './useJobFilters';
import { useKeyboardNavigation } from './useKeyboardNavigation';
import { useJobLayout } from './useJobLayout';
import { SearchPlaceholder } from './SearchPlaceholder';

export type { SortField };
const JobsMapView = lazy(() => import('./JobsMapView'));

interface JobsViewProps {
  jobs?: Job[];
  overviewMetrics?: OverviewMetrics;
  selectedJob?: Job | null;
  onSelectJob: (job: Job | null) => void;
  onUpdateStatus?: (job: Job, status: JobStatus) => Promise<void>;
  isUpdating?: boolean;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  initialStatusFilter?: 'all' | JobFilterStatus;
  initialSectorFilter?: string;
  initialMinMatch?: number;
  onFilterReset?: () => void;
  onOpenCommandMenu?: () => void;
  userId?: string | null;
}


const REGIONAL_LOCATIONS = [
  { id: 'dublin', label: 'Dublin' },
  { id: 'cork', label: 'Cork' },
  { id: 'galway', label: 'Galway' },
  { id: 'kildare', label: 'Kildare' },
  { id: 'laois', label: 'Laois' },
  { id: 'kilkenny', label: 'Kilkenny' },
  { id: 'ireland', label: 'Ireland' },
] as const;


export const JobsView: React.FC<JobsViewProps> = ({
  jobs = [],
  overviewMetrics,
  selectedJob,
  onSelectJob,
  onUpdateStatus,
  isUpdating = false,
  searchQuery: controlledSearch,
  onSearchChange: setControlledSearch,
  initialStatusFilter = 'new',
  initialSectorFilter = 'all',
  initialMinMatch = 0,
  onFilterReset,
  onOpenCommandMenu,
  userId,
}) => {
  // TanStack Virtual mutates its instance; React Compiler must not memoize this component.
  "use no memo";
  const { t, i18n } = useTranslation('translation');
  const { layoutMode, setLayoutMode, toggleMap, isCompact } = useJobLayout();
  const [isDetailFullScreen, setIsDetailFullScreen] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);


  const {
    statusFilter,
    setStatusFilter,
    availability,
    setAvailability,
    sectorFilter,
    setSectorFilter,
    minMatch,
    setMinMatch,
    locationFilter,
    setLocationFilter,
    salaryFilter,
    setSalaryFilter,
    urlJobId,
    updateUrlParam,
    activeSearch,
    inputDisplayValue,
    handleQueryChange,
    sortField,
    sortDir,
    toggleSort,
    resetFilters,
    queryParams,
  } = useJobFilters({
    searchQuery: controlledSearch,
    onSearchChange: setControlledSearch,
    initialStatusFilter,
    initialSectorFilter,
    initialMinMatch,
  });

  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const activeDetailedFilterCount = useMemo(() => {
    let count = 0;
    if (sectorFilter !== 'all') count++;
    if (minMatch > 0) count++;
    if (locationFilter !== 'all') count++;
    if (salaryFilter !== 'all') count++;
    return count;
  }, [sectorFilter, minMatch, locationFilter, salaryFilter]);

  const { data: linkedJob, isLoading: isLinkedLoading, isError: isLinkedError, refetch: refetchLinked } = useJobByIdQuery(urlJobId ?? selectedJob?.id, userId, Boolean(urlJobId || selectedJob));

  useEffect(() => {
    if (!isDetailFullScreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isDetailFullScreen]);

  const cardRefs = useRef<Map<number, HTMLElement>>(new Map());
  const cardRefCallbacks = useRef(new Map<number, (el: HTMLButtonElement | null) => void>());
  const getCardRefCallback = useCallback((id: number) => {
    let cb = cardRefCallbacks.current.get(id);
    if (!cb) {
      cb = (el: HTMLButtonElement | null) => {
        if (el) cardRefs.current.set(id, el);
        else cardRefs.current.delete(id);
      };
      cardRefCallbacks.current.set(id, cb);
    }
    return cb;
  }, []);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const scrollToLocationResults = useRef(false);
  const selectMapLocation = useCallback((location: string) => {
    setLocationFilter(location);
    setLayoutMode('list');
    setIsDetailFullScreen(false);
    onSelectJob(null);
    scrollToLocationResults.current = true;
  }, [setLocationFilter, setLayoutMode, onSelectJob]);

  const dialogContentRef = useRef<HTMLDivElement>(null);

  const {
    data: pageQueryData,
    isLoading: isPageLoading,
    isFetching: isPageFetching,
    isError: isPageError,
    isFetchNextPageError: isNextPageError,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useJobsInfiniteQuery(userId, queryParams, Boolean(userId));

  const savedMutation = useUpdateJobSavedMutation(userId);
  const handleToggleSaved = useCallback((job: Job) => {
    savedMutation.mutate({ job, saved: !job.is_saved });
  }, [savedMutation]);

  const pageItems = useMemo(() =>
    pageQueryData?.pages.flatMap(p => p.items) ?? [],
    [pageQueryData]
  );
  const pageTotal = pageQueryData?.pages[0]?.total ?? 0;

  const isServerPaginated = Boolean(pageQueryData);

  const totalCatalogCount = overviewMetrics?.total ?? (jobs.length > 0 ? jobs.length : pageTotal);

  const statusCounts = useMemo(() => {
    if (overviewMetrics?.counts) {
      return {
        all: overviewMetrics.total,
        ...overviewMetrics.counts,
      };
    }
    const sourceJobs = isServerPaginated ? pageItems : jobs;
    const counts: Record<string, number> = { all: sourceJobs.length, saved: sourceJobs.filter((job) => job.is_saved).length };
    for (const s of STATUS_LIST) {
      counts[s] = 0;
    }
    counts['not_interested'] = 0;
    for (let i = 0; i < sourceJobs.length; i++) {
      const st = sourceJobs[i].status;
      if (st in counts) {
        counts[st]++;
      }
    }
    return counts;
  }, [jobs, overviewMetrics, pageItems, isServerPaginated]);

  const availableSectors = useMemo(() => {
    if (overviewMetrics?.categories && overviewMetrics.categories.length > 0) {
      return overviewMetrics.categories.map((c) => ({
        sector: c.name,
        count: c.value,
      }));
    }
    if (isServerPaginated) return [];
    const counts = new Map<string, number>();
    const sourceJobs = jobs;
    for (const j of sourceJobs) {
      const sector = (j.sector || 'Uncategorized').trim();
      counts.set(sector, (counts.get(sector) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([sector, count]) => ({ sector, count }));
  }, [isServerPaginated, jobs, overviewMetrics]);

  const activeSectorFilter = sectorFilter;

  const availableLocations = useMemo(() => {
    if (overviewMetrics) return overviewMetrics.locations;
    if (isServerPaginated) return [];
    const counts = new Map<string, number>();
    const sourceJobs = jobs;
    for (const j of sourceJobs) {
      const loc = (j.location || '').trim();
      if (loc) {
        counts.set(loc, (counts.get(loc) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([loc, count]) => ({ loc, count }));
  }, [isServerPaginated, jobs, overviewMetrics]);

  const activeLocationFilter = locationFilter;

  const [explicitSortField, setExplicitSortField] = useState<SortField | null>(null);

  const [localMatch, setLocalMatch] = useState(minMatch);
  useEffect(() => setLocalMatch(minMatch), [minMatch]);

  const salaryOptions = useMemo(() => ['all', 'disclosed', ...Array.from({ length: 30 }, (_, index) => `${(index + 1) * 10}k`)], []);
  const [localSalaryIndex, setLocalSalaryIndex] = useState(Math.max(0, salaryOptions.indexOf(salaryFilter)));
  useEffect(() => setLocalSalaryIndex(Math.max(0, salaryOptions.indexOf(salaryFilter))), [salaryFilter, salaryOptions]);

  const getSalaryLabel = (index: number) => {
    const value = salaryOptions[index];
    if (value === 'all') return t('jobs.any');
    if (value === 'disclosed') return t('jobs.salaryDisclosedShort');
    return t('jobs.salaryThreshold', { amount: formatNumber(Number(value.slice(0, -1)), i18n.language) });
  };

  const hasActiveFilters = Boolean(
    activeSearch.trim() ||
    statusFilter !== 'all' ||
    minMatch > 0 ||
    activeLocationFilter !== 'all' ||
    activeSectorFilter !== 'all' ||
    salaryFilter !== 'all' ||
    sortField !== 'match' ||
    sortDir !== 'desc' ||
    explicitSortField !== null
  );

  const handleToggleSort = (field: SortField) => {
    if (explicitSortField !== field) {
      const defaultDir = field === 'match' || field === 'salary' ? 'desc' : 'asc';
      setExplicitSortField(field);
      toggleSort(field, defaultDir);
    } else {
      toggleSort(field);
    }
  };

  const handleResetFilters = () => {
    resetFilters();
    setExplicitSortField(null);
    onFilterReset?.();
  };

  const displayedJobs = isServerPaginated ? pageItems : jobs;
  const totalMatchingCount = pageQueryData ? pageTotal : displayedJobs.length;
  const hasMoreRow = Boolean(hasNextPage);

  useEffect(() => {
    if (layoutMode !== 'list' || !scrollToLocationResults.current || !listContainerRef.current) return;
    const list = listContainerRef.current;
    scrollToLocationResults.current = false;
    list.focus({ preventScroll: true });
    list.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [layoutMode, isPageLoading, displayedJobs.length]);

  const getScrollElement = useCallback(() => listContainerRef.current, []);
  const estimateSize = useCallback(() => 140, []);
  const getItemKey = useCallback(
    (index: number) => {
      if (index >= displayedJobs.length) return 'load-more-row';
      return displayedJobs[index]?.id ?? index;
    },
    [displayedJobs]
  );

  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: displayedJobs.length + (hasMoreRow ? 1 : 0),
    getScrollElement,
    estimateSize,
    overscan: 6,
    getItemKey,
    paddingEnd: isCompact ? 12 : 8,
  });

  // Detail state follows the owner-scoped query after save/unsave, even if the job leaves the active filter.
  // URL and parent selection can arrive in separate renders during keyboard navigation.
  // Resolve the URL from loaded jobs immediately instead of blanking the inspector.
  const inspectorSelection = urlJobId !== null && selectedJob?.id !== urlJobId
    ? displayedJobs.find((job) => job.id === urlJobId) ?? (linkedJob?.id === urlJobId ? linkedJob : null)
    : selectedJob;
  const inspectedJob = inspectorSelection
    ? (linkedJob?.id === inspectorSelection.id ? linkedJob : displayedJobs.find((job) => job.id === inspectorSelection.id) ?? inspectorSelection)
    : null;

  const prevFilterSignature = useRef(JSON.stringify(queryParams));
  const pendingAutoSelectRef = useRef<string | null>(null);

  useEffect(() => {
    const currentSignature = JSON.stringify(queryParams);
    if (urlJobId !== null) {
      pendingAutoSelectRef.current = null;
      return;
    }
    if (prevFilterSignature.current !== currentSignature) {
      pendingAutoSelectRef.current = currentSignature;
      prevFilterSignature.current = currentSignature;
    }
  }, [queryParams, urlJobId]);

  useEffect(() => {
    const currentSignature = JSON.stringify(queryParams);
    if (urlJobId === null && pendingAutoSelectRef.current === currentSignature && !isPageFetching) {
      if (displayedJobs.length > 0) {
        onSelectJob(displayedJobs[0]);
        if (listContainerRef.current && document.activeElement && document.activeElement.tagName === 'BUTTON') {
          listContainerRef.current.focus({ preventScroll: true });
        }
      } else {
        onSelectJob(null);
      }
      pendingAutoSelectRef.current = null;
    }
  }, [isPageFetching, displayedJobs, queryParams, onSelectJob, urlJobId]);

  // Track whether deep link has been handled so toggling layoutMode doesn't trigger full-screen
  const initialDeepLinkHandledRef = useRef<number | null>(null);
  const keyboardSelectionRef = useRef<number | null>(null);
  const selectionDismissedRef = useRef(false);
  const closeInspector = useCallback(() => {
    selectionDismissedRef.current = true;
    setIsDetailFullScreen(false);
    onSelectJob(null);
    updateUrlParam('job', null);
  }, [onSelectJob, updateUrlParam]);

  // Auto-select job from URL param or default to first in split mode
  useEffect(() => {
    if (urlJobId !== null) {
      const match = displayedJobs.find((j) => j.id === urlJobId) ?? linkedJob;
      if (match && match.id !== selectedJob?.id) {
        onSelectJob(match);
      }
      // Only open full-screen once on initial deep-link arrival, not when simply toggling layoutMode
      if (match && initialDeepLinkHandledRef.current !== urlJobId) {
        const selectionOnly = keyboardSelectionRef.current === urlJobId;
        keyboardSelectionRef.current = null;
        initialDeepLinkHandledRef.current = urlJobId;
        if (!selectionOnly && (layoutMode === 'list' || layoutMode === 'map' || isCompact)) {
          setIsDetailFullScreen(true);
        }
      }
      return;
    }
    initialDeepLinkHandledRef.current = null;
    if (displayedJobs.length === 0) return;
    if (layoutMode === 'split' && !selectedJob && !selectionDismissedRef.current && typeof window !== 'undefined' && window.innerWidth >= 1024) {
      onSelectJob(displayedJobs[0]);
    }
  }, [urlJobId, layoutMode, selectedJob, displayedJobs, linkedJob, onSelectJob, isCompact]);

  const handleKeyboardSelect = useCallback((job: Job | null) => {
    // Keyboard selection updates the URL without turning it into an inspector deep link.
    keyboardSelectionRef.current = job?.id ?? null;
    onSelectJob(job);
  }, [onSelectJob]);

  useKeyboardNavigation({
    displayedJobs,
    selectedJob: inspectedJob,
    onSelectJob: handleKeyboardSelect,
    onUpdateStatus,
    onToggleSaved: handleToggleSaved,
    isDetailFullScreen,
    setIsDetailFullScreen,
    layoutMode,
    setLayoutMode,
    updateUrlParam,
    scrollToIndex: (index, options) => virtualizer.scrollToIndex(index, options),
    cardRefs,
  });

  // Ensure DOM focus moves to the selected card when keyboard navigation changes selectedJob
  useEffect(() => {
    if (!selectedJob) return;
    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLElement && activeEl.dataset.jobCard === 'true') {
      const targetCard = cardRefs.current.get(selectedJob.id) ||
        listContainerRef.current?.querySelector<HTMLElement>(`[data-job-id="${selectedJob.id}"]`);
      if (targetCard && targetCard !== activeEl) {
        targetCard.focus({ preventScroll: true });
      }
    }
  }, [selectedJob]);

  const handleCardClick = useCallback((job: Job) => {
    onSelectJob(job);
    updateUrlParam('job', String(job.id));
    initialDeepLinkHandledRef.current = job.id;
    if (layoutMode === 'list') {
      setIsDetailFullScreen(true);
    } else if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsDetailFullScreen(true);
    }
  }, [layoutMode, onSelectJob, updateUrlParam]);

  return (
    <div className="flex flex-col flex-1 min-h-0 space-y-3">
      <Card className="shrink-0 space-y-2.5 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:w-auto sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ds-text-muted" />
            <TextField
              type="search"
              aria-label={t('jobs.searchLabel')}
              value={inputDisplayValue}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              placeholder=""
              className="h-auto border-ds-border bg-ds-surface py-1.5 pl-9 pr-8 sm:pr-16 text-xs focus:bg-ds-surface"
            />
            {!isSearchFocused && !inputDisplayValue && <SearchPlaceholder />}
            {inputDisplayValue && (
              <button
                type="button"
                onClick={() => handleQueryChange('')}
                className="absolute right-2 sm:right-12 top-1/2 -translate-y-1/2 rounded-ds-control p-0.5 text-ds-text-muted hover:text-ds-text-primary"
                aria-label={t('jobs.clearSearch')}
              >
                <X className="size-3" />
              </button>
            )}
            {onOpenCommandMenu && (
              <button
                type="button"
                onClick={onOpenCommandMenu}
                className="hidden sm:inline-flex absolute right-2 top-1/2 -translate-y-1/2 items-center rounded-ds-control border border-ds-border bg-ds-panel px-1.5 py-0.5 font-mono text-xs text-ds-text-muted hover:border-ds-border-strong hover:text-ds-text-secondary cursor-pointer"
                title={t('jobs.openCommandMenu')}
                aria-label={t('jobs.openCommandMenu')}
              >
                ⌘K
              </button>
            )}
          </div>

          <div className="flex items-center rounded-ds-control border border-ds-border bg-ds-surface p-0.5">
            <button
              type="button"
              onClick={() => {
                setLayoutMode('split');
                setIsDetailFullScreen(false);
              }}
              className={`hidden lg:flex items-center gap-1.5 rounded-ds-control px-2.5 py-1 text-xs font-medium ds-motion-control cursor-pointer ${
                layoutMode === 'split'
                  ? 'bg-ds-hover text-ds-text-primary border border-ds-border-strong'
                  : 'text-ds-text-muted hover:text-ds-text-secondary hover:bg-ds-hover'
              }`}
              aria-pressed={layoutMode === 'split'}
            >
              <Columns2 className="size-3.5" />
              <span>{t('jobs.layoutSplit')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLayoutMode('list');
                setIsDetailFullScreen(false);
              }}
              className={`hidden lg:flex items-center gap-1.5 rounded-ds-control px-2.5 py-1 text-xs font-medium ds-motion-control cursor-pointer ${
                layoutMode === 'list'
                  ? 'bg-ds-hover text-ds-text-primary border border-ds-border-strong'
                  : 'text-ds-text-muted hover:text-ds-text-secondary hover:bg-ds-hover'
              }`}
              aria-pressed={layoutMode === 'list'}
            >
              <Rows3 className="size-3.5" />
              <span>{t('jobs.layoutList')}</span>
            </button>
            <button type="button" onClick={() => { toggleMap(); setIsDetailFullScreen(false); }}
              aria-pressed={layoutMode === 'map'}
              className={`flex items-center gap-1.5 rounded-ds-control px-2.5 py-1 text-xs font-medium ds-motion-control cursor-pointer ${layoutMode === 'map' ? 'bg-ds-hover text-ds-text-primary border border-ds-border-strong' : 'text-ds-text-muted hover:text-ds-text-secondary hover:bg-ds-hover'}`}>
              <MapIcon className="size-3.5" /><span>{t('jobs.layoutMap')}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFiltersOpen((prev) => !prev)}
              aria-expanded={isFiltersOpen}
              aria-label={t('common.filters')}
              className={`flex lg:hidden items-center gap-1.5 rounded-ds-control px-2.5 py-1 text-xs font-medium ds-motion-control cursor-pointer ${
                isFiltersOpen || activeDetailedFilterCount > 0
                  ? 'bg-ds-hover text-ds-text-primary border border-ds-border-strong'
                  : 'text-ds-text-muted hover:text-ds-text-secondary hover:bg-ds-hover'
              }`}
            >
              <SlidersHorizontal className="size-3.5" />
              <span>{t('common.filters')}</span>
              {activeDetailedFilterCount > 0 && (
                <span className="rounded-full bg-ds-accent/20 px-1 text-xs font-semibold text-ds-accent">
                  {activeDetailedFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-2 border-t border-ds-border text-xs">
          <div className={`${isFiltersOpen ? 'grid' : 'hidden lg:grid'} grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-center gap-1.5`}>
            <div className="ds-field-shell rounded-ds-control border px-2">
              <select aria-label={t('jobs.availability.label')} value={availability}
                onChange={(event) => { const value = event.target.value; if (value === 'active' || value === 'closed' || value === 'unverified' || value === 'all') setAvailability(value); }}
                className="ds-control-focus h-8 pointer-coarse:h-11 w-full bg-transparent text-xs text-ds-text-secondary outline-none">
                {(['active', 'unverified', 'closed', 'all'] as const).map((state) => <option key={state} value={state} className="bg-ds-panel">{t(`jobs.availability.${state}`)}</option>)}
              </select>
            </div>

            <div className="ds-field-shell flex w-full items-center justify-between rounded-ds-control border px-2 py-0">
              <div className="flex items-center min-w-0 flex-1 gap-2 w-full">
                <span className="text-xs text-ds-text-secondary leading-none shrink-0">{t('jobs.match')}</span>
                <Range
                  min={0}
                  max={100}
                  step={5}
                  value={localMatch}
                  onChange={(e) => setLocalMatch(Number(e.target.value))}
                  onPointerUp={(event) => setMinMatch(Number(event.currentTarget.value))}
                  onBlur={(event) => setMinMatch(Number(event.currentTarget.value))}
                  onKeyUp={(event) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) setMinMatch(Number(event.currentTarget.value)); }}
                  density="compact"
                  className="flex-1 min-w-8"
                  aria-label={t('jobs.minMatch')}
                  aria-valuetext={localMatch === 0 ? t('jobs.allMatches') : `${formatNumber(localMatch, i18n.language)}%+`}
                />
                <span className="text-xs font-medium text-ds-text-primary leading-none shrink-0 min-w-6 text-right whitespace-nowrap tabular-nums">{localMatch === 0 ? t('jobs.any') : `${formatNumber(localMatch, i18n.language)}%+`}</span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSort('match')}
                className="ml-1 flex size-8 pointer-coarse:size-11 items-center justify-center rounded-ds-control ds-focus-ring text-ds-text-muted hover:text-ds-text-secondary cursor-pointer shrink-0 ds-motion-control"
                title={t('jobs.sortByMatch')}
                aria-label={t('jobs.sortByMatch')}
              >
                {explicitSortField !== 'match' ? (
                  <ArrowUpDown className="size-3" />
                ) : sortDir === 'desc' ? (
                  <ArrowDown className="size-3 text-ds-text-secondary" />
                ) : (
                  <ArrowUp className="size-3 text-ds-text-secondary" />
                )}
              </button>
            </div>

            <div className="ds-field-shell flex w-full items-center justify-between rounded-ds-control border px-2 py-0">
              <div className="flex items-center min-w-0 flex-1 gap-2 w-full">
                <span className="text-xs text-ds-text-secondary leading-none shrink-0">{t('jobs.salary')}</span>
                <Range
                  min={0}
                  max={salaryOptions.length - 1}
                  step={1}
                  value={localSalaryIndex}
                  onChange={(e) => setLocalSalaryIndex(Number(e.target.value))}
                  onPointerUp={(event) => setSalaryFilter(salaryOptions[Number(event.currentTarget.value)])}
                  onBlur={(event) => setSalaryFilter(salaryOptions[Number(event.currentTarget.value)])}
                  onKeyUp={(event) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) setSalaryFilter(salaryOptions[Number(event.currentTarget.value)]); }}
                  density="compact"
                  className="flex-1 min-w-8"
                  aria-label={t('jobs.salary')}
                  aria-valuetext={localSalaryIndex === 0 ? t('jobs.allSalaries') : localSalaryIndex === 1 ? t('jobs.disclosedOnly') : getSalaryLabel(localSalaryIndex)}
                />
                <span className="text-xs font-medium text-ds-text-primary leading-none shrink-0 min-w-6 text-right whitespace-nowrap tabular-nums">{getSalaryLabel(localSalaryIndex)}</span>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSort('salary')}
                className="ml-1 flex size-8 pointer-coarse:size-11 items-center justify-center rounded-ds-control ds-focus-ring text-ds-text-muted hover:text-ds-text-secondary cursor-pointer shrink-0 ds-motion-control"
                title={t('jobs.sortBySalary')}
                aria-label={t('jobs.sortBySalary')}
              >
                {explicitSortField !== 'salary' ? (
                  <ArrowUpDown className="size-3" />
                ) : sortDir === 'desc' ? (
                  <ArrowDown className="size-3 text-ds-text-secondary" />
                ) : (
                  <ArrowUp className="size-3 text-ds-text-secondary" />
                )}
              </button>
            </div>

            <div className="ds-field-shell flex w-full items-center justify-between rounded-ds-control border px-2 py-0">
              <div className="flex items-center min-w-0 flex-1">
                <select
                  aria-label={t('jobs.allSectors')}
                  value={activeSectorFilter}
                  onChange={(e) => setSectorFilter(e.target.value)}
                  className="ds-control-focus w-full cursor-pointer truncate bg-transparent text-xs text-ds-text-secondary outline-none h-8 pointer-coarse:h-11 min-w-0"
                >
                  <option value="all" className="bg-ds-panel text-ds-text-secondary">
                    {t('jobs.allSectors')} ({totalCatalogCount})
                  </option>
                  {activeSectorFilter !== 'all' && !availableSectors.some(({ sector }) => sector === activeSectorFilter) && (
                    <option value={activeSectorFilter}>{getSectorLabel(activeSectorFilter, t)}</option>
                  )}
                  {availableSectors.map(({ sector, count }) => (
                    <option key={sector} value={sector} className="bg-ds-panel text-ds-text-secondary">
                      {getSectorLabel(sector, t)} ({formatNumber(count, i18n.language)})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSort('category')}
                className="ml-1 flex size-8 pointer-coarse:size-11 items-center justify-center rounded-ds-control ds-focus-ring text-ds-text-muted hover:text-ds-text-secondary cursor-pointer shrink-0 ds-motion-control"
                title={t('jobs.sortByCategory')}
                aria-label={t('jobs.sortByCategory')}
              >
                {explicitSortField !== 'category' ? (
                  <ArrowUpDown className="size-3" />
                ) : sortDir === 'desc' ? (
                  <ArrowDown className="size-3 text-ds-text-secondary" />
                ) : (
                  <ArrowUp className="size-3 text-ds-text-secondary" />
                )}
              </button>
            </div>

            <div className="ds-field-shell flex w-full items-center justify-between rounded-ds-control border px-2 py-0">
              <div className="flex items-center min-w-0 flex-1">
                <select
                  aria-label={t('jobs.allLocations')}
                  value={activeLocationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="ds-control-focus w-full cursor-pointer truncate bg-transparent text-xs text-ds-text-secondary outline-none h-8 pointer-coarse:h-11 min-w-0"
                >
                  <option value="all" className="bg-ds-panel text-ds-text-secondary">
                    {t('jobs.allLocations')} ({totalCatalogCount})
                  </option>
                  {activeLocationFilter !== 'all' &&
                    !REGIONAL_LOCATIONS.some((region) => region.id === activeLocationFilter) &&
                    !availableLocations.some(({ loc }) => loc.slice(0, 80) === activeLocationFilter && !REGIONAL_LOCATIONS.some((region) => region.id === loc.toLowerCase())) ?
                    <option value={activeLocationFilter}>{activeLocationFilter}</option> : null}
                  <optgroup label={t('jobs.regionalHubs')} className="bg-ds-panel text-ds-text-muted">
                    {REGIONAL_LOCATIONS.map((region) => (
                      <option key={region.id} value={region.id} className="bg-ds-panel text-ds-text-secondary">
                        {region.id === 'ireland' ? t('jobs.irelandNationalRemote') : region.label}
                      </option>
                    ))}
                  </optgroup>
                  {availableLocations.length > 0 && (
                    <optgroup label={t('jobs.discoveredLocations')} className="bg-ds-panel text-ds-text-muted">
                      {availableLocations
                        .filter((l) => !REGIONAL_LOCATIONS.some((r) => r.id === l.loc.toLowerCase()))
                        .map(({ loc, count }) => (
                          <option key={loc} value={loc.slice(0,80)} className="bg-ds-panel text-ds-text-secondary">
                            {loc} ({count})
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSort('location')}
                className="ml-1 flex size-8 pointer-coarse:size-11 items-center justify-center rounded-ds-control ds-focus-ring text-ds-text-muted hover:text-ds-text-secondary cursor-pointer shrink-0 ds-motion-control"
                title={t('jobs.sortByLocation')}
                aria-label={t('jobs.sortByLocation')}
              >
                {explicitSortField !== 'location' ? (
                  <ArrowUpDown className="size-3" />
                ) : sortDir === 'desc' ? (
                  <ArrowDown className="size-3 text-ds-text-secondary" />
                ) : (
                  <ArrowUp className="size-3 text-ds-text-secondary" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
              {[...STATUS_LIST, 'not_interested' as const, 'saved' as const].map((status) => {
                const active = statusFilter === status;
                return (
                  <Pill
                    key={status}
                    label={t(`status.${status}`)}
                    count={formatNumber(statusCounts[status] || 0, i18n.language)}
                    active={active}
                    tone={statusPillTone[status]}
                    onClick={() => setStatusFilter(status)}
                    className="capitalize"
                  />
                );
              })}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="quiet"
                size="xs"
                onClick={handleResetFilters}
              >
                <span>{t('common.resetFilters')}</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {layoutMode !== 'map' && <div className="shrink-0 flex items-center justify-between px-1 text-xs text-ds-text-secondary font-mono">
        <div className="flex items-center gap-3">
          <span>
            {t('jobs.showing')} <strong className="text-ds-text-primary font-semibold">{displayedJobs.length}</strong> {t('jobs.of')} {totalMatchingCount} {t('jobs.opportunities')}
          </span>
          <span className="hidden sm:inline-block text-ds-text-muted">·</span>
          <span className="hidden sm:inline-block text-ds-text-muted font-sans">
            {t('shortcuts.press')} <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">↑</kbd> / <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">↓</kbd> {t('shortcuts.cycle')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">f</kbd> {t('shortcuts.fullscreen')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">←</kbd> / <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">→</kbd> {t('shortcuts.status')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">↵</kbd> {t('shortcuts.apply')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">s</kbd> {t('shortcuts.star')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">d</kbd> {t('shortcuts.delete')} · <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">S</kbd> / <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">L</kbd> / <kbd className="rounded-ds-control border border-ds-border-strong bg-ds-panel px-1.5 py-0.5 text-xs font-mono text-ds-text-secondary font-medium">M</kbd> {t('shortcuts.layout')}
          </span>
        </div>
      </div>}

      {urlJobId && !linkedJob && !displayedJobs.some(job => job.id === urlJobId) && (
        <div role={isLinkedError ? 'alert' : 'status'} className="border-b border-ds-border p-4 text-sm text-ds-text-secondary">
          {isLinkedLoading ? t('common.loading') : isLinkedError ? t('common.loadError') : t('jobs.linkedJobUnavailable')}
          {isLinkedError && <Button variant="secondary" size="sm" onClick={() => void refetchLinked()}>{t('common.retry')}</Button>}
        </div>
      )}
      {savedMutation.isError && <p role="alert" className="text-xs text-ds-negative">{t('jobs.saveJobError')}</p>}

      {layoutMode === 'map' ? (
        <Suspense fallback={<div role="status">{t('jobs.mapLoading')}</div>}>
          <JobsMapView userId={userId} filters={queryParams} onSelectLocation={isCompact ? selectMapLocation : undefined} onSelectJob={(id) => {
            updateUrlParam('job', String(id)); setIsDetailFullScreen(true);
          }} />
        </Suspense>
      ) : isPageError && !isNextPageError ? (
        <div className="flex-1 min-h-0 flex items-center justify-center p-6">
          <EmptyState
            icon={SlidersHorizontal}
            title={t('common.error')}
            description={t('common.networkError')}
            action={<Button variant="secondary" onClick={() => void refetch()}>{t('common.retry')}</Button>}
            className="max-w-md mx-auto p-12"
          />
        </div>
      ) : isPageLoading && displayedJobs.length === 0 ? (
        <div className="flex-1 min-h-0 flex items-center justify-center p-6">
          <Card className="p-12 text-center space-y-3 max-w-md mx-auto">
            <RefreshCw className="size-6 animate-spin mx-auto text-ds-text-muted" />
            <div className="text-xs font-medium text-ds-text-secondary">{t('jobs.loadingOpportunities')}</div>
          </Card>
        </div>
      ) : displayedJobs.length > 0 ? (
        <div className={`flex-1 min-h-0 grid gap-3.5 ${layoutMode === 'split' ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
          <div
            ref={listContainerRef}
            tabIndex={-1}
            className={`h-full min-h-0 overflow-y-auto overscroll-contain pr-1 outline-none ${layoutMode === 'split' ? 'lg:col-span-5 xl:col-span-5' : 'w-full'}`}
          >
            <div
              className="relative w-full"
              style={{ height: `${virtualizer.getTotalSize()}px`, minHeight: '100%' }}
            >
              {virtualizer.getVirtualItems().map((virtualItem) => {
                const isLoaderRow = virtualItem.index >= displayedJobs.length;

                if (isLoaderRow) {
                  return (
                    <div
                      key="load-more-row"
                      ref={virtualizer.measureElement}
                      data-index={virtualItem.index}
                      className="absolute left-0 top-0 w-full flex flex-col items-center gap-2 pt-2 pb-8"
                      style={{ transform: `translateY(${virtualItem.start}px)` }}
                    >
                      {isNextPageError && <p role="alert" className="text-center text-xs text-ds-negative">{t('jobs.loadMoreError')}</p>}
                      <Button
                        variant="secondary"
                        onClick={() => void fetchNextPage()}
                        disabled={isFetchingNextPage}
                        size="sm"
                      >
                        {isFetchingNextPage ? (
                          <RefreshCw className="size-3 mr-1.5 animate-spin inline" />
                        ) : null}
                        <span>{isNextPageError ? t('common.retry') : t('jobs.loadMore', { count: 40 })}</span>
                      </Button>
                    </div>
                  );
                }

                const job = displayedJobs[virtualItem.index];
                if (!job) return null;

                const isCardSelected = selectedJob?.id === job.id;
                const isCardFocusable = selectedJob ? isCardSelected : virtualItem.index === 0;
                return (
                  <div
                    key={job.id}
                    ref={virtualizer.measureElement}
                    data-index={virtualItem.index}
                    className="absolute left-0 top-0 w-full pb-2"
                    style={{ transform: `translateY(${virtualItem.start}px)` }}
                  >
                    <JobCard
                      ref={getCardRefCallback(job.id)}
                      job={job}
                      userId={userId}
                      isSelected={isCardSelected}
                      tabIndex={isCardFocusable ? 0 : -1}
                      onSelect={handleCardClick}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {layoutMode === 'split' && (
            <Card className="hidden lg:flex lg:flex-col lg:col-span-7 xl:col-span-7 h-full min-h-0 overflow-hidden">
              <JobDetailInspector
                job={inspectedJob}
                onUpdateStatus={onUpdateStatus || (async () => {})}
                isUpdating={isUpdating}
                onClose={closeInspector}
                isFullScreen={false}
                onToggleFullScreen={() => setIsDetailFullScreen(true)}
                userId={userId}
              />
            </Card>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex items-center justify-center p-6">
          <EmptyState
            icon={SlidersHorizontal}
            title={t('jobs.noOpportunitiesFound')}
            description={t('jobs.noOpportunitiesPrompt')}
            action={
              <Button
                variant="secondary"
                onClick={handleResetFilters}
                size="sm"
              >
                <span>{t('common.resetFilters')}</span>
              </Button>
            }
            className="max-w-md mx-auto p-12"
          />
        </div>
      )}

      <DialogPrimitive.Root open={isDetailFullScreen} onOpenChange={(open) => {
        if (!open && (isCompact || layoutMode !== 'split')) closeInspector();
        else setIsDetailFullScreen(open);
      }}>
      {isDetailFullScreen && (
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ds-canvas/65" />
          <DialogPrimitive.Content
            ref={dialogContentRef}
            aria-label={t('jobs.inspector.title')}
            id="fullscreen-job-dialog"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              dialogContentRef.current?.focus({ preventScroll: true });
            }}
            className="fixed inset-0 z-50 flex flex-col bg-ds-surface focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ds-accent"
          >
          <div className="flex h-full w-full flex-col overflow-hidden bg-ds-surface">
            <JobDetailInspector
              job={inspectedJob}
              onUpdateStatus={onUpdateStatus || (async () => {})}
              isUpdating={isUpdating}
              onClose={closeInspector}
              isFullScreen={true}
              onToggleFullScreen={() => {
                if (isCompact || layoutMode !== 'split') closeInspector();
                else setIsDetailFullScreen(false);
              }}
              userId={userId}
            />
          </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      )}
      </DialogPrimitive.Root>
    </div>
  );
};
