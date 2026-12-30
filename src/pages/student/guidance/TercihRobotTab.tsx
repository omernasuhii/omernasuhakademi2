// FILE: src/pages/student/guidance/TercihRobotTab.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookmarkCheck,
  BookmarkPlus,
  Info,
  MapPin,
  Printer,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input, Select, toast } from '@/components/ui';
import { auth } from '@/lib/infra/firebase';
import { searchDynamicGuidanceDepartments } from '@/lib/services/dynamic-catalog.service';
import { errorService } from '@/lib/services/error.service';
import {
  callGetTercihAiRecommendation,
  callSearchDepartments,
  type GetTercihAiRecommendationResult,
  type GuidanceDepartmentDto,
} from '@/lib/services/functions-client.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  addDepartmentToBasket,
  classifyDepartmentRiskBand,
  MAX_TERCIH_BASKET_ITEMS,
  type TercihRiskBand,
} from '@/lib/utils/guidance-engines';
import { CityStatsModal } from './tercih/CityStatsModal';
import { DepartmentStatsModal } from './tercih/DepartmentStatsModal';
import { PreferenceBasketModal } from './tercih/PreferenceBasketModal';
import { PrintablePreferenceView } from './tercih/PrintablePreferenceView';
import type {
  GuidanceScoreType,
  GuidanceUniversityType,
  NormalizedGuidanceDepartment,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface TercihTransferFilter {
  scoreType?: GuidanceScoreType | 'ALL';
  minRank?: number | null;
  maxRank?: number | null;
  studentRank?: number | null;
  studentScore?: number | null;
  queryText?: string;
}

export interface TercihRobotTabProps {
  studentUid: string;
  orgId: string | null;
  initialFilter?: TercihTransferFilter | null;
  onResultCountChange?: (count: number) => void;
}

function dtoToNormalized(dto: GuidanceDepartmentDto): NormalizedGuidanceDepartment {
  return {
    ...dto,
    searchTokens: [],
    isActive: true,
    isDeleted: false,
    contentHash: '',
  };
}

function readPersistedBasket(uid: string): NormalizedGuidanceDepartment[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(`focuson_tercih_basket_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NormalizedGuidanceDepartment[]).slice(0, MAX_TERCIH_BASKET_ITEMS) : [];
  } catch {
    return [];
  }
}

export const TercihRobotTab: React.FC<TercihRobotTabProps> = ({
  studentUid,
  orgId,
  initialFilter,
  onResultCountChange,
}) => {
  const { t, formatNumber } = useI18nStore();
  const { profile } = useAuthStore();
  const studentDisplayName = useMemo(() => {
    const full = `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim();
    return full || profile?.username || 'Öğrenci';
  }, [profile?.firstName, profile?.lastName, profile?.username]);

  const [queryText, setQueryText] = useState(initialFilter?.queryText ?? '');
  const [scoreType, setScoreType] = useState<GuidanceScoreType | 'ALL'>(initialFilter?.scoreType ?? 'ALL');
  const [cityFilter, setCityFilter] = useState<string>('ALL');
  const [universityType, setUniversityType] = useState<GuidanceUniversityType | 'ALL'>('ALL');
  const [minRankInput, setMinRankInput] = useState<string>(initialFilter?.minRank ? String(initialFilter.minRank) : '');
  const [maxRankInput, setMaxRankInput] = useState<string>(initialFilter?.maxRank ? String(initialFilter.maxRank) : '');
  const [studentRankInput, setStudentRankInput] = useState<string>(
    initialFilter?.studentRank ? String(initialFilter.studentRank) : ''
  );
  const [sortBy, setSortBy] = useState<'minRank_asc' | 'minScore_desc' | 'university_asc'>('minRank_asc');

  const [items, setItems] = useState<NormalizedGuidanceDepartment[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [availableCities, setAvailableCities] = useState<string[]>([]);
  const [stats, setStats] = useState<{
    minRank: number | null;
    maxRank: number | null;
    avgMinScore: number | null;
    totalQuota: number;
  }>({ minRank: null, maxRank: null, avgMinScore: null, totalQuota: 0 });

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedDept, setSelectedDept] = useState<NormalizedGuidanceDepartment | null>(null);

  const [basket, setBasket] = useState<NormalizedGuidanceDepartment[]>(() => readPersistedBasket(studentUid));
  const [isBasketOpen, setIsBasketOpen] = useState(false);
  const [isCityStatsOpen, setIsCityStatsOpen] = useState(false);
  const [isDeptStatsOpen, setIsDeptStatsOpen] = useState(false);
  const [isPrintViewOpen, setIsPrintViewOpen] = useState(false);

  const [isLoadingAi, setIsLoadingAi] = useState(false);
  const [aiRecommendation, setAiRecommendation] = useState<GetTercihAiRecommendationResult | null>(null);

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.scoreType !== undefined) setScoreType(initialFilter.scoreType);
    if (initialFilter.queryText !== undefined) setQueryText(initialFilter.queryText);
    if (initialFilter.minRank !== undefined) setMinRankInput(initialFilter.minRank ? String(initialFilter.minRank) : '');
    if (initialFilter.maxRank !== undefined) setMaxRankInput(initialFilter.maxRank ? String(initialFilter.maxRank) : '');
    if (initialFilter.studentRank !== undefined) {
      setStudentRankInput(initialFilter.studentRank ? String(initialFilter.studentRank) : '');
    }
  }, [initialFilter]);

  useEffect(() => {
    if (typeof window === 'undefined' || !studentUid) return;
    try {
      window.localStorage.setItem(`focuson_tercih_basket_${studentUid}`, JSON.stringify(basket));
    } catch {
      /* localStorage dolu veya kapalı */
    }
  }, [basket, studentUid]);

  const parsedStudentRank = useMemo(() => {
    const n = Number(studentRankInput);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }, [studentRankInput]);

  const runSearch = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const minRank = Number(minRankInput) > 0 ? Math.trunc(Number(minRankInput)) : null;
    const maxRank = Number(maxRankInput) > 0 ? Math.trunc(Number(maxRankInput)) : null;

    try {
      const res = await callSearchDepartments({
        scoreType: scoreType === 'ALL' ? null : scoreType,
        city: cityFilter === 'ALL' ? null : cityFilter,
        universityType: universityType === 'ALL' ? null : universityType,
        minRank,
        maxRank,
        queryText: queryText.trim() || null,
        sortBy,
        limit: 60,
      });
      const normalized = res.items.map(dtoToNormalized);
      setItems(normalized);
      setTotalMatched(res.totalMatched);
      setAvailableCities(res.facets.cities);
      setStats(res.stats);
      onResultCountChange?.(res.totalMatched);
    } catch {
      // Emulator/offline geliştirme ortamında doğrudan Firestore indeks-güvenli aramaya düş
      try {
        const rawFallback = await searchDynamicGuidanceDepartments({
          scoreType: scoreType === 'ALL' ? null : scoreType,
          city: cityFilter === 'ALL' ? null : cityFilter,
          universityType: universityType === 'ALL' ? null : universityType,
          queryText: queryText.trim() || null,
          limit: 120,
        });
        const fallback = rawFallback
          .filter((d) => {
            if (minRank !== null && (d.minRank === null || d.minRank < minRank)) return false;
            if (maxRank !== null && (d.minRank === null || d.minRank > maxRank)) return false;
            return true;
          })
          .slice(0, 60);
        setItems(fallback);
        setTotalMatched(fallback.length);
        const cities = Array.from(new Set(fallback.map((d) => d.city))).sort((a, b) => a.localeCompare(b, 'tr'));
        if (cities.length > 0) setAvailableCities(cities);
        const ranks = fallback.map((d) => d.minRank).filter((r): r is number => r !== null);
        const scores = fallback.map((d) => d.minScore).filter((s): s is number => s !== null);
        setStats({
          minRank: ranks.length > 0 ? Math.min(...ranks) : null,
          maxRank: ranks.length > 0 ? Math.max(...ranks) : null,
          avgMinScore: scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null,
          totalQuota: fallback.reduce((sum, d) => sum + (d.quota ?? 0), 0),
        });
        onResultCountChange?.(fallback.length);
      } catch (err) {
        errorService.capture(err, {
          source: 'client',
          collection: 'guidance_departments',
          operation: 'TercihRobotTab.runSearch',
        });
        setLoadError(err instanceof Error ? err.message : t('studentGuidance.tercih.loadError'));
      }
    } finally {
      setIsLoading(false);
    }
  }, [cityFilter, maxRankInput, minRankInput, onResultCountChange, queryText, scoreType, sortBy, t, universityType]);

  useEffect(() => {
    void runSearch();
  }, [runSearch]);

  const basketIds = useMemo(() => new Set(basket.map((b) => b.id)), [basket]);

  const handleToggleBasket = (dept: NormalizedGuidanceDepartment) => {
    if (basketIds.has(dept.id)) {
      setBasket((prev) => prev.filter((item) => item.id !== dept.id));
      toast.info(t('studentGuidance.tercih.removedFromBasket'));
      return;
    }
    const res = addDepartmentToBasket(basket, dept);
    if (res.status === 'full') {
      toast.warning(t('studentGuidance.tercih.basketFullError', { max: MAX_TERCIH_BASKET_ITEMS }));
      return;
    }
    setBasket(res.next);
    toast.success(t('studentGuidance.tercih.addedToBasket'));
  };

  const handleRequestAiRecommendation = async () => {
    if (isLoadingAi) return;
    if (!parsedStudentRank) {
      toast.warning(t('studentGuidance.tercih.enterRankForAi'));
      return;
    }
    setIsLoadingAi(true);
    try {
      const res = await callGetTercihAiRecommendation({
        scoreType: scoreType === 'ALL' ? 'SAY' : scoreType,
        studentRank: parsedStudentRank,
        studentScore: initialFilter?.studentScore ?? null,
        preferredCities: cityFilter !== 'ALL' ? [cityFilter] : [],
        preferredKeywords: queryText.trim() || null,
        orgId,
      });
      setAiRecommendation(res);
      toast.success(t('studentGuidance.tercih.aiReadyToast'));
    } catch {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) {
          throw new Error('Oturum doğrulaması gerekli.');
        }
        const candidatePool = items.slice(0, 36);
        const resp = await fetch('/api/tercih/ai-recommend', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            scoreType: scoreType === 'ALL' ? 'SAY' : scoreType,
            studentRank: parsedStudentRank,
            preferredCities: cityFilter !== 'ALL' ? [cityFilter] : [],
            preferredKeywords: queryText.trim() || null,
            candidates: candidatePool,
            basket,
          }),
        });
        const data = (await resp.json()) as {
          message?: string;
          coachSummary?: string;
          strategicTips?: string[];
          reachIds?: string[];
          targetIds?: string[];
          safeIds?: string[];
          modelUsed?: string;
          providerMode?: 'live' | 'emulator_stub';
        };
        if (!resp.ok) {
          throw new Error(data.message || t('studentGuidance.tercih.aiFailed'));
        }

        const byId = new Map(candidatePool.map((d) => [d.id, d]));
        const mapIds = (ids?: string[]): GuidanceDepartmentDto[] =>
          (ids ?? [])
            .map((id) => byId.get(id))
            .filter((d): d is NormalizedGuidanceDepartment => Boolean(d));

        const reach = mapIds(data.reachIds);
        const target = mapIds(data.targetIds);
        const safe = mapIds(data.safeIds);

        setAiRecommendation({
          reach,
          target,
          safe,
          coachSummary: data.coachSummary || '',
          strategicTips: data.strategicTips ?? [],
          modelUsed: data.modelUsed ?? 'gemini-helium',
          providerMode: data.providerMode ?? 'live',
          remainingQuota: null,
        });
        toast.success(t('studentGuidance.tercih.aiReadyToast'));
      } catch (err) {
        errorService.capture(err, {
          source: 'client',
          collection: 'guidance_departments',
          operation: 'TercihRobotTab.getAiRecommendation',
        });
        toast.error(err instanceof Error ? err.message : t('studentGuidance.tercih.aiFailed'));
      }
    } finally {
      setIsLoadingAi(false);
    }
  };

  const renderRiskBadge = (band: TercihRiskBand) => {
    if (band === 'reach') return <Badge tone="warning" size="sm">{t('studentGuidance.tercih.bandReach')}</Badge>;
    if (band === 'target') return <Badge tone="accent" size="sm">{t('studentGuidance.tercih.bandTarget')}</Badge>;
    if (band === 'safe') return <Badge tone="success" size="sm">{t('studentGuidance.tercih.bandSafe')}</Badge>;
    return null;
  };

  return (
    <section className="space-y-4">
      {/* Filtre Kartı */}
      <Card padding="md">
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5">
              <Input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={t('studentGuidance.searchPlaceholder')}
                leftAddon={<Search className="h-4 w-4" />}
              />
            </div>
            <div className="md:col-span-2">
              <Select
                value={scoreType}
                onChange={(e) => setScoreType(e.target.value as GuidanceScoreType | 'ALL')}
                options={[
                  { value: 'ALL', label: t('studentGuidance.scoreAll') },
                  { value: 'SAY', label: 'SAY' },
                  { value: 'EA', label: 'EA' },
                  { value: 'SOZ', label: 'SÖZ' },
                  { value: 'DIL', label: 'DİL' },
                  { value: 'TYT', label: 'TYT' },
                ]}
              />
            </div>
            <div className="md:col-span-3">
              <Select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: t('studentGuidance.tercih.allCities') },
                  ...availableCities.map((c) => ({ value: c, label: c })),
                ]}
              />
            </div>
            <div className="md:col-span-2">
              <Select
                value={universityType}
                onChange={(e) => setUniversityType(e.target.value as GuidanceUniversityType | 'ALL')}
                options={[
                  { value: 'ALL', label: t('studentGuidance.tercih.allUniTypes') },
                  { value: 'devlet', label: t('studentGuidance.tercih.uniDevlet') },
                  { value: 'vakif', label: t('studentGuidance.tercih.uniVakif') },
                  { value: 'kktc', label: 'KKTC' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-3">
              <Input
                label={t('studentGuidance.tercih.myRankLabel')}
                type="number"
                min={1}
                placeholder="Örn. 35000"
                value={studentRankInput}
                onChange={(e) => setStudentRankInput(e.target.value)}
              />
            </div>
            <div className="lg:col-span-2">
              <Input
                label={t('studentGuidance.tercih.minRankLabel')}
                type="number"
                min={1}
                value={minRankInput}
                onChange={(e) => setMinRankInput(e.target.value)}
              />
            </div>
            <div className="lg:col-span-2">
              <Input
                label={t('studentGuidance.tercih.maxRankLabel')}
                type="number"
                min={1}
                value={maxRankInput}
                onChange={(e) => setMaxRankInput(e.target.value)}
              />
            </div>
            <div className="lg:col-span-2">
              <Select
                label={t('studentGuidance.tercih.sortLabel')}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'minRank_asc' | 'minScore_desc' | 'university_asc')}
                options={[
                  { value: 'minRank_asc', label: t('studentGuidance.tercih.sortRank') },
                  { value: 'minScore_desc', label: t('studentGuidance.tercih.sortScore') },
                  { value: 'university_asc', label: t('studentGuidance.tercih.sortUni') },
                ]}
              />
            </div>
            <div className="lg:col-span-3 flex flex-wrap gap-2 justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={isLoadingAi}
                leftIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => void handleRequestAiRecommendation()}
              >
                {t('studentGuidance.tercih.aiSuggestBtn')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<BookmarkCheck className="h-4 w-4" />}
                onClick={() => setIsBasketOpen(true)}
              >
                {t('studentGuidance.tercih.basketBtn', { count: basket.length, max: MAX_TERCIH_BASKET_ITEMS })}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<MapPin className="h-3.5 w-3.5" />}
              onClick={() => setIsCityStatsOpen(true)}
            >
              Şehir İstatistikleri
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<BarChart3 className="h-3.5 w-3.5" />}
              onClick={() => setIsDeptStatsOpen(true)}
            >
              Bölüm İstatistikleri
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={basket.length === 0}
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={() => setIsPrintViewOpen(true)}
            >
              Yazdırılabilir Tercih Listesi
            </Button>
          </div>
        </div>
      </Card>

      {/* İstatistik Özet Şeridi */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card variant="glass" padding="sm">
          <p className="text-[11px] text-[var(--text-muted)]">{t('studentGuidance.tercih.statMatched')}</p>
          <p className="text-base font-bold text-[var(--text-primary)] tabular-nums mt-0.5">{formatNumber(totalMatched)}</p>
        </Card>
        <Card variant="glass" padding="sm">
          <p className="text-[11px] text-[var(--text-muted)]">{t('studentGuidance.tercih.statRankBand')}</p>
          <p className="text-base font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
            {stats.minRank !== null && stats.maxRank !== null
              ? `${formatNumber(stats.minRank)} – ${formatNumber(stats.maxRank)}`
              : '—'}
          </p>
        </Card>
        <Card variant="glass" padding="sm">
          <p className="text-[11px] text-[var(--text-muted)]">{t('studentGuidance.tercih.statAvgScore')}</p>
          <p className="text-base font-bold text-[var(--accent-primary)] tabular-nums mt-0.5">
            {stats.avgMinScore !== null ? formatNumber(stats.avgMinScore) : '—'}
          </p>
        </Card>
        <Card variant="glass" padding="sm">
          <p className="text-[11px] text-[var(--text-muted)]">{t('studentGuidance.tercih.statTotalQuota')}</p>
          <p className="text-base font-bold text-[var(--text-primary)] tabular-nums mt-0.5">{formatNumber(stats.totalQuota)}</p>
        </Card>
      </div>

      {/* AI Tercih Stratejisi Sonucu */}
      {aiRecommendation && (
        <Card padding="md" className="border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)]/25 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">{t('studentGuidance.tercih.aiTitle')}</h3>
            </div>
            <button
              type="button"
              onClick={() => setAiRecommendation(null)}
              aria-label={t('common.close')}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-[var(--text-primary)] leading-relaxed">{aiRecommendation.coachSummary}</p>
          {aiRecommendation.strategicTips.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--text-secondary)]">
              {aiRecommendation.strategicTips.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            {(
              [
                { key: 'reach', label: t('studentGuidance.tercih.bandReach'), list: aiRecommendation.reach },
                { key: 'target', label: t('studentGuidance.tercih.bandTarget'), list: aiRecommendation.target },
                { key: 'safe', label: t('studentGuidance.tercih.bandSafe'), list: aiRecommendation.safe },
              ] as const
            ).map((group) => (
              <div key={group.key} className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2">
                <p className="text-xs font-bold text-[var(--text-primary)]">{group.label} ({group.list.length})</p>
                {group.list.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">—</p>
                ) : (
                  group.list.map((d) => {
                    const norm = dtoToNormalized(d);
                    const inBasket = basketIds.has(d.id);
                    return (
                      <div key={d.id} className="flex items-start justify-between gap-2 text-[11px] border-t border-[var(--border-subtle)] pt-1.5">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--text-primary)] truncate">{d.universityName}</p>
                          <p className="text-[var(--text-secondary)] truncate">{d.departmentName}</p>
                          <p className="text-[var(--text-muted)] tabular-nums">{d.city} · #{d.minRank ? formatNumber(d.minRank) : '—'}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleBasket(norm)}
                          className="shrink-0 text-[var(--accent-primary)] hover:underline font-semibold"
                        >
                          {inBasket ? '✓' : '+'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Tercih Sepeti artık modal üzerinden yönetilir */}

      {/* Bölüm Sonuç Listesi */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="ui-skeleton-shimmer h-28 rounded-[var(--radius-lg)]" />
          ))}
        </div>
      ) : loadError ? (
        <Card padding="md" className="text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--status-danger)]">{loadError}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => void runSearch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          title={t('studentGuidance.emptyTercihTitle')}
          description={t('studentGuidance.emptyTercihDesc')}
          actionLabel={t('common.refresh')}
          onAction={() => void runSearch()}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((dept) => {
            const inBasket = basketIds.has(dept.id);
            const band = classifyDepartmentRiskBand(dept.minRank, parsedStudentRank);
            return (
              <Card key={dept.id} padding="md" className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)] truncate">
                        {dept.universityName}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                        {dept.departmentName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {renderRiskBadge(band)}
                      <Badge tone="accent" size="sm">{dept.scoreType}</Badge>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    <span>{dept.city}</span>
                    {dept.scholarshipType && <span>• {dept.scholarshipType}</span>}
                    {dept.minRank !== null && (
                      <span>
                        • {t('studentGuidance.rankLabel')}:{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">{formatNumber(dept.minRank)}</strong>
                      </span>
                    )}
                    {dept.minScore !== null && (
                      <span>
                        • {t('studentGuidance.scoreLabel')}:{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">{formatNumber(dept.minScore)}</strong>
                      </span>
                    )}
                    {dept.quota !== null && (
                      <span>
                        • {t('studentGuidance.tercih.quotaLabel')}:{' '}
                        <strong className="text-[var(--text-primary)] tabular-nums">{formatNumber(dept.quota)}</strong>
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDept(dept)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('studentGuidance.tercih.detailsBtn')}
                  </button>
                  <Button
                    type="button"
                    variant={inBasket ? 'secondary' : 'primary'}
                    size="sm"
                    leftIcon={inBasket ? <BookmarkCheck className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                    onClick={() => handleToggleBasket(dept)}
                  >
                    {inBasket ? t('studentGuidance.tercih.inBasketLabel') : t('studentGuidance.tercih.addToBasketBtn')}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Bölüm İstatistik & Detay Modalı */}
      {selectedDept && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-[2px]">
          <div role="dialog" aria-modal="true" className="w-full max-w-lg rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-md)] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">{selectedDept.universityName}</h3>
                <p className="text-sm text-[var(--text-secondary)]">{selectedDept.departmentName}</p>
                {selectedDept.facultyName && (
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{selectedDept.facultyName}</p>
                )}
              </div>
              <button type="button" onClick={() => setSelectedDept(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-2.5">
                <p className="text-[var(--text-muted)]">{t('studentGuidance.tercih.programCodeLabel')}</p>
                <p className="font-mono font-bold text-[var(--text-primary)] mt-0.5">{selectedDept.programCode ?? '—'}</p>
              </div>
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-2.5">
                <p className="text-[var(--text-muted)]">{t('studentGuidance.rankLabel')}</p>
                <p className="font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {selectedDept.minRank !== null ? formatNumber(selectedDept.minRank) : '—'}
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-2.5">
                <p className="text-[var(--text-muted)]">{t('studentGuidance.scoreLabel')}</p>
                <p className="font-bold text-[var(--accent-primary)] tabular-nums mt-0.5">
                  {selectedDept.minScore !== null ? formatNumber(selectedDept.minScore) : '—'}
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] p-2.5">
                <p className="text-[var(--text-muted)]">{t('studentGuidance.tercih.quotaLabel')}</p>
                <p className="font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                  {selectedDept.quota !== null ? formatNumber(selectedDept.quota) : '—'}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button type="button" variant="secondary" size="sm" onClick={() => setSelectedDept(null)}>
                {t('common.close')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  handleToggleBasket(selectedDept);
                  setSelectedDept(null);
                }}
              >
                {basketIds.has(selectedDept.id) ? t('studentGuidance.tercih.removeFromBasketBtn') : t('studentGuidance.tercih.addToBasketBtn')}
              </Button>
            </div>
          </div>
        </div>
      )}
      <CityStatsModal
        open={isCityStatsOpen}
        onClose={() => setIsCityStatsOpen(false)}
        departments={items}
        onSelectCityFilter={(city) => setCityFilter(city)}
      />

      <DepartmentStatsModal
        open={isDeptStatsOpen}
        onClose={() => setIsDeptStatsOpen(false)}
        departments={items}
        onSelectDepartmentQuery={(deptName) => setQueryText(deptName)}
      />

      <PreferenceBasketModal
        open={isBasketOpen}
        onClose={() => setIsBasketOpen(false)}
        basket={basket}
        studentRank={parsedStudentRank}
        isLoadingAi={isLoadingAi}
        onChangeBasket={setBasket}
        onOpenPrintPreview={() => setIsPrintViewOpen(true)}
        onRequestAiAudit={() => {
          setIsBasketOpen(false);
          void handleRequestAiRecommendation();
        }}
      />

      <PrintablePreferenceView
        open={isPrintViewOpen}
        onClose={() => setIsPrintViewOpen(false)}
        basket={basket}
        studentName={studentDisplayName}
        studentRank={parsedStudentRank}
        scoreType={scoreType === 'ALL' ? 'Tüm Puan Türleri' : scoreType}
        aiSummary={aiRecommendation?.coachSummary ?? null}
      />
    </section>
  );
};

export default TercihRobotTab;
