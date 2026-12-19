// FILE: src/lib/services/taxonomy.service.ts
import {
  ACADEMIC_TAXONOMY_SETTING_ID,
  AUDIT_ACTION_TYPES,
} from '@/lib/types/constants';
import type {
  AcademicCurriculumVersion,
  AcademicGradeLevel,
  AcademicTaskType,
  AcademicTaxonomySettings,
  AcademicTrack,
} from '@/lib/types/domains/academic';
import type { SystemSettingDoc } from '@/lib/types/domains/system';
import {
  DEFAULT_ACADEMIC_TAXONOMY,
  normalizeAcademicTaxonomySettings,
} from '@/lib/utils/taxonomy-resolver';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
} from './firestore.service';
import { assertNoSecretKeysInConfig } from './system-settings.service';

export interface LoadedAcademicTaxonomy {
  settings: AcademicTaxonomySettings;
  isPersisted: boolean;
  updatedBy: string | null;
}

class TaxonomyService {
  async loadAcademicTaxonomy(): Promise<LoadedAcademicTaxonomy> {
    try {
      const docSnap = await firestoreService.getById(
        'system_settings',
        ACADEMIC_TAXONOMY_SETTING_ID
      );
      if (!docSnap || !docSnap.config) {
        return {
          settings: normalizeAcademicTaxonomySettings(DEFAULT_ACADEMIC_TAXONOMY),
          isPersisted: false,
          updatedBy: null,
        };
      }
      return {
        settings: normalizeAcademicTaxonomySettings({
          ...docSnap.config,
          updatedAt: docSnap.updatedAt ?? docSnap.config.updatedAt ?? null,
        }),
        isPersisted: true,
        updatedBy: docSnap.updatedBy ?? null,
      };
    } catch {
      return {
        settings: normalizeAcademicTaxonomySettings(DEFAULT_ACADEMIC_TAXONOMY),
        isPersisted: false,
        updatedBy: null,
      };
    }
  }

