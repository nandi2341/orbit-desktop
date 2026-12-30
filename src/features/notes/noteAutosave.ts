import type { EntityId, Note, UpdateNoteInput } from '../../types/index.ts';

export interface NoteDraftPayload {
  title: string;
  content: string;
}

interface PendingNoteDraft extends NoteDraftPayload {
  noteId: EntityId;
}

export interface NoteAutosaveControllerOptions {
  delayMs?: number;
  onSave: (id: EntityId, input: UpdateNoteInput) => Promise<Note | null> | void;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

export interface NoteAutosaveController {
  schedule: (noteId: EntityId, title: string, content: string) => void;
  flush: () => void;
  flushDraft: (
    noteId: EntityId,
    title: string,
    content: string,
    savedTitle: string,
    savedContent: string,
  ) => void;
  cancel: (noteId?: EntityId) => void;
  hasPending: (noteId?: EntityId) => boolean;
}

function normalizeNoteTitle(title: string): string {
  return title.trim() || 'Untitled note';
}

/**
 * Coordinates debounced note autosave with per-note serialization so:
 * - switching notes or unmounting always flushes the pending draft to its own noteId
 * - metadata updates on the same note never cancel pending text edits
 * - an older in-flight save cannot overtake and overwrite a newer revision
 */
export function createNoteAutosaveController(
  options: NoteAutosaveControllerOptions,
): NoteAutosaveController {
  const delayMs = options.delayMs ?? 260;
  const setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

  let timerHandle: ReturnType<typeof setTimeout> | null = null;
  let pending: PendingNoteDraft | null = null;
  const inFlightNotes = new Set<EntityId>();
  const queuedByNote = new Map<EntityId, NoteDraftPayload>();

  function stopTimer() {
    if (timerHandle !== null) {
      clearTimer(timerHandle);
      timerHandle = null;
    }
  }

  function dispatch(noteId: EntityId, payload: NoteDraftPayload) {
    if (inFlightNotes.has(noteId)) {
      queuedByNote.set(noteId, payload);
      return;
    }

    inFlightNotes.add(noteId);
    let saveResult: Promise<Note | null> | void;
    try {
      saveResult = options.onSave(noteId, payload);
    } catch {
      saveResult = undefined;
    }

    Promise.resolve(saveResult)
      .catch(() => {
        // Store adapters handle and report persistence errors; swallow here so the queue never stalls.
      })
      .finally(() => {
        inFlightNotes.delete(noteId);
        const queued = queuedByNote.get(noteId);
        if (queued) {
          queuedByNote.delete(noteId);
          dispatch(noteId, queued);
        }
      });
  }

  function flushPending() {
    stopTimer();
    if (!pending) return;
    const draft = pending;
    pending = null;
    dispatch(draft.noteId, {
      title: normalizeNoteTitle(draft.title),
      content: draft.content,
    });
  }

  return {
    schedule(noteId, title, content) {
      // If a different note still has an unsaved draft queued, flush it before overwriting pending.
      if (pending && pending.noteId !== noteId) {
        flushPending();
      }
      pending = { noteId, title, content };
      stopTimer();
      timerHandle = setTimer(() => {
        timerHandle = null;
        flushPending();
      }, delayMs);
    },

    flush() {
      flushPending();
    },

    flushDraft(noteId, title, content, savedTitle, savedContent) {
      stopTimer();
      const hadPendingForSameNote = pending?.noteId === noteId;
      if (pending && pending.noteId !== noteId) {
        flushPending();
      }
      if (hadPendingForSameNote) {
        pending = null;
      }

      const safeTitle = normalizeNoteTitle(title);
      if (hadPendingForSameNote || safeTitle !== savedTitle || content !== savedContent) {
        dispatch(noteId, { title: safeTitle, content });
      }
    },

    cancel(noteId) {
      if (noteId === undefined || pending?.noteId === noteId) {
        stopTimer();
        pending = null;
      }
      if (noteId === undefined) {
        queuedByNote.clear();
      } else {
        queuedByNote.delete(noteId);
      }
    },

    hasPending(noteId) {
      if (!pending) return false;
      return noteId === undefined ? true : pending.noteId === noteId;
    },
  };
}
