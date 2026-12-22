import { useLayoutEffect, useRef } from 'react';
import { Copy, Pencil, Unlink } from 'lucide-react';
import { copyText } from '../../utils/clipboard';
import { setLink } from '../../lib/sheets/formatting';
import type { Session } from '../../lib/sheets/session';
import type { GridGeometry } from './gridGeometry';

interface LinkCardProps {
  session: Session;
  link: string;
  place: () => GridGeometry;
  onEdit: () => void;
}

/** Under the active cell: where its link goes, and what can be done with it. */
export default function LinkCard({ session, link, place, onEdit }: LinkCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const card = ref.current!;
    const view = place();
    const { zoom } = session.view;
    const rect = view.rangeRect(session.cellRange(session.selection.active));
    const below = (rect.y + rect.height) * zoom + 4;
    card.style.left = `${Math.max(4, Math.min(rect.x * zoom, view.width * zoom - card.offsetWidth - 8))}px`;
    card.style.top = `${below + card.offsetHeight > view.height * zoom ? rect.y * zoom - card.offsetHeight - 4 : below}px`;
  });

  return (
    <div ref={ref} className="ns-link-card" onMouseDown={(event) => event.preventDefault()}>
      <a href={link} target="_blank" rel="noopener noreferrer" title={link}>{link.replace(/^(https?:\/\/|mailto:|tel:)/, '')}</a>
      <button type="button" className="ns-icon" aria-label="Copy the link" title="Copy the link" onClick={() => void copyText(link)}><Copy aria-hidden="true" size={15} /></button>
      <button type="button" className="ns-icon" aria-label="Edit the link" title="Edit the link" onClick={onEdit}><Pencil aria-hidden="true" size={15} /></button>
      <button type="button" className="ns-icon" aria-label="Remove the link" title="Remove the link" onClick={() => setLink(session, null)}><Unlink aria-hidden="true" size={15} /></button>
    </div>
  );
}
