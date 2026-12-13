import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import { useMemo } from 'react';
import type { PartialBlock } from '@blocknote/core';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import { docText } from '../domain/pages/pages';
import { uploadImageBlob } from '../sources/http/db';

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
  const initialContent = useMemo(() => (doc.length ? (doc as PartialBlock[]) : undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  const editor = useCreateBlockNote({
    initialContent,
    placeholders: placeholder ? { default: placeholder } : undefined,
    uploadFile: async (file: File) => {
      const small = file.type.startsWith('image/') && file.type !== 'image/gif' ? await shrink(file) : file;
      if (remote) {
        try {
          return await uploadImageBlob(small);
        } catch {
          /* no image store here: keep it inside the page */
        }
      }
      return dataUrl(small);
    },
  });
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    // A photo pasted here goes into the text; the page around it mustn't also take it as an attachment.
    <div className="page-editor" onPaste={(e) => e.stopPropagation()}>
      <BlockNoteView editor={editor} editable={editable} theme={dark ? 'dark' : 'light'} emojiPicker={false} onChange={() => onChange?.(editor.document, docText(editor.document))} />
    </div>
  );
}
