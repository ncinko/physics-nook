import { useRef, useState } from 'react';
import { ChevronDown, Circle, Square } from 'lucide-react';
import { Button } from '../shared/InlineControls';
import Popover from './Popover';
import { Pick, Row, ToolButton, inputClass } from './toolbar';
import type { SensorChannel } from '../../lib/sensors/types';
import type { TriggerMode } from '../../lib/sensors/recording';

const DURATION_OPTIONS = [
  { value: 'manual', label: 'Until I stop' },
  { value: '2', label: '2 s' },
  { value: '5', label: '5 s' },
  { value: '10', label: '10 s' },
  { value: '30', label: '30 s' },
];

const TRIGGER_OPTIONS = [
  { value: 'immediate', label: 'Right away' },
  { value: 'rising', label: 'Rising past a level' },
  { value: 'falling', label: 'Falling past a level' },
];

interface RecordControlsProps {
  recording: boolean;
  starting: boolean;
  /** Seconds recorded so far, or null while waiting for the trigger. */
  elapsed: number | null;
  onCollect: () => void;
  onStop: () => void;
  rate: string;
  rates: number[];
  onRate: (rate: string) => void;
  duration: string;
  onDuration: (duration: string) => void;
  triggerMode: TriggerMode;
  onTriggerMode: (mode: TriggerMode) => void;
  triggerLevel: string;
  onTriggerLevel: (level: string) => void;
  channels: SensorChannel[];
  triggerChannel: SensorChannel;
  onTriggerChannel: (id: string) => void;
}

/** Collect or Stop, beside a summary of the settings that opens them. */
export default function RecordControls(props: RecordControlsProps) {
  const { recording, rate, duration, triggerMode, triggerChannel, channels } = props;
  const settingsRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  if (recording) {
    return (
      <>
        <Button
          className="inline-flex items-center gap-1.5"
          onClick={props.onStop}
          style={{ background: 'var(--accent-red)', borderColor: 'var(--accent-red)' }}
        >
          <Square aria-hidden="true" className="h-3 w-3 fill-current" />
          Stop
        </Button>
        <span className="px-2 text-sm tabular-nums text-[var(--text-muted)]">
          {props.elapsed === null ? 'Waiting for trigger…' : `${props.elapsed.toFixed(1)} s`}
        </span>
      </>
    );
  }

  const summary = [
    `${rate} Hz`,
    duration === 'manual' ? 'until stopped' : `${duration} s`,
    ...(triggerMode === 'immediate' ? [] : ['on trigger']),
  ].join(', ');

  return (
    <>
      <Button data-lab-part="collect" className="inline-flex items-center gap-1.5" onClick={props.onCollect} disabled={props.starting}>
        <Circle aria-hidden="true" className="h-3 w-3 fill-current" />
        Collect
      </Button>
      <ToolButton
        ref={settingsRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Recording settings"
        onClick={() => setOpen((current) => !current)}
      >
        {summary}
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-muted)]" />
      </ToolButton>
      {open ? (
        <Popover
          label="Recording settings"
          anchor={() => settingsRef.current}
          onClose={() => setOpen(false)}
          className="w-72"
        >
          <Row label="Sample rate">
            <Pick
              label="Sample rate"
              value={rate}
              onChange={props.onRate}
              options={props.rates.map((value) => ({ value: String(value), label: `${value} Hz` }))}
            />
          </Row>
          <Row label="Record for">
            <Pick label="Record for" value={duration} onChange={props.onDuration} options={DURATION_OPTIONS} />
          </Row>
          <Row label="Start">
            <Pick
              label="Start"
              value={triggerMode}
              onChange={(value) => props.onTriggerMode(value as TriggerMode)}
              options={TRIGGER_OPTIONS}
            />
          </Row>
          {triggerMode !== 'immediate' ? (
            <>
              {channels.length > 1 ? (
                <Row label="Sensor">
                  <Pick
                    label="Trigger sensor"
                    value={triggerChannel.id}
                    onChange={props.onTriggerChannel}
                    options={channels.map((entry) => ({ value: entry.id, label: entry.name }))}
                    className="min-w-0"
                  />
                </Row>
              ) : null}
              <Row label="Level">
                <span className="inline-flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Trigger level"
                    value={props.triggerLevel}
                    onChange={(event) => props.onTriggerLevel(event.target.value)}
                    className={`${inputClass} w-20 text-right`}
                  />
                  <span className="text-[var(--text-muted)]">{triggerChannel.unit}</span>
                </span>
              </Row>
            </>
          ) : null}
        </Popover>
      ) : null}
    </>
  );
}
