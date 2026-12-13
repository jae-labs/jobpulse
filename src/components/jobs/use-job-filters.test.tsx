import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useJobFilters } from './use-job-filters';
import type { ReactNode } from 'react';

describe('job filter URL contract', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;

  it('restores a previous search without committing an unfinished edit to that page', () => {
    vi.useFakeTimers();
    try {
      const historyWrapper = ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={['/?q=archive&status=saved', '/?q=garden&status=new']}>
          {children}
        </MemoryRouter>
      );
      const { result } = renderHook(
        () => ({ filters: useJobFilters(), navigate: useNavigate() }),
        { wrapper: historyWrapper }
      );

      act(() => result.current.filters.handleQueryChange('unfinished draft'));
      expect(result.current.filters.inputDisplayValue).toBe('unfinished draft');
      expect(result.current.filters.queryParams.search).toBe('garden');

      act(() => result.current.navigate(-1));
      act(() => vi.runOnlyPendingTimers());
      expect(result.current.filters.inputDisplayValue).toBe('archive');
      expect(result.current.filters.queryParams).toMatchObject({ search: 'archive', status: 'saved' });
      expect(result.current.filters.searchParams.get('q')).toBe('archive');

      act(() => result.current.filters.handleQueryChange('  curator  '));
      act(() => vi.runOnlyPendingTimers());
      expect(result.current.filters.searchParams.get('q')).toBe('curator');
      expect(result.current.filters.queryParams).toMatchObject({ search: 'curator', status: 'saved' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears a parent-owned search and preserves the open opportunity when resetting filters', () => {
    const onSearchChange = vi.fn();
    const linkedWrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={['/?job=42&q=old&location=Galway&salary=50k']}>
        {children}
      </MemoryRouter>
    );
    const { result, rerender } = renderHook(
      ({ searchQuery }) => useJobFilters({ searchQuery, onSearchChange }),
      { initialProps: { searchQuery: 'librarian' }, wrapper: linkedWrapper }
    );

    act(() => result.current.handleQueryChange('archivist'));
    expect(onSearchChange).toHaveBeenLastCalledWith('archivist');
    expect(result.current.queryParams.search).toBe('librarian');
    rerender({ searchQuery: 'archivist' });
    expect(result.current.queryParams.search).toBe('archivist');

    act(() => result.current.resetFilters());
    expect(onSearchChange.mock.calls).toEqual([['archivist'], ['']]);
    rerender({ searchQuery: '' });
    expect(result.current.queryParams).toMatchObject({ search: '', location: 'all', salary: 'all' });
    expect(result.current.searchParams.has('q')).toBe(false);
    expect(result.current.urlJobId).toBe(42);
  });
  it('keeps explicit neutral selections over initial view defaults', () => {
    const { result } = renderHook(() => useJobFilters({ initialStatusFilter: 'applied', initialSectorFilter: 'Engineering', initialMinMatch: 80 }), { wrapper });
    act(() => result.current.setStatusFilter('all'));
    act(() => result.current.setSectorFilter('all'));
    act(() => result.current.setMinMatch(0));
    expect(result.current.queryParams).toMatchObject({ status: 'all', sector: 'all', minMatch: 0 });
    act(() => result.current.resetFilters());
    expect(result.current.queryParams).toMatchObject({ status: 'all', sector: 'all', minMatch: 0 });
  });
  it('rejects malformed URL filters and IDs without issuing invalid RPC arguments', () => {
    const invalidWrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/?status=unknown&match=Infinity&job=-1']}>{children}</MemoryRouter>;
    const { result } = renderHook(() => useJobFilters(), { wrapper: invalidWrapper });
    expect(result.current.queryParams).toMatchObject({ status: 'all', minMatch: 0 });
    expect(result.current.urlJobId).toBeNull();
  });
  it('defaults to active browsing, retains history, and persists explicit availability', () => {
    const { result } = renderHook(() => useJobFilters(), { wrapper });
    expect(result.current.queryParams.availability).toBe('active');
    act(() => result.current.setStatusFilter('saved'));
    expect(result.current.queryParams.availability).toBe('all');
    act(() => result.current.setAvailability('unverified'));
    expect(result.current.searchParams.get('availability')).toBe('unverified');
    act(() => result.current.setStatusFilter('applied'));
    expect(result.current.queryParams.availability).toBe('unverified');
    act(() => result.current.resetFilters());
    expect(result.current.queryParams.availability).toBe('active');
  });

});
