import { useEffect, useState } from 'react';

type Offer = { label: string; undo: () => void; id: number };
let current: Offer | null = null;
const listeners = new Set<(o: Offer | null) => void>();
const show = (o: Offer | null) => ((current = o), listeners.forEach((l) => l(o)));

/** Shows "<label> · Undo" for a few seconds; the latest change replaces the one before. */
export function offerUndo(label: string, undo: () => void) {
  show({ label, undo, id: Date.now() });
}

export function UndoToast() {
  const [offer, setOffer] = useState(current);
  useEffect(() => (listeners.add(setOffer), () => void listeners.delete(setOffer)), []);
  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(() => current?.id === offer.id && show(null), 6000);
    return () => clearTimeout(timer);
  }, [offer]);
  if (!offer) return null;
  return (
    <div className="undo-toast" role="status">
      <span>{offer.label}</span>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => (offer.undo(), show(null))}>
        Undo
      </button>
    </div>
  );
}
