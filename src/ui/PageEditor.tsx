import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import { useMemo, useRef, useState } from 'react';
import { filterSuggestionItems, type PartialBlock } from '@blocknote/core';
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote, type DefaultReactSuggestionItem } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import { docText } from '../domain/pages/pages';
import { uploadImageBlob } from '../sources/http/db';
import { mediaUrl } from '../sources/http/clips';
import { useClips } from '../features/clips/ClipsProvider';

/** Photos are shrunk to 1600px JPEG first, so phone photos upload quickly. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't read that photo."))), 'image/jpeg', 0.82));
}

const dataUrl = (b: Blob) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });

/**
 * A page body you write like a Notion page: type, paste or drop photos anywhere (drag a corner to resize),
 * select text for bold, italic and links, "/" for headings, lists and checklists.
 * Photos go to the account's image store; where the site has none, they're kept inside the page.
 * shortcut: a page full of kept-inside photos can outgrow browser storage; fine until the test site has R2.
 */
export default function PageEditor({ doc, remote, editable = true, onChange, placeholder }: { doc: unknown[]; remote: boolean; editable?: boolean; onChange?: (doc: unknown[], text: string) => void; placeholder?: string }) {
  // Photos on their way to the image store: a ring per photo that fills, then a tick.
  const [uploads, setUploads] = useState<{ id: number; share: number; done: boolean }[]>([]);
  const track = (id: number, patch: Partial<{ share: number; done: boolean }>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const initialContent = useMemo(() => (doc.length ? (doc as PartialBlock[]) : undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  const editor = useCreateBlockNote({
    initialContent,
    placeholders: placeholder ? { default: placeholder } : undefined,
    uploadFile: async (file: File) => {
      const small = file.type.startsWith('image/') && file.type !== 'image/gif' ? await shrink(file) : file;
      if (remote) {
        const id = Date.now() + Math.random();
        setUploads((u) => [...u, { id, share: 0, done: false }]);
        const drop = (ms: number) => setTimeout(() => setUploads((u) => u.filter((x) => x.id !== id)), ms);
        try {
          const url = await uploadImageBlob(small, (share) => track(id, { share }));
          track(id, { share: 1, done: true });
          drop(1200);
          return url;
        } catch {
          drop(0); /* no image store here: keep it inside the page */
        }
      }
      return dataUrl(small);
    },
  });
  // Resizing a photo: a thin line at each other photo's width on the sheet (every pair), so they can be made the same size by eye.
  const box = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<{ xs: number[]; hit: number } | null>(null);
  const resizeStart = (e: { target: EventTarget }) => {
    const wrap = (e.target as HTMLElement).closest?.('.bn-resize-handle')?.closest<HTMLElement>('.bn-visual-media-wrapper');
    const el = box.current;
    if (!wrap || !el) return;
    const widths = [...new Set([...(el.closest('.weekend-sheet, dialog') ?? el).querySelectorAll<HTMLElement>('.bn-visual-media-wrapper')].filter((w) => w !== wrap).map((w) => Math.round(w.getBoundingClientRect().width)))];
    if (!widths.length) return;
    const draw = () => {
      const r = wrap.getBoundingClientRect();
      setGuides({ xs: widths.map((w) => r.left - el.getBoundingClientRect().left + w), hit: widths.findIndex((w) => Math.abs(r.width - w) <= 2) });
    };
    const move = () => requestAnimationFrame(draw);
    // Pointer events: the resize handle can swallow mouseup, which left the line stuck on the photo.
    const events = [['pointermove', move], ['pointerup', () => up()], ['pointercancel', () => up()], ['blur', () => up()]] as const;
    const up = () => {
      for (const [t, f] of events) removeEventListener(t, f);
      setGuides(null);
    };
    for (const [t, f] of events) addEventListener(t, f);
    draw();
  };
  const clips = useClips()?.clips ?? [];
  // "/" also offers Lesson (a "Lesson:" line with its contents nested under it, listed in Knowledge) and your clips.
  const slashItems = (query: string): DefaultReactSuggestionItem[] => {
    const lesson: DefaultReactSuggestionItem = {
      title: 'Lesson',
      subtext: 'A lesson box: its title, then text, photos or clips nested under it. Shows in Knowledge.',
      aliases: ['lesson', 'learn', 'takeaway'],
      group: 'Taurus',
      onItemClick: () => {
        const at = editor.getTextCursorPosition().block;
        const empty = !docText([at]).trim();
        const block = { type: 'paragraph', content: [{ type: 'text', text: 'Lesson: ', styles: { bold: true } }], children: [{ type: 'paragraph', content: '' }] } as PartialBlock;
        const [made] = empty ? [editor.updateBlock(at, block)] : editor.insertBlocks([block], at, 'after');
        editor.setTextCursorPosition(made, 'end');
      },
    };
    const clipItems = clips
      .filter((c) => c.media_id)
      .slice(0, query.trim() ? 200 : 8)
      .map<DefaultReactSuggestionItem>((c) => ({
        title: `Clip: ${c.title || 'Clip'}`,
        subtext: [c.source.label, c.day].filter(Boolean).join(' · '),
        aliases: ['clip', 'video', ...c.tags],
        group: 'Clips',
        onItemClick: () => {
          const at = editor.getTextCursorPosition().block;
          editor.insertBlocks([{ type: 'video', props: { url: mediaUrl(c.media_id!), name: c.title, caption: c.title } } as PartialBlock], at, 'after');
        },
      }));
    return filterSuggestionItems([...getDefaultReactSlashMenuItems(editor), lesson, ...clipItems], query);
  };
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    // A photo pasted here goes into the text; the page around it mustn't also take it as an attachment.
    <div className="page-editor" ref={box} onPaste={(e) => e.stopPropagation()} onPointerDownCapture={resizeStart}>
      {guides?.xs.map((x, i) => <span key={i} className={`page-editor__guide ${i === guides.hit ? 'is-hit' : ''}`} style={{ left: x }} aria-hidden="true" />)}
      {uploads.length > 0 && (
        <div className="upload-rings" role="status" aria-label={uploads.every((u) => u.done) ? 'Photos saved' : 'Saving photos'}>
          {uploads.map((u) => (
            <svg key={u.id} className={`upload-ring ${u.done ? 'is-done' : ''}`} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" className="upload-ring__track" />
              <circle cx="12" cy="12" r="9" className="upload-ring__fill" pathLength="100" strokeDasharray={`${Math.round(u.share * 100)} 100`} />
              {u.done && <path d="M8 12.5l2.6 2.6L16 9.6" className="upload-ring__tick" />}
            </svg>
          ))}
        </div>
      )}
      <BlockNoteView editor={editor} editable={editable} theme={dark ? 'dark' : 'light'} emojiPicker={false} slashMenu={false} onChange={() => onChange?.(editor.document, docText(editor.document))}>
        <SuggestionMenuController triggerCharacter="/" getItems={async (q) => slashItems(q)} />
      </BlockNoteView>
    </div>
  );
}
