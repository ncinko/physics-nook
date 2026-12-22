/** The steps of a lesson, beside the sheet or under it. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Lightbulb, RotateCcw, X } from 'lucide-react';
import type { LessonRun } from '../../lib/sheets/lessons/run';
import type { Lesson, Step } from '../../lib/sheets/lessons/types';
import { SHORTCUTS, comboLabel, shortcutLabel } from '../../lib/sheets/shortcuts';
import type { ShortcutId } from '../../lib/sheets/shortcuts';
import { isMac } from './useSession';

/** Long enough to see that the step is done. */
const GO_ON_AFTER = 1100;
const HINTS = ['Hint', 'How do I do it?', 'Show me'];

export const useLesson = (run: LessonRun | null): number => useSyncExternalStore(run?.subscribe ?? (() => () => {}), () => run?.version ?? 0);

/** `code` and [[keys]] inside a text. */
function Words({ text }: { text: string }) {
  return text.split(/(`[^`]+`|\[\[[^\]]+\]\])/).map((part, i) => {
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (!part.startsWith('[[')) return part;
    const key = part.slice(2, -2);
    return <kbd key={i}>{SHORTCUTS.some(({ id }) => id === key) ? shortcutLabel(key as ShortcutId, isMac()) : comboLabel(key, isMac())}</kbd>;
  });
}

function StepLink({ link: { href, label, download } }: { link: NonNullable<Step['link']> }) {
  return <a href={href} {...(download ? { download } : { target: '_blank', rel: 'noopener' })}>{label}</a>;
}

interface LessonPanelProps {
  run: LessonRun;
  onRestart: () => void;
  /** Starts over with the lesson's own data; left out when it is not a student's run. */
  onUseSample?: () => void;
  /** Hides the panel; left out where it always shows. */
  onHide?: () => void;
  /** The keyboard goes back to the cells. */
  onDone: () => void;
  /** Offered at the end: another lesson, or keeping the sheet. */
  nextLesson?: Lesson | null;
  onOpenLesson?: (id: string) => void;
  onKeep?: () => void;
}

export default function LessonPanel({ run, onRestart, onUseSample, onHide, onDone, nextLesson, onOpenLesson, onKeep }: LessonPanelProps) {
  useLesson(run);
  const { lesson, step, progress, phase, hints, problem, result, goesOn } = run;
  const { index, outcomes } = progress;
  const [isAsking, setIsAsking] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0);
    setIsAsking(false);
  }, [index]);

  // What a hint or a finished step adds may be below the edge.
  useEffect(() => {
    if (hints || phase === 'done') bodyRef.current?.querySelector('.ns-lesson-new:last-of-type')?.scrollIntoView({ block: 'nearest' });
  }, [hints, phase]);

  useEffect(() => {
    if (!goesOn) return undefined;
    const timer = setTimeout(() => run.next(), GO_ON_AFTER);
    return () => clearTimeout(timer);
  }, [goesOn, run, index]);

  const go = (act: () => void) => (): void => {
    act();
    onDone();
  };

  let content: ReactNode;
  if (step) {
    const isDone = phase === 'done';
    content = (
      <>
        <h3>{step.title}</h3>
        {index === 0 ? <p className="ns-hint ns-lesson-small">This lesson is easier on a computer, with a keyboard and mouse.</p> : null}
        {step.body.map((text) => <p key={text}><Words text={text} /></p>)}
        {step.link && !step.after ? <StepLink link={step.link} /> : null}
        {isDone ? null : step.hints?.slice(0, hints).map((text) => <p key={text} className="ns-lesson-hint ns-lesson-new"><Words text={text} /></p>)}
        {step.hints && !isDone && phase !== 'already' ? (
          <div className="ns-lesson-help">
            {hints < 3
              ? <button type="button" className="ns-button" onClick={() => run.showHint()}><Lightbulb aria-hidden="true" size={15} /> {HINTS[hints]}</button>
              : <button type="button" className="ns-button" onClick={go(() => run.solve())}>Do it for me</button>}
          </div>
        ) : null}
        <div aria-live="polite" className="ns-lesson-state">
          {problem ? <p className="ns-lesson-problem ns-lesson-new"><CircleAlert aria-hidden="true" size={16} /><span><Words text={problem} /></span></p> : null}
          {!isDone && result.progress ? <p className="ns-hint">{result.progress}</p> : null}
          {phase === 'already' ? <p className="ns-hint">This step is already done. Go on when you are ready.</p> : null}
          {isDone ? (
            <div className="ns-lesson-done ns-lesson-new">
              <strong><Check aria-hidden="true" size={16} /> {outcomes[step.id] === 'done' ? 'Done' : 'Done for you'}</strong>
              {step.after ? <p><Words text={step.after} /></p> : null}
              {step.link && step.after ? <StepLink link={step.link} /> : null}
            </div>
          ) : null}
        </div>
      </>
    );
  } else {
    const tasks = lesson.steps.filter(({ check }) => check);
    const own = tasks.filter(({ id }) => outcomes[id] === 'done').length;
    content = (
      <>
        <h3>End of the lesson</h3>
        <p><strong>{own === tasks.length ? `You did all ${own} tasks yourself.` : `You did ${own} of ${tasks.length} tasks yourself.`}</strong></p>
        {own < tasks.length ? (
          <ul className="ns-lesson-list">
            {lesson.steps.map(({ id, title, check }, i) => (check && outcomes[id] !== 'done'
              ? <li key={id}><button type="button" className="ns-text-button" onClick={go(() => run.goTo(i))}>{title}</button> {outcomes[id] === 'shown' ? 'was done for you' : 'was skipped'}</li>
              : null))}
          </ul>
        ) : null}
        {lesson.closing.map((text) => <p key={text}><Words text={text} /></p>)}
        {nextLesson && onOpenLesson ? <button type="button" className="ns-button ns-button-main" onClick={() => onOpenLesson(nextLesson.id)}>Next: {nextLesson.title}</button> : null}
        {onKeep ? <button type="button" className="ns-button" title="Makes an ordinary spreadsheet out of this one" onClick={onKeep}>Keep a copy of this sheet</button> : null}
      </>
    );
  }

  const isWaiting = step?.check !== undefined && phase === 'open';
  return (
    <aside className="ns-panel ns-lesson" aria-label={`Lesson: ${lesson.title}`}>
      <header>
        <h2>{lesson.title}</h2>
        <button type="button" className="ns-icon" aria-label="Start this lesson over" title="Start over" onClick={() => setIsAsking(true)}><RotateCcw aria-hidden="true" size={15} /></button>
        {onHide ? <button type="button" className="ns-icon" aria-label="Hide the lesson" title="Hide" onClick={onHide}><X aria-hidden="true" size={18} /></button> : null}
      </header>
      <div className="ns-lesson-bar" role="progressbar" aria-label="Steps" aria-valuemin={0} aria-valuemax={lesson.steps.length} aria-valuenow={index}>
        <i style={{ width: `${(index / lesson.steps.length) * 100}%` }} />
      </div>
      <div ref={bodyRef} className="ns-panel-body">
        {isAsking ? (
          <div className="ns-lesson-ask" role="alertdialog" aria-label="Start over?">
            <p>Start over? Everything you did in this lesson’s sheet is cleared.</p>
            <div>
              <button type="button" className="ns-button ns-button-danger" autoFocus onClick={onRestart}>Start over</button>
              {onUseSample ? <button type="button" className="ns-button" onClick={onUseSample}>Start over with sample data</button> : null}
              <button type="button" className="ns-button" onClick={() => setIsAsking(false)}>Cancel</button>
            </div>
          </div>
        ) : null}
        {content}
      </div>
      <footer>
        <button type="button" className="ns-button" disabled={index === 0} onClick={go(() => run.back())}><ArrowLeft aria-hidden="true" size={15} /> Back</button>
        <span>{step ? `${index + 1} of ${lesson.steps.length}` : ''}</span>
        {step ? (
          <button type="button" className={`ns-button${isWaiting ? '' : ' ns-button-main'}`} title={isWaiting ? 'Fills in this step for you and goes on' : undefined} onClick={go(() => run.next())}>
            {isWaiting ? 'Skip' : 'Next'} <ArrowRight aria-hidden="true" size={15} />
          </button>
        ) : <span />}
      </footer>
    </aside>
  );
}
