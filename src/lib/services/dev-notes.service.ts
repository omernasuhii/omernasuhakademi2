// FILE: src/lib/services/dev-notes.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { AdminDevNoteDoc } from '@/lib/types/domains/system';
import type {
  PaginatedResult,
  UpdateDocInput,
} from '@/lib/types/primitives';
import { firestoreService } from './firestore.service';

export const DEV_NOTE_PRIORITIES = ['low', 'normal', 'high'] as const;
export type DevNotePriority = (typeof DEV_NOTE_PRIORITIES)[number];

export const DEV_NOTE_STATUSES = ['open', 'in_progress', 'done'] as const;
export type DevNoteStatus = (typeof DEV_NOTE_STATUSES)[number];

export interface CreateDevNoteInput {
  authorId: string;
  routePath: string;
  title: string;
  noteBody: string;
  priority?: DevNotePriority;
  status?: DevNoteStatus;
}

export interface UpdateDevNoteInput {
  title?: string;
  noteBody?: string;
  priority?: DevNotePriority;
  status?: DevNoteStatus;
}

class DevNotesService {
  async listByRoute(
    routePath: string,
    options: {
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      pageSize?: number;
    } = {}
  ): Promise<
    PaginatedResult<AdminDevNoteDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    return firestoreService.getPaginated('admin_dev_notes', {
      where: [{ field: 'routePath', op: '==', value: routePath }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.pageSize ?? 25,
      cursor: options.cursor ?? null,
    });
  }

  async createNote(input: CreateDevNoteInput): Promise<AdminDevNoteDoc> {
    const cleanTitle = input.title.trim();
    const cleanBody = input.noteBody.trim();
    const priority: DevNotePriority = input.priority ?? 'normal';
    const status: DevNoteStatus = input.status ?? 'open';

    const createdId = await firestoreService.create('admin_dev_notes', {
      authorId: input.authorId,
      routePath: input.routePath,
      title: cleanTitle,
      noteBody: cleanBody,
      priority,
      status,
    });

    const fetched = await firestoreService.getById(
      'admin_dev_notes',
      createdId
    );
    if (fetched) {
      return fetched;
    }

    const now = Timestamp.now();
    return {
      id: createdId,
      authorId: input.authorId,
      routePath: input.routePath,
      title: cleanTitle,
      noteBody: cleanBody,
      priority,
      status,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateNoteStatus(
    id: string,
    status: DevNoteStatus
  ): Promise<AdminDevNoteDoc | null> {
    await firestoreService.update('admin_dev_notes', id, { status });
    return firestoreService.getById('admin_dev_notes', id);
  }

  async updateNote(
    id: string,
    patch: UpdateDevNoteInput
  ): Promise<AdminDevNoteDoc | null> {
    const cleanPatch: UpdateDocInput<AdminDevNoteDoc> = {};
    if (patch.title !== undefined) {
      cleanPatch.title = patch.title.trim();
    }
    if (patch.noteBody !== undefined) {
      cleanPatch.noteBody = patch.noteBody.trim();
    }
    if (patch.priority !== undefined) {
      cleanPatch.priority = patch.priority;
    }
    if (patch.status !== undefined) {
      cleanPatch.status = patch.status;
    }
    await firestoreService.update('admin_dev_notes', id, cleanPatch);
    return firestoreService.getById('admin_dev_notes', id);
  }
}

export const devNotesService = new DevNotesService();
