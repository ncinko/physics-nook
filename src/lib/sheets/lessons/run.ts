/** A lesson that is being followed: which step is open, and whether it is done. It only watches the session. */
import type { Session, SessionEvent } from '../session.ts';
import type { CheckResult, Lesson, Step } from './types.ts';

/** `shown` was done by “Do it for me”. */
export type Outcome = 'done' | 'shown' | 'skipped';

export interface Progress {
  /** The number of steps means the end. */
  index: number;
  outcomes: Record<string, Outcome>;
  /** Has reached the end at least once. */
  finished: boolean;
}

export const NEW_PROGRESS: Progress = { index: 0, outcomes: {}, finished: false };

/**
 * `already` was true when the step opened. It is not counted as done: the
 * student should read it first, and goes on with Next.
 */
export type Phase = 'open' | 'already' | 'done';

const MAX_EVENTS = 300;

export class LessonRun {
  readonly lesson: Lesson;
  readonly session: Session;
  progress: Progress;
  phase: Phase = 'open';
  result: CheckResult = { done: false };
  /** Hints on show, 0 to 3. */
  hints = 0;
  version = 0;
  private events: SessionEvent[] = [];
  private changesAtOpen = 0;
  private looked = '';
  private isSolving = false;
  private readonly watchers = new Set<() => void>();
  private stops: (() => void)[] = [];

  constructor(lesson: Lesson, session: Session, progress: Progress = NEW_PROGRESS) {
    this.lesson = lesson;
    this.session = session;
    this.progress = { ...progress, index: Math.max(0, Math.min(lesson.steps.length, progress.index)) };
    this.open();
  }

  /** Starts watching. Returns a function that stops. */
  start(): () => void {
    this.stops = [
      this.session.on((event) => {
        // Moving about would soon fill the list.
        if (event.type !== 'select') this.events = [...this.events, event].slice(-MAX_EVENTS);
        this.look();
      }),
      this.session.subscribe(() => this.look()),
    ];
    this.look();
    return () => {
      this.stops.forEach((stop) => stop());
      this.stops = [];
    };
  }

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  };

  private changed(): void {
    this.version += 1;
    this.watchers.forEach((watcher) => watcher());
  }

  /** null at the end. */
  get step(): Step | null {
    return this.lesson.steps[this.progress.index] ?? null;
  }

  /** Goes on without waiting for Next. */
  get goesOn(): boolean {
    return this.phase === 'done' && !this.step?.after;
  }

  /** What to say about a wrong attempt. Before the first change there is none. */
  get problem(): string | null {
    return this.phase === 'open' && this.session.changes !== this.changesAtOpen ? (this.result.problem ?? null) : null;
  }

  private open(): void {
    this.events = [];
    this.hints = 0;
    this.changesAtOpen = this.session.changes;
    this.looked = '';
    this.result = this.step?.check?.({ session: this.session, events: this.events }) ?? { done: false };
    this.phase = this.result.done ? 'already' : 'open';
  }

  private look(): void {
    const { session, step } = this;
    // While a cell is being typed in, nothing is wrong yet.
    if (!step?.check || this.phase === 'done' || session.edit || this.isSolving) return;
    const { active, ranges } = session.selection;
    const now = JSON.stringify([session.changes, this.events.length, this.events.at(-1), session.activeSheetId, active, ranges, session.chartId]);
    if (now === this.looked) return;
    this.looked = now;
    const { phase, result, problem } = this;
    this.result = step.check({ session, events: this.events });
    if (this.phase === 'open' && this.result.done) this.finish('done');
    else if (!this.result.done) this.phase = 'open';
    if (this.phase !== phase || this.problem !== problem || this.result.progress !== result.progress) this.changed();
  }

  private finish(outcome: Outcome): void {
    this.phase = 'done';
    const id = this.step!.id;
    // Going back and skipping does not undo what was done.
    this.progress = { ...this.progress, outcomes: { ...this.progress.outcomes, [id]: this.progress.outcomes[id] === 'done' ? 'done' : outcome } };
  }

  goTo(index: number): void {
    const last = this.lesson.steps.length;
    const next = Math.max(0, Math.min(last, index));
    this.progress = { ...this.progress, index: next, finished: this.progress.finished || next === last };
    this.open();
    this.changed();
  }

  back(): void {
    this.goTo(this.progress.index - 1);
  }

  /** Goes on. A step that is not done is done for the student, because later steps build on it. */
  next(): void {
    const { step } = this;
    if (!step) return;
    if (step.check && !this.session.commitEdit()) this.session.cancelEdit();
    if (step.check && this.phase === 'open') {
      this.solve('skipped');
    } else if (step.check && this.phase === 'already') this.finish(this.progress.outcomes[step.id] ?? 'done');
    this.goTo(this.progress.index + 1);
  }

  showHint(): void {
    this.hints = Math.min(3, this.hints + 1);
    this.changed();
  }

  solve(outcome: Outcome = 'shown'): void {
    const { session, step } = this;
    if (!step?.solve || this.phase === 'done') return;
    session.cancelEdit();
    this.isSolving = true;
    session.ignoreLocks = true;
    try {
      step.solve(session);
    } finally {
      session.ignoreLocks = false;
      this.isSolving = false;
    }
    this.finish(outcome);
    this.changed();
  }
}
