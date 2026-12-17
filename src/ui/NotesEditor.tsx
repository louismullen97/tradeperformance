import { useContext, useMemo } from 'react';
import { bodyFor } from '../domain/pages/pages';
import { LessonsContext } from '../features/lab/saveLesson';
import type { PageStore } from '../sources/http/pages';
import { LazyPageEditor } from './LazyPageEditor';

const today = () => new Date().toLocaleDateString('en-CA');

/** Keeps a record's formatted notes in Tradelens; its plain text is saved on the record as before. */
export function saveBody(store: PageStore | undefined, id: string, doc: unknown[], text: string) {
  store?.save({ id, kind: 'body', title: '', type: id.split(':')[0], day: store.get(id)?.day ?? today(), doc, text, props: {} });
}

/**
 * Notes you write like a page (photos inline, bold, italic, lists) in place of a plain box. `onChange` gets the
 * plain text for the record's own notes field. With `bodyId` the formatted version is kept as you type; for a
 * record that doesn't exist yet, save it with saveBody once the record is saved.
 */
export function NotesEditor({ bodyId, initial, text, onChange, placeholder, editable = true, autosave = true }: {
  bodyId?: string;
  /** The formatted notes so far, for an editor that comes back (e.g. returning to a step): photos stay in. */
  initial?: unknown[];
  text: string | null;
  onChange?: (text: string, doc: unknown[]) => void;
  placeholder?: string;
  editable?: boolean;
  /** False where the record itself only saves on a button: save the body with saveBody then, so the two match. */
  autosave?: boolean;
}) {
  const lab = useContext(LessonsContext);
  const store = lab?.pages;
  // Read once: the editor owns the text from here on.
  const doc = useMemo(() => (initial?.length ? initial : bodyFor(bodyId ? store?.get(bodyId) : undefined, text)), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <LazyPageEditor
      doc={doc}
      remote={lab?.live ?? false}
      editable={editable}
      placeholder={placeholder}
      onChange={(next, plain) => {
        if (bodyId && autosave) saveBody(store, bodyId, next, plain);
        onChange?.(plain, next);
      }}
    />
  );
}
