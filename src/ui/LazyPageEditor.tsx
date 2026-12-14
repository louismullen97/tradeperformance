import { Component, lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { Spinner } from './primitives';

// The editor is large: it loads the first time a page opens, so the rest of the app stays quick.
const Editor = lazy(() => import('./PageEditor'));

/** A tab opened before a deploy asks for an editor file that no longer exists; without this the whole app goes blank. */
class EditorFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="small muted page-editor__loading" role="alert">
        Tradelens has been updated, so the notes editor needs a reload.{' '}
        <button type="button" className="link small" onClick={() => location.reload()}>
          Reload
        </button>
      </p>
    );
  }
}

export function LazyPageEditor(props: ComponentProps<typeof Editor>) {
  return (
    <EditorFailed>
      <Suspense
        fallback={
          <p className="small muted page-editor__loading">
            <Spinner /> Opening the page…
          </p>
        }
      >
        <Editor {...props} />
      </Suspense>
    </EditorFailed>
  );
}
