import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface DialogProps {
  title: string;
  onClose: () => void;
  wide?: boolean;
  /** Pressing Enter, or the button in `actions` with type "submit". Return false to stay open. */
  onSubmit?: () => boolean | void;
  actions?: ReactNode;
  children: ReactNode;
}

export default function Dialog({ title, onClose, wide = false, onSubmit, actions, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const id = useId();

  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`ns-dialog${wide ? ' ns-dialog-wide' : ''}`}
      aria-labelledby={id}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (onSubmit?.() !== false) ref.current?.close();
        }}
      >
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" className="ns-icon" aria-label="Close" onClick={() => ref.current?.close()}>
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className="ns-dialog-body">{children}</div>
        {actions ? <footer>{actions}</footer> : null}
      </form>
    </dialog>
  );
}