  async saveAcademicTaxonomy(
    nextSettings: AcademicTaxonomySettings,
    summaryNote?: string
  ): Promise<AcademicTaxonomySettings> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Taksonomi ayarlarını kaydetmek için oturum açmalısınız.',
        'warning'
      );
    }

    const sanitizedPayload: AcademicTaxonomySettings = {
      schemaVersion: Math.max(1, Math.round(nextSettings.schemaVersion || 1)),
      curriculumVersions: this.sanitizeVersions(nextSettings.curriculumVersions),
      gradeLevels: this.sanitizeGradeLevels(nextSettings.gradeLevels),
      tracks: this.sanitizeTracks(nextSettings.tracks),
      taskTypes: this.sanitizeTaskTypes(nextSettings.taskTypes),
      updatedAt: new Date().toISOString(),
    };

    assertNoSecretKeysInConfig(
      sanitizedPayload,
      'system_settings.academic_taxonomy'
    );

    const existing = await firestoreService
      .getById('system_settings', ACADEMIC_TAXONOMY_SETTING_ID)
      .catch(() => null);

    await firestoreService.setWithId(
      'system_settings',
      ACADEMIC_TAXONOMY_SETTING_ID,
      {
        id: ACADEMIC_TAXONOMY_SETTING_ID,
        config: sanitizedPayload as unknown as Record<string, unknown>,
        updatedBy: actor.uid,
      } as unknown as Omit<SystemSettingDoc, 'updatedAt'>,
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor.uid,
      actionType: AUDIT_ACTION_TYPES.SETTINGS_UPDATE,
      targetCollection: 'system_settings',
      targetDocId: ACADEMIC_TAXONOMY_SETTING_ID,
      changesDiff: {
        summary: {
          from: existing ? 'existing_taxonomy' : 'default_taxonomy',
          to: summaryNote ?? 'academic_taxonomy_updated',
        },
        counts: {
          from: existing?.config
            ? {
                grades: Array.isArray(existing.config.gradeLevels)
                  ? existing.config.gradeLevels.length
                  : 0,
                tracks: Array.isArray(existing.config.tracks)
                  ? existing.config.tracks.length
                  : 0,
                taskTypes: Array.isArray(existing.config.taskTypes)
                  ? existing.config.taskTypes.length
                  : 0,
              }
            : null,
          to: {
            grades: sanitizedPayload.gradeLevels.length,
            tracks: sanitizedPayload.tracks.length,
            taskTypes: sanitizedPayload.taskTypes.length,
            versions: sanitizedPayload.curriculumVersions.length,
          },
        },
      },
    });

    return sanitizedPayload;
  }

  private sanitizeVersions(
    items: readonly AcademicCurriculumVersion[]
  ): AcademicCurriculumVersion[] {
    const seen = new Set<string>();
    const result: AcademicCurriculumVersion[] = [];
    for (const item of items) {
      const code = (item.code ?? '').trim();
      const label = (item.label ?? '').trim();
      if (!code || !label || seen.has(code)) continue;
      seen.add(code);
      result.push({
        code,
        label,
        isDefault: Boolean(item.isDefault),
        isActive: item.isActive !== false,
      });
    }
    return result.length > 0
      ? result
      : [...DEFAULT_ACADEMIC_TAXONOMY.curriculumVersions];
  }

  private sanitizeGradeLevels(
    items: readonly AcademicGradeLevel[]
  ): AcademicGradeLevel[] {
    const seen = new Set<string>();
    const result: AcademicGradeLevel[] = [];
    for (const item of items) {
      const id = (item.id ?? '').trim();
      const code = (item.code ?? '').trim();
      const label = (item.label ?? '').trim();
      if (!id || !code || !label || seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        code,
        label,
        category: item.category ?? 'custom',
        orderIndex: Number.isFinite(item.orderIndex) ? Math.round(item.orderIndex) : 0,
        allowedTrackIds: Array.from(
          new Set((item.allowedTrackIds ?? []).map((v) => v.trim()).filter(Boolean))
        ),
        requiresTrackSelection: Boolean(item.requiresTrackSelection),
        defaultExamLevelIds: Array.from(
          new Set((item.defaultExamLevelIds ?? []).map((v) => v.trim()).filter(Boolean))
        ),
        activeCurriculumVersion:
          (item.activeCurriculumVersion ?? '').trim() || 'mevcut_mufredat',
        isActive: item.isActive !== false,
      });
    }
    return result.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  private sanitizeTracks(items: readonly AcademicTrack[]): AcademicTrack[] {
    const seen = new Set<string>();
    const result: AcademicTrack[] = [];
    for (const item of items) {
      const id = (item.id ?? '').trim();
      const code = (item.code ?? '').trim().toUpperCase();
      const label = (item.label ?? '').trim();
      if (!id || !code || !label || seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        code,
        label,
        shortLabel: (item.shortLabel ?? '').trim() || code,
        description: (item.description ?? '').trim(),
        orderIndex: Number.isFinite(item.orderIndex) ? Math.round(item.orderIndex) : 0,
        isActive: item.isActive !== false,
      });
    }
    return result.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  private sanitizeTaskTypes(
    items: readonly AcademicTaskType[]
  ): AcademicTaskType[] {
    const seen = new Set<string>();
    const result: AcademicTaskType[] = [];
    for (const item of items) {
      const id = (item.id ?? '').trim();
      const code = (item.code ?? '').trim();
      const label = (item.label ?? '').trim();
      if (!id || !code || !label || seen.has(id)) continue;
      seen.add(id);
      const inputMode = item.inputMode === 'boolean' ? 'boolean' : 'numeric';
      const minTarget =
        inputMode === 'boolean'
          ? 1
          : Math.max(1, Math.round(Number(item.minTarget) || 1));
      const maxTarget =
        inputMode === 'boolean'
          ? 1
          : Math.max(minTarget, Math.round(Number(item.maxTarget) || 500));
      const defaultTarget =
        inputMode === 'boolean'
          ? 1
          : Math.max(
              minTarget,
              Math.min(maxTarget, Math.round(Number(item.defaultTarget) || minTarget))
            );
      result.push({
        id,
        code,
        label,
        unitLabel: (item.unitLabel ?? '').trim() || (inputMode === 'boolean' ? 'onay' : 'birim'),
        inputMode,
        supportsFocusTimer: Boolean(item.supportsFocusTimer),
        minTarget,
        maxTarget,
        defaultTarget,
        iconKey: (item.iconKey ?? '').trim() || 'CheckSquare',
        orderIndex: Number.isFinite(item.orderIndex) ? Math.round(item.orderIndex) : 0,
        isActive: item.isActive !== false,
      });
    }
    return result.sort((a, b) => a.orderIndex - b.orderIndex);
  }
}

export const taxonomyService = new TaxonomyService();
