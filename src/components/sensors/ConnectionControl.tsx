import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '../shared/InlineControls';
import Popover from './Popover';
import { ToolButton, inputClass } from './toolbar';

interface ConnectionControlProps {
  /** Short name of what is connected, or null. */
  source: string | null;
  linking: boolean;
  message: string;
  onDisconnect: () => void;
  onCopyLog?: () => void;
  /** The hardware probe; absent where the browser has no USB. */
  probe?: {
    running: boolean;
    progress: string;
    text: string | null;
    onRun: () => void;
    onCopy: () => void;
  };
}

/** The state of the connection, opening its details and troubleshooting. */
export default function ConnectionControl({
  source,
  linking,
  message,
  onDisconnect,
  onCopyLog,
  probe,
}: ConnectionControlProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const dot = source ? 'var(--accent-green)' : linking ? 'var(--accent-blue)' : 'var(--grid-line)';

  return (
    <>
      <ToolButton
        ref={buttonRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Connection details"
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: dot }} />
        {source ?? (linking ? 'Connecting' : 'Not connected')}
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-muted)]" />
      </ToolButton>
      {open ? (
        <Popover label="Connection" anchor={() => buttonRef.current} onClose={() => setOpen(false)} className="w-72">
          <p className="m-0">{probe?.running ? probe.progress : message}</p>
          {source || linking ? (
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
                onDisconnect();
              }}
            >
              {linking ? 'Cancel' : 'Disconnect'}
            </Button>
          ) : null}
          {onCopyLog ? (
            <Button variant="secondary" onClick={onCopyLog}>
              Copy connection log
            </Button>
          ) : null}
          {probe && !source && !linking ? (
            <details open={probe.running || probe.text !== null || undefined}>
              <summary className="cursor-pointer font-semibold">Hardware probe</summary>
              <p className="type-supporting my-2">
                If a sensor reads wrongly or is missed, plug it in and run this to capture what the LabQuest
                sends.
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={probe.onRun} disabled={probe.running}>
                  {probe.running ? 'Probing…' : 'Run probe'}
                </Button>
                {probe.text ? (
                  <Button variant="secondary" onClick={probe.onCopy}>
                    Copy output
                  </Button>
                ) : null}
              </div>
              {probe.text ? (
                <textarea
                  readOnly
                  aria-label="Probe output"
                  value={probe.text}
                  rows={6}
                  className={`${inputClass} mt-2 w-full font-mono !text-xs`}
                />
              ) : null}
            </details>
          ) : null}
        </Popover>
      ) : null}
    </>
  );
}
