import { lazy, Suspense, type ComponentProps } from 'react';
import { Spinner } from './primitives';

// The editor is large: it loads the first time a page opens, so the rest of the app stays quick.
const Editor = lazy(() => import('./PageEditor'));

export function LazyPageEditor(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense
      fallback={
        <p className="small muted page-editor__loading">
          <Spinner /> Opening the page…
        </p>
      }
    >
      <Editor {...props} />
    </Suspense>
  );
}
