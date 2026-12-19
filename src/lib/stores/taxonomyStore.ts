// FILE: src/lib/stores/taxonomyStore.ts
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { taxonomyService } from '@/lib/services/taxonomy.service';
import type {
  AcademicCurriculumVersion,
  AcademicGradeLevel,
  AcademicTaskType,
  AcademicTaxonomySettings,
  AcademicTrack,
} from '@/lib/types/domains/academic';
import { DEFAULT_ACADEMIC_TAXONOMY } from '@/lib/utils/taxonomy-resolver';

export interface TaxonomyStoreState {
  taxonomy: AcademicTaxonomySettings;
  isPersisted: boolean;
  loaded: boolean;
  loading: boolean;
  error: unknown | null;
}

type TaxonomyListener = () => void;

let currentState: TaxonomyStoreState = {
  taxonomy: DEFAULT_ACADEMIC_TAXONOMY,
  isPersisted: false,
  loaded: false,
  loading: false,
  error: null,
};

let inflightPromise: Promise<AcademicTaxonomySettings> | null = null;
const listeners = new Set<TaxonomyListener>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<TaxonomyStoreState>): void {
  currentState = { ...currentState, ...patch };
  emit();
}

export function getTaxonomyStoreSnapshot(): TaxonomyStoreState {
  return currentState;
}

export function subscribeTaxonomyStore(listener: TaxonomyListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadTaxonomyOnce(): Promise<AcademicTaxonomySettings> {
  if (currentState.loaded) {
    return currentState.taxonomy;
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  setState({ loading: true, error: null });
  inflightPromise = taxonomyService
    .loadAcademicTaxonomy()
    .then((res) => {
      setState({
        taxonomy: res.settings,
        isPersisted: res.isPersisted,
        loaded: true,
        loading: false,
        error: null,
      });
      return res.settings;
    })
    .catch((err) => {
      setState({
        loaded: true,
        loading: false,
        error: err,
      });
      return currentState.taxonomy;
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export async function refreshTaxonomy(): Promise<AcademicTaxonomySettings> {
  inflightPromise = null;
  setState({ loading: true, error: null });
  try {
    const res = await taxonomyService.loadAcademicTaxonomy();
    setState({
      taxonomy: res.settings,
      isPersisted: res.isPersisted,
      loaded: true,
      loading: false,
      error: null,
    });
    return res.settings;
  } catch (err) {
    setState({ loading: false, error: err });
    return currentState.taxonomy;
  }
}

export function setTaxonomySnapshot(
  settings: AcademicTaxonomySettings,
  isPersisted = true
): void {
  setState({
    taxonomy: settings,
    isPersisted,
    loaded: true,
    loading: false,
    error: null,
  });
}

export const taxonomyStore = {
  getState: getTaxonomyStoreSnapshot,
  loadTaxonomyOnce,
  refreshTaxonomy,
  setTaxonomySnapshot,
};

export interface UseTaxonomyStoreReturn extends TaxonomyStoreState {
  activeGradeLevels: AcademicGradeLevel[];
  activeTracks: AcademicTrack[];
  activeTaskTypes: AcademicTaskType[];
  activeCurriculumVersions: AcademicCurriculumVersion[];
  loadTaxonomyOnce: typeof loadTaxonomyOnce;
  refreshTaxonomy: typeof refreshTaxonomy;
}

export function useTaxonomyStore(autoLoad = true): UseTaxonomyStoreReturn {
  const snapshot = useSyncExternalStore(
    subscribeTaxonomyStore,
    getTaxonomyStoreSnapshot,
    getTaxonomyStoreSnapshot
  );

  useEffect(() => {
    if (autoLoad && !snapshot.loaded && !snapshot.loading) {
      void loadTaxonomyOnce();
    }
  }, [autoLoad, snapshot.loaded, snapshot.loading]);

  const activeGradeLevels = useMemo(
    () =>
      snapshot.taxonomy.gradeLevels
        .filter((g) => g.isActive)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [snapshot.taxonomy.gradeLevels]
  );

  const activeTracks = useMemo(
    () =>
      snapshot.taxonomy.tracks
        .filter((t) => t.isActive)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [snapshot.taxonomy.tracks]
  );

  const activeTaskTypes = useMemo(
    () =>
      snapshot.taxonomy.taskTypes
        .filter((tt) => tt.isActive)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [snapshot.taxonomy.taskTypes]
  );

  const activeCurriculumVersions = useMemo(
    () => snapshot.taxonomy.curriculumVersions.filter((v) => v.isActive),
    [snapshot.taxonomy.curriculumVersions]
  );

  return {
    ...snapshot,
    activeGradeLevels,
    activeTracks,
    activeTaskTypes,
    activeCurriculumVersions,
    loadTaxonomyOnce,
    refreshTaxonomy,
  };
}
