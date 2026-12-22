import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Lightbulb, RotateCcw, X } from 'lucide-react';
import Words from '../shared/Words';
import { ToolButton } from './toolbar';
import type { LabGuide } from './useLabGuide';

/** Long enough to see that the step is done. */
const GO_ON_AFTER = 1100;
const HINTS = ['Hint', 'Another hint'];

/** The steps of the guided lab, beside the graphs or above them. */
export default function GuidePanel({ guide, onShowNotes }: { guide: LabGuide; /** Goes to the equipment list on the page. */ onShowNotes: () => void }) {
  const run = guide.run!;
  const { step, steps, progress, phase, result, hints, goesOn, missing, tried } = run;
  const { index, outcomes } = progress;
  const [isAsking, setIsAsking] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsAsking(false);
    bodyRef.current?.scrollTo(0, 0);
  }, [index]);

  const nextRef = useRef(guide.next);
  nextRef.current = guide.next;
  useEffect(() => {
    if (!goesOn) return undefined;
    const timer = window.setTimeout(() => nextRef.current(), GO_ON_AFTER);
    return () => window.clearTimeout(timer);
  }, [goesOn, index]);

  const isDone = phase === 'done';
  let content: ReactNode;
  if (step) {
    const answered = isDone || (phase === 'already' && step.question);
    const hasMoreHints = hints < run.hintTexts.length;
    content = (
      <>
        <h3 className="type-title m-0">{step.title}</h3>
        {run.body.map((text) => <p key={text}><Words text={text} /></p>)}
        {step.setup.equipment ? (
          <button type="button" className="justify-self-start text-[var(--accent-blue)] underline underline-offset-2" onClick={onShowNotes}>
            Equipment and diagram
          </button>
        ) : null}
        {step.question ? (
          <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className="mb-2 p-0 font-semibold">{step.question.ask}</legend>
            {step.question.choices.map(({ text, wrong }, i) => {
              const isRight = answered && wrong === undefined;
              return (
                <button
                  key={text}
                  type="button"
                  disabled={isDone || tried.includes(i)}
                  onClick={() => run.choose(i)}
                  className={`sensor-lab-choice ${isRight ? 'is-right' : ''}`}
                >
                  {text}
                  {isRight ? <Check aria-label="Right" className="h-4 w-4 shrink-0" /> : null}
                </button>
              );
            })}
          </fieldset>
        ) : null}
        {isDone ? null : run.hintTexts.slice(0, hints).map((text) => (
          <p key={text} className="sensor-lab-guide-hint"><Words text={text} /></p>
        ))}
        {phase === 'open' && (hasMoreHints || step.action) ? (
          <div>
            {hasMoreHints ? (
              <ToolButton className="sensor-lab-guide-button" onClick={() => run.showHint()}>
                <Lightbulb aria-hidden="true" className="h-4 w-4" /> {HINTS[hints]}
              </ToolButton>
            ) : (
              <ToolButton className="sensor-lab-guide-button" onClick={() => guide.solve('shown')}>
                {step.action === 'sample-run' ? 'Use a sample run' : step.action === 'answer' ? 'Show the answer' : 'Do it for me'}
              </ToolButton>
            )}
          </div>
        ) : null}
        <div aria-live="polite" className="grid gap-2 empty:hidden">
          {missing || (!isDone && result.problem) ? (
            <p className="sensor-lab-guide-problem">
              <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span><Words text={missing ?? result.problem!} /></span>
            </p>
          ) : null}
          {phase === 'already' ? <p className="type-supporting">This step is already done. Go on when you are ready.</p> : null}
          {isDone ? (
            <div className="sensor-lab-guide-done">
              <strong className="flex items-center gap-1.5">
                <Check aria-hidden="true" className="h-4 w-4" /> {outcomes[step.id] === 'done' ? 'Done' : 'Done for you'}
              </strong>
              {run.after ? <p><Words text={run.after} /></p> : null}
            </div>
          ) : null}
        </div>
        {/* Readings change all the time, so they are not read aloud. */}
        {phase === 'open' && !missing && !result.problem && result.progress ? (
          <p className="m-0 font-semibold tabular-nums">{result.progress}</p>
        ) : null}
      </>
    );
  } else {
    const missed = steps.map(({ id, title }, i) => ({ id, title, i })).filter(({ id }) => outcomes[id] !== 'done');
    content = (
      <>
        <h3 className="type-title m-0">End of the guide</h3>
        <p>
          <strong>
            {missed.length ? `You did ${steps.length - missed.length} of ${steps.length} steps yourself.` : `You did all ${steps.length} steps yourself.`}
          </strong>
        </p>
        {missed.length ? (
          <ul className="m-0 grid list-none gap-1 p-0">
            {missed.map(({ id, title, i }) => (
              <li key={id}>
                <button type="button" className="text-left text-[var(--accent-blue)] underline underline-offset-2" onClick={() => run.goTo(i)}>{title}</button>{' '}
                {outcomes[id] === 'shown' ? 'was done for you' : 'was skipped'}
              </li>
            ))}
          </ul>
        ) : null}
        {missed.length ? null : <p>You can now record a motion, read its graphs, and find an acceleration.</p>}
        <p>Close the guide to use the lab on your own.</p>
      </>
    );
  }

  const isWaiting = phase === 'open';
  return (
    <aside aria-label="Guided lab: walk and roll" className="sensor-lab-guide">
      <header>
        <h2 className="type-label m-0 flex-1 text-[var(--accent-blue)]">Guided lab</h2>
        <ToolButton aria-label="Start the guide over" title="Start over" onClick={() => setIsAsking(true)}>
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
        </ToolButton>
        <ToolButton aria-label="Close the guide" title="Close" onClick={guide.close}>
          <X aria-hidden="true" className="h-4 w-4" />
        </ToolButton>
      </header>
      <div className="sensor-lab-guide-bar" role="progressbar" aria-label="Steps" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={index}>
        <i style={{ width: `${(index / steps.length) * 100}%` }} />
      </div>
      <div ref={bodyRef} className="sensor-lab-guide-body">
        {isAsking ? (
          <div role="alertdialog" aria-label="Start over?" className="sensor-lab-guide-ask">
            <p>Start over? Your runs are kept.</p>
            <div className="flex gap-2">
              <ToolButton
                className="sensor-lab-guide-button"
                autoFocus
                onClick={() => {
                  setIsAsking(false);
                  guide.restart();
                }}
              >
                Start over
              </ToolButton>
              <ToolButton className="sensor-lab-guide-button" onClick={() => setIsAsking(false)}>Cancel</ToolButton>
            </div>
          </div>
        ) : null}
        {content}
      </div>
      <footer>
        <ToolButton className="sensor-lab-guide-button" disabled={index === 0} onClick={() => run.back()}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back
        </ToolButton>
        <span className="type-supporting">{step ? `${index + 1} of ${steps.length}` : ''}</span>
        {step ? (
          <ToolButton
            className={`sensor-lab-guide-button ${isWaiting ? '' : 'is-main'}`}
            title={isWaiting && step.action === 'sample-run' ? 'Uses a sample run and goes on' : undefined}
            onClick={guide.next}
          >
            {isWaiting ? 'Skip' : 'Next'} <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </ToolButton>
        ) : (
          <ToolButton className="sensor-lab-guide-button is-main" onClick={guide.close}>Close</ToolButton>
        )}
      </footer>
    </aside>
  );
}
