// FILE: src/components/ui/DataTable.tsx
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { Button } from './Button';
import { EmptyState } from './states/EmptyState';

export type ColumnAlign = 'left' | 'center' | 'right';

export interface ColumnDef<T> {
  key: string;
  label?: string;
  labelKey?: string;
  align?: ColumnAlign;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  widthClassName?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> {
  columns: readonly ColumnDef<T>[];
  data: readonly T[];
  getRowKey: (row: T, index: number) => string;
  onRowClick?: (row: T) => void;
  toolbar?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  ariaLabel?: string;
  className?: string;
}

const ALIGN_CLASSES: Record<ColumnAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function DataTable<T>({
  columns,
  data,
  getRowKey,
  onRowClick,
  toolbar,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  ariaLabel,
  className = '',
}: DataTableProps<T>) {
  const { t } = useI18nStore();
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSortToggle = (col: ColumnDef<T>) => {
    if (!col.sortable) {
      return;
    }
    if (sortKey === col.key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDirection('asc');
    }
  };

  const sortedData = useMemo(() => {
    if (!sortKey) {
      return data;
    }
    const targetCol = columns.find((c) => c.key === sortKey);
    if (!targetCol || !targetCol.sortable) {
      return data;
    }

    const extractValue = (row: T): string | number => {
      if (targetCol.sortValue) {
        return targetCol.sortValue(row);
      }
      const record = row as Record<string, unknown>;
      const raw = record[targetCol.key];
      if (typeof raw === 'number' || typeof raw === 'string') {
        return raw;
      }
      return '';
    };

    const copy = [...data];
    copy.sort((a, b) => {
      const valA = extractValue(a);
      const valB = extractValue(b);
      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDirection === 'asc' ? valA - valB : valB - valA;
      }
      const strA = String(valA).toLocaleLowerCase('tr');
      const strB = String(valB).toLocaleLowerCase('tr');
      const cmp = strA.localeCompare(strB, 'tr');
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return copy;
  }, [data, columns, sortKey, sortDirection]);

  const resolveColumnHeader = (col: ColumnDef<T>): string => {
    if (col.labelKey) {
      const translated = t(col.labelKey);
      if (translated !== col.labelKey) {
        return translated;
      }
    }
    return col.label ?? col.key;
  };

  return (
    <div
      className={`rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-sm)] overflow-hidden flex flex-col ${className}`}
    >
      {toolbar && (
        <div className="p-[var(--space-4)] border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
          {toolbar}
        </div>
      )}

      {sortedData.length === 0 ? (
        <div className="p-[var(--space-6)]">
          <EmptyState
            title={emptyTitle ?? t('ui.tableEmptyTitle')}
            description={emptyDescription ?? t('ui.tableEmptyDescription')}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        </div>
      ) : (
        <>
          {/* Masaüstü / Tablet Tablo Görünümü */}
          <div className="hidden md:block w-full overflow-x-auto">
            <table
              aria-label={ariaLabel}
              className="w-full border-collapse text-[length:var(--text-sm)]"
            >
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
                  {columns.map((col) => {
                    const align = col.align ?? 'left';
                    const isSorted = sortKey === col.key;
                    const headerText = resolveColumnHeader(col);

                    return (
                      <th
                        key={col.key}
                        scope="col"
                        className={`px-[var(--space-4)] py-3 font-semibold text-[length:var(--text-xs)] uppercase tracking-wider text-[var(--text-secondary)] ${
                          ALIGN_CLASSES[align]
                        } ${col.widthClassName ?? ''}`}
                      >
                        {col.sortable ? (
                          <button
                            type="button"
                            onClick={() => handleSortToggle(col)}
                            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <span>{headerText}</span>
                            {isSorted ? (
                              sortDirection === 'asc' ? (
                                <ArrowUp
                                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ArrowDown
                                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                                  aria-hidden="true"
                                />
                              )
                            ) : (
                              <ArrowUpDown
                                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        ) : (
                          <span>{headerText}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {sortedData.map((row, rowIndex) => {
                  const rowKey = getRowKey(row, rowIndex);
                  return (
                    <tr
                      key={rowKey}
                      onClick={() => {
                        if (onRowClick) {
                          onRowClick(row);
                        }
                      }}
                      className={`transition-colors ${
                        onRowClick
                          ? 'hover:bg-[var(--bg-surface-hover)] cursor-pointer'
                          : 'hover:bg-[var(--bg-surface-muted)]/40'
                      }`}
                    >
                      {columns.map((col) => {
                        const align = col.align ?? 'left';
                        return (
                          <td
                            key={col.key}
                            className={`px-[var(--space-4)] py-3.5 text-[var(--text-primary)] align-middle ${
                              ALIGN_CLASSES[align]
                            } ${col.widthClassName ?? ''}`}
                          >
                            {col.render(row, rowIndex)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobil Duyarlı Kart Görünümü (Yatay Taşmasız) */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {sortedData.map((row, rowIndex) => {
              const rowKey = getRowKey(row, rowIndex);
              return (
                <div
                  key={rowKey}
                  onClick={() => {
                    if (onRowClick) {
                      onRowClick(row);
                    }
                  }}
                  className={`p-[var(--space-4)] flex flex-col gap-2.5 ${
                    onRowClick
                      ? 'hover:bg-[var(--bg-surface-hover)] cursor-pointer'
                      : ''
                  }`}
                >
                  {columns.map((col) => (
                    <div
                      key={col.key}
                      className="flex flex-col gap-1 min-w-0 break-words"
                    >
                      <span className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        {resolveColumnHeader(col)}
                      </span>
                      <div className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                        {col.render(row, rowIndex)}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          {/* Alt Bilgi & Cursor Sayfalama Çubuğu */}
          <div className="px-[var(--space-4)] py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex flex-wrap items-center justify-between gap-3">
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('ui.tableShowingCount', { count: sortedData.length })}
            </span>

            {hasMore && onLoadMore && (
              <Button
                variant="outline"
                size="sm"
                isSubmitting={isLoadingMore}
                onClick={onLoadMore}
              >
                {isLoadingMore ? t('ui.tableLoadingMore') : t('ui.tableLoadMore')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
