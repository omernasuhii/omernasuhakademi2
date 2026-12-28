// FILE: src/lib/stores/parentContextStore.ts
import { useSyncExternalStore } from 'react';
import {
  canParentViewPermission,
  isFamilyLinkKvkkApproved,
  parentFamilyService,
  type FamilyPermissionKey,
} from '@/lib/services/parent-family.service';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { createSuperAdminPreviewFamilyLink } from '@/lib/utils/super-admin-preview';
import { authStore } from './auth.store';

const STORAGE_KEY = 'focuson_parent_selected_student_id';

export interface ParentContextStoreState {
  parentUid: string | null;
  familyLinks: FamilyLinkDoc[];
  selectedStudentId: string | null;
  selectedFamilyLink: FamilyLinkDoc | null;
  isSelectedChildKvkkApproved: boolean;
  loading: boolean;
  initialized: boolean;
  error: unknown;
}

type Listener = () => void;

function readPersistedStudentId(): string | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function persistStudentId(studentId: string | null): void {
  try {
    if (studentId) {
      window.localStorage.setItem(STORAGE_KEY, studentId);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // localStorage kısıtlı ortamlarda sessiz geçilir
  }
}

function resolveSelectedLink(
  links: FamilyLinkDoc[],
  preferredStudentId: string | null
): FamilyLinkDoc | null {
  if (links.length === 0) return null;
  if (preferredStudentId) {
    const matched = links.find((l) => l.studentUserId === preferredStudentId);
    if (matched) return matched;
  }
  const activeApproved = links.find((l) => isFamilyLinkKvkkApproved(l));
  if (activeApproved) return activeApproved;
  const activeAny = links.find((l) => l.status === FAMILY_LINK_STATUSES.ACTIVE);
  if (activeAny) return activeAny;
  return links[0] ?? null;
}

class ParentContextStore {
  private state: ParentContextStoreState = {
    parentUid: null,
    familyLinks: [],
    selectedStudentId: readPersistedStudentId(),
    selectedFamilyLink: null,
    isSelectedChildKvkkApproved: false,
    loading: false,
    initialized: false,
    error: null,
  };

  private listeners = new Set<Listener>();
  private inFlightPromise: Promise<void> | null = null;
  private authSubscribed = false;

  constructor() {
    this.ensureAuthSubscription();
  }

  private ensureAuthSubscription(): void {
    if (this.authSubscribed) return;
    this.authSubscribed = true;
    authStore.subscribe(() => {
      const uid = authStore.getState().firebaseUser?.uid ?? null;
      if (!uid && this.state.parentUid !== null) {
        this.reset();
      } else if (uid && this.state.parentUid && this.state.parentUid !== uid) {
        this.reset();
        void this.loadForParent(uid);
      }
    });
  }

  getState = (): ParentContextStoreState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(partial: Partial<ParentContextStoreState>): void {
    const next = { ...this.state, ...partial };
    const selectedLink = resolveSelectedLink(
      next.familyLinks,
      next.selectedStudentId
    );
    const nextSelectedId = selectedLink?.studentUserId ?? null;
    const isSuperAdmin = Boolean(authStore.getState().claims.isSuperAdmin);
    this.state = {
      ...next,
      selectedStudentId: nextSelectedId,
      selectedFamilyLink: selectedLink,
      isSelectedChildKvkkApproved:
        isSuperAdmin || isFamilyLinkKvkkApproved(selectedLink),
    };
    this.listeners.forEach((listener) => listener());
  }

  async loadForParent(parentUid: string, force = false): Promise<void> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) {
      this.reset();
      return;
    }
    if (
      !force &&
      this.state.initialized &&
      this.state.parentUid === cleanUid &&
      !this.state.error
    ) {
      return;
    }
    if (this.inFlightPromise && !force) {
      return this.inFlightPromise;
    }

    this.setState({ parentUid: cleanUid, loading: true, error: null });

    const run = async (): Promise<void> => {
      const isSuperAdmin = Boolean(authStore.getState().claims.isSuperAdmin);
      try {
        let links = await parentFamilyService.listParentFamilyLinks(cleanUid);
        if (links.length === 0 && isSuperAdmin) {
          const allLinks =
            await parentFamilyService.listFamilyLinksForSuperAdminPreview();
          links =
            allLinks.length > 0
              ? allLinks
              : [createSuperAdminPreviewFamilyLink(cleanUid)];
        }
        const preferred =
          this.state.selectedStudentId ?? readPersistedStudentId();
        const chosen = resolveSelectedLink(links, preferred);
        persistStudentId(chosen?.studentUserId ?? null);
        this.setState({
          parentUid: cleanUid,
          familyLinks: links,
          selectedStudentId: chosen?.studentUserId ?? null,
          loading: false,
          initialized: true,
          error: null,
        });
      } catch (err) {
        if (isSuperAdmin) {
          const fallbackLink = createSuperAdminPreviewFamilyLink(cleanUid);
          this.setState({
            parentUid: cleanUid,
            familyLinks: [fallbackLink],
            selectedStudentId: fallbackLink.studentUserId,
            loading: false,
            initialized: true,
            error: null,
          });
        } else {
          this.setState({
            parentUid: cleanUid,
            loading: false,
            initialized: true,
            error: err,
          });
        }
      } finally {
        this.inFlightPromise = null;
      }
    };

    this.inFlightPromise = run();
    return this.inFlightPromise;
  }

  async refresh(): Promise<void> {
    const uid =
      this.state.parentUid ?? authStore.getState().firebaseUser?.uid ?? null;
    if (!uid) return;
    await this.loadForParent(uid, true);
  }

  selectChild(studentId: string): void {
    const exists = this.state.familyLinks.some(
      (l) => l.studentUserId === studentId
    );
    if (!exists) return;
    persistStudentId(studentId);
    this.setState({ selectedStudentId: studentId });
  }

  canParentView = (permissionKey: FamilyPermissionKey): boolean => {
    if (authStore.getState().claims.isSuperAdmin) {
      return true;
    }
    return canParentViewPermission(this.state.selectedFamilyLink, permissionKey);
  };

  reset(): void {
    persistStudentId(null);
    this.inFlightPromise = null;
    this.state = {
      parentUid: null,
      familyLinks: [],
      selectedStudentId: null,
      selectedFamilyLink: null,
      isSelectedChildKvkkApproved: false,
      loading: false,
      initialized: false,
      error: null,
    };
    this.listeners.forEach((listener) => listener());
  }
}

export const parentContextStore = new ParentContextStore();

export function useParentContextStore() {
  const snapshot = useSyncExternalStore(
    parentContextStore.subscribe,
    parentContextStore.getState,
    parentContextStore.getState
  );

  return {
    ...snapshot,
    loadForParent: (uid: string, force?: boolean) =>
      parentContextStore.loadForParent(uid, force),
    refresh: () => parentContextStore.refresh(),
    selectChild: (studentId: string) =>
      parentContextStore.selectChild(studentId),
    canParentView: parentContextStore.canParentView,
  };
}
