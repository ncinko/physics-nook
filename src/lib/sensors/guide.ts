/**
 * The guided lab: its steps as data, and what tells when each is done. DOM-free.
 *
 * A check looks at a snapshot of the lab. It never changes the lab, and nothing
 * outside the current step is blocked.
 */
import type { Outcome, Phase, Progress } from '../sheets/lessons/run.ts';
import type { FitKind } from './analysis.ts';
import {
  NEAREST_M,
  findRoll,
  walkProblem,
  windowProblem,
  type Roll,
  type RollProblem,
  type WalkProblem,
  type WindowProblem,
} from './motionRuns.ts';
import type { RecordedMotion } from './sampleRuns.ts';
import type { SimulatedScene } from './source.ts';
import type { TimeRange } from './types.ts';

/** The position readings of one run. */
export interface RunData {
  id: string;
  t: readonly number[];
  x: readonly number[];
}

export interface LabState {
  /** `empty` is a LabQuest without a Motion Detector. */
  connection: 'off' | 'linking' | 'error' | 'empty' | 'ready';
  isSimulated: boolean;
  supportsUsb: boolean;
  /** Live positions since the step opened. */
  live: { t: readonly number[]; x: readonly number[] };
  /** Seconds since Collect was pressed; null when nothing is being recorded. */
  elapsed: number | null;
  /** The run on show. */
  run: RunData | null;
  /** What each graph shows, such as "Position". */
  graphs: readonly (readonly string[])[];
  /** The graph that is being analyzed. */
  analysis: { quantity: string; window: TimeRange; fit: FitKind; slope: number | null } | null;
  /** The run that was sent to Nook Sheets. */
  sentRunId: string | null;
}

export const NO_LAB: LabState = {
  connection: 'off',
  isSimulated: false,
  supportsUsb: true,
  live: { t: [], x: [] },
  elapsed: null,
  run: null,
  graphs: [],
  analysis: null,
  sentRunId: null,
};

export interface GuideCheck {
  done: boolean;
  /** What went wrong and what to do about it. */
  problem?: string;
  /** How it is going. */
  progress?: string;
}

/** A part of the page, by its `data-lab-part`. */
export type LabPart =
  | 'connect' | 'simulated' | 'reading' | 'collect' | 'add-plot' | 'plot-position' | 'plot-velocity'
  | 'analyze-velocity' | 'fit' | 'sheets';

/** What "Do it for me" and Skip do. The lab carries it out. */
export type GuideAction = 'sample-run' | 'answer' | 'add-velocity' | 'select-roll' | 'linear-fit';

export interface GuideStep {
  id: string;
  title: string;
  /** One paragraph each. */
  body: string[];
  /** Replaces the body where the sensors are simulated. */
  simulated?: string[];
  /** Replaces the body in a browser that cannot use a LabQuest. */
  unsupported?: string[];
  target?: LabPart | ((state: LabState) => LabPart);
  question?: { ask: string; choices: { text: string; /** Why it is wrong; left out for the right one. */ wrong?: string }[] };
  /** Left out for a question. */
  check?: (state: LabState) => GuideCheck;
  /** Two hints. The third button does the step. */
  hints?: string[];
  action?: GuideAction;
  after?: string | ((state: LabState) => string);
  /** How the lab is set when the step opens. */
  setup: {
    scene: SimulatedScene;
    show?: 'live' | RecordedMotion;
    /** The run that this step records. */
    records?: RecordedMotion;
    /** A position graph, or one with a velocity graph under it. */
    graphs?: 1 | 2;
    /** Puts the analysis back after the page was reloaded. */
    analysis?: 'window' | 'fit';
    /** Links to the equipment list and the diagram on the page. */
    equipment?: boolean;
    /** The step is about the reading beside the graphs. */
    readings?: boolean;
  };
  /** Cannot be done without a Motion Detector. */
  needsDetector?: boolean;
}

const DONE: GuideCheck = { done: true };
const no = (problem?: string, progress?: string): GuideCheck => ({ done: false, problem, progress });

// --- What is wrong with a run -------------------------------------------------------------

const CLEAR = 'Clear the space between you and the detector, and record again.';

export const WALK_ADVICE: Record<WalkProblem, string> = {
  gaps: `Many readings are missing. ${CLEAR}`,
  still: 'The position hardly changed. Stand in front of the detector, walk at least 1 m away, and record again.',
  'no-pause': 'There is no still part. Stand still for 2 s before you walk, and record again.',
  'no-away': 'You did not move away first. Start 1 m from the detector, walk backward, and record again.',
  'no-back': 'You did not walk back toward the detector. Record again, and walk back during the last 3 s.',
};

export const ROLL_ADVICE: Record<RollProblem, string> = {
  gaps: 'Many readings are missing. Aim the detector straight down the track, clear the space around the track, and record again.',
  close: 'The cart started too close to the detector. Start at least 15 cm away, and record again.',
  still: 'The cart did not move. Let go of it about 1 s after you click **Collect**. If it moved, aim the detector at the cart.',
  'wrong-way': 'The cart moved toward the detector. Put the detector at the high end of the track, and record again.',
  early: 'The cart was already rolling at the start. Click **Collect**, wait 1 s, and then let go.',
  pushed: 'The cart was pushed. Let go of it without pushing, and record again.',
  short: 'The cart rolled less than 40 cm. Let it roll to the end of the track, and record again.',
  uneven: 'The cart did not speed up steadily. Check that nothing touches it or blocks the track, and record again.',
  echo: 'A reading in the middle of the roll jumped to a wrong distance. Clear the space around the track, and record again.',
};

export const WINDOW_ADVICE: Record<WindowProblem, string> = {
  before: 'The selection starts before the straight part. Drag the left line to the right.',
  after: 'The selection goes past the straight part. Drag the right line to the left, before the velocity stops rising.',
  narrow: 'Select more of the straight part.',
};

// A check runs many times on the same run.
const remember = <T>(work: (run: RunData) => T): ((run: RunData) => T) => {
  const known = new WeakMap<RunData, { result: T }>();
  return (run) => {
    const found = known.get(run) ?? { result: work(run) };
    known.set(run, found);
    return found.result;
  };
};
const walkOf = remember((run) => walkProblem(run.t, run.x));
export const rollOf: (run: RunData) => Roll = remember((run) => findRoll(run.t, run.x));

// --- Checks -------------------------------------------------------------------------------

const metres = (value: number): string => `${value.toFixed(2)} m`;

const connected = ({ connection }: LabState): GuideCheck => {
  switch (connection) {
    case 'ready':
      return DONE;
    case 'linking':
      return no(undefined, 'Connecting…');
    case 'empty':
      return no('The LabQuest is connected, but it finds no Motion Detector. Push the cable into DIG 1 until it clicks.');
    case 'error':
      return no('The LabQuest did not connect. Close Graphical Analysis and Logger Pro, then connect again.');
    default:
      return no();
  }
};

const LEAST_CHANGE_M = 0.3;

const readingChanges = ({ live }: LabState): GuideCheck => {
  const valid = live.x.filter(Number.isFinite);
  const span = live.t.length ? live.t[live.t.length - 1] - live.t[0] : 0;
  if (span >= 3 && valid.length < live.x.length / 2) return no('The detector gets no echo. Hold the book flat, facing the detector.');
  const sorted = [...valid].sort((a, b) => a - b);
  // One bad echo must not count as movement.
  const change = sorted.length >= 4 ? sorted[sorted.length - 2] - sorted[1] : 0;
  return change >= LEAST_CHANGE_M ? DONE : no(undefined, valid.length ? `Change so far: ${metres(change)}. Needed: ${metres(LEAST_CHANGE_M)}.` : undefined);
};

const HOLD = { min: NEAREST_M, max: 0.5, seconds: 2.9, spread: 0.02 };

const cartHeld = ({ live }: LabState): GuideCheck => {
  const { t, x } = live;
  const end = t[t.length - 1] ?? 0;
  const recent = x.filter((_, i) => t[i] >= end - HOLD.seconds - 0.2);
  const valid = recent.filter(Number.isFinite);
  const span = t.length ? end - t[0] : 0;
  if (!valid.length) return span >= HOLD.seconds ? no(undefined, 'The detector gets no echo. Aim it at the cart.') : no();
  const now = valid[valid.length - 1];
  if (now < HOLD.min) return no(undefined, `The reading is ${metres(now)}. Move the cart at least 15 cm from the detector.`);
  if (now > HOLD.max) return no(undefined, `The reading is ${metres(now)}. Hold the cart 20 cm from the detector, and aim the detector at it.`);
  const isSteady = valid.length === recent.length && Math.max(...valid) - Math.min(...valid) <= HOLD.spread;
  return isSteady && span >= HOLD.seconds ? DONE : no(undefined, 'Hold the cart still.');
};

const WALK_CUES: [until: number, say: string][] = [[2, 'Stand still.'], [5, 'Walk away.'], [7, 'Stand still.'], [Infinity, 'Walk back.']];
const CART_CUES: [until: number, say: string][] = [[1, 'Hold the cart.'], [Infinity, 'Let go of the cart.']];

const recorded = (cues: typeof WALK_CUES, problemOf: (run: RunData) => string | null) => ({ elapsed, run }: LabState): GuideCheck => {
  if (elapsed !== null) return no(undefined, cues.find(([until]) => elapsed < until)![1]);
  if (!run) return no();
  const problem = problemOf(run);
  return problem === null ? DONE : no(problem);
};

const velocityGraph = ({ graphs }: LabState): GuideCheck => {
  if (graphs.some((shown) => shown.includes('Velocity'))) return DONE;
  return no(graphs.length > 1 ? 'The new graph does not show velocity. Click its vertical axis title and choose Velocity.' : undefined);
};

const selection = ({ run, analysis }: LabState): GuideCheck => {
  if (!analysis || !run) return no();
  if (analysis.quantity !== 'Velocity') return no('This is not the velocity graph. Click **Analyze** on the graph below it.');
  const roll = rollOf(run);
  if (!roll.ok) return no('This is not the run of the cart. Choose it in the list of runs.');
  // Analyze starts with the whole run, before any line has been moved.
  if (analysis.window.min <= run.t[0] && analysis.window.max >= run.t[run.t.length - 1]) return no();
  const problem = windowProblem(analysis.window, roll.straight);
  return problem === null ? DONE : no(WINDOW_ADVICE[problem]);
};

const linearFit = (state: LabState): GuideCheck => {
  const selected = selection(state);
  if (!selected.done) return selected;
  const { fit, slope } = state.analysis!;
  if (fit === 'linear' && slope !== null) return DONE;
  return no(fit === 'none' ? undefined : 'The velocity follows a straight line, so choose **Linear fit**.');
};

// --- Steps --------------------------------------------------------------------------------

/** The guide's equipment and diagram on the page, as `LabNotes` names them. */
export const GUIDE_NOTES = 'walk-and-roll';

export const MOTION_GUIDE: readonly GuideStep[] = [
  {
    id: 'connect',
    title: 'Connect the detector',
    body: [
      'Close Graphical Analysis and Logger Pro.',
      'Plug the Motion Detector into DIG 1, and the LabQuest into USB.',
      'Click **Connect LabQuest** and choose the LabQuest in the list.',
      'To try the lab without equipment, click **Use simulated sensors**.',
    ],
    unsupported: ['This browser cannot use a LabQuest. Open this page in Chrome or Edge on a computer, or click **Use simulated sensors**.'],
    target: ({ supportsUsb }) => (supportsUsb ? 'connect' : 'simulated'),
    check: connected,
    hints: [
      'If the list is empty, unplug the USB cable and plug it in again.',
      'Only one program can use the LabQuest at a time. Close every other program and browser tab that uses it.',
    ],
    after: 'The detector measures the distance to the nearest object in front of it. This distance is the **position**.',
    setup: { scene: 'check', equipment: true },
  },
  {
    id: 'reading',
    title: 'Check the reading',
    body: [
      'If your detector has a switch, set it to the person or ball.',
      'Point the detector at a book. Move the book from about 0.5 m to 1 m away, and watch the position reading.',
    ],
    simulated: ['The motion is simulated: an object moves back and forth. Watch the position reading.'],
    target: 'reading',
    check: readingChanges,
    hints: ['Hold the book flat, facing the detector.', 'Remove other objects between the detector and the book.'],
    after: 'The reading is larger when the object is farther away.',
    setup: { scene: 'check', show: 'live', graphs: 1, readings: true },
    needsDetector: true,
  },
  {
    id: 'walk',
    title: 'Record a walk',
    body: [
      'Stand 1 m from the detector, facing it.',
      'Click **Collect**. Stand still for 2 s, walk backward for 3 s, stand still for 2 s, and walk back for 3 s.',
    ],
    simulated: ['The motion is simulated: a person stands still, walks away, stands still, and walks back.', 'Click **Collect**.'],
    target: 'collect',
    check: recorded(WALK_CUES, (run) => {
      const problem = walkOf(run);
      return problem && WALK_ADVICE[problem];
    }),
    hints: ['Ask someone else to click **Collect**.', 'Clear the floor. The detector measures the nearest object in front of it, even a chair at the side.'],
    action: 'sample-run',
    setup: { scene: 'walk', show: 'live', records: 'walk', graphs: 1 },
    needsDetector: true,
  },
  {
    id: 'position',
    title: 'Read the position graph',
    body: ['The graph shows position vs. time.'],
    target: 'plot-position',
    question: {
      ask: 'What does a flat section mean?',
      choices: [
        { text: 'The person moved at a steady speed.', wrong: 'At a steady speed the position keeps changing, so the graph slopes.' },
        { text: 'The person stood still.' },
        { text: 'The detector stopped measuring.', wrong: 'Then there would be a gap in the line.' },
      ],
    },
    action: 'answer',
    after: 'The position does not change while you stand still. A steeper line means a higher speed.',
    setup: { scene: 'walk', show: 'walk', graphs: 1 },
  },
  {
    id: 'add',
    title: 'Add a velocity graph',
    body: ['**Velocity** is how fast the position changes, and in which direction.', 'Click **Add plot**.'],
    target: 'add-plot',
    check: velocityGraph,
    hints: ['**Add plot** is above the graphs.', 'To change what a graph shows, click its vertical axis title.'],
    action: 'add-velocity',
    setup: { scene: 'walk', show: 'walk', graphs: 1 },
  },
  {
    id: 'velocity',
    title: 'Read the velocity graph',
    body: ['Compare the two graphs.'],
    target: 'plot-velocity',
    question: {
      ask: 'Why is the velocity negative near the end?',
      choices: [
        { text: 'The person was slowing down.', wrong: 'Slowing down brings the velocity closer to zero. It does not make it negative.' },
        { text: 'The person was close to the detector.', wrong: 'Velocity depends on how the position changes, not on the position itself.' },
        { text: 'The person moved toward the detector.' },
      ],
    },
    action: 'answer',
    after: 'The position decreases, so the velocity is negative. The sign of the velocity gives the direction.',
    setup: { scene: 'walk', show: 'walk', graphs: 2 },
  },
  {
    id: 'ramp',
    title: 'Set up the ramp',
    body: [
      'Raise one end of the track by 5 to 10 cm. Put a stop at the low end.',
      'Put the detector at the high end, aimed down the track. If it has a switch, set it to the cart.',
      'Hold the cart 20 cm from the detector.',
    ],
    simulated: ['The motion is simulated: a cart is held at the top of a ramp, 20 cm from the detector.'],
    target: 'reading',
    check: cartHeld,
    hints: ['Aim the detector along the track, not at the table.', 'Keep your hand behind the cart, out of the way of the detector.'],
    after: 'The detector sees the cart. Keep holding it.',
    setup: { scene: 'hold', show: 'live', graphs: 2, equipment: true, readings: true },
    needsDetector: true,
  },
  {
    id: 'cart',
    title: 'Record the cart',
    body: ['Click **Collect**, wait 1 s, and let go of the cart without pushing it.'],
    simulated: ['The motion is simulated: the cart is released after 1 s.', 'Click **Collect**.'],
    target: 'collect',
    check: recorded(CART_CUES, (run) => {
      const roll = rollOf(run);
      return roll.ok ? null : ROLL_ADVICE[roll.problem];
    }),
    hints: ['Move your hand away quickly, to the side.', 'If the cart does not roll, raise the track a little more.'],
    action: 'sample-run',
    after: 'While the cart rolls, its velocity increases along a straight line.',
    setup: { scene: 'cart', show: 'live', records: 'cart', graphs: 2 },
    needsDetector: true,
  },
  {
    id: 'select',
    title: 'Select the roll',
    body: ['Click **Analyze** on the velocity graph.', 'Drag the two dashed lines to cover only the straight, rising part.'],
    target: ({ analysis }) => (analysis?.quantity === 'Velocity' ? 'plot-velocity' : 'analyze-velocity'),
    check: selection,
    hints: ['The dashed lines start at the two ends of the graph.', 'Leave out the rounded corners at the start and end of the roll.'],
    action: 'select-roll',
    setup: { scene: 'cart', show: 'cart', graphs: 2 },
  },
  {
    id: 'fit',
    title: 'Find the acceleration',
    body: [
      '**Acceleration** is how fast the velocity changes. It is the slope of the velocity graph.',
      'Under the velocity graph, change **No fit** to **Linear fit**.',
    ],
    target: 'fit',
    check: linearFit,
    hints: ['The list is to the right of the statistics.', 'A linear fit is the straight line that is closest to the selected points.'],
    action: 'linear-fit',
    after: ({ analysis }) => (analysis?.slope == null ? '' : `The number in front of t is the slope. The acceleration is ${analysis.slope.toPrecision(2)} m/s².`),
    setup: { scene: 'cart', show: 'cart', graphs: 2, analysis: 'window' },
  },
  {
    id: 'sheets',
    title: 'Continue in Nook Sheets',
    body: ['Click **Open in Nook Sheets** under the velocity graph.', 'There you will calculate the velocity and the acceleration yourself, from the part of the run that you selected.'],
    target: 'sheets',
    check: (state) => {
      if (state.run && state.sentRunId === state.run.id) return DONE;
      return state.analysis && !linearFit(state).done ? linearFit(state) : no();
    },
    setup: { scene: 'cart', show: 'cart', graphs: 2, analysis: 'fit' },
  },
];

// --- Following it -------------------------------------------------------------------------

export interface GuideProgress extends Progress {
  /** The runs that later steps are about. */
  runs: Partial<Record<RecordedMotion, string>>;
  /** The part of the cart's run that was selected. */
  window: TimeRange | null;
}

export const NEW_GUIDE: GuideProgress = { index: 0, outcomes: {}, finished: false, runs: {}, window: null };

const NO_HINTS: string[] = [];

export class GuideRun {
  readonly steps: readonly GuideStep[];
  progress: GuideProgress;
  phase: Phase = 'open';
  result: GuideCheck = { done: false };
  /** Hints on show. */
  hints = 0;
  /** The wrong answers tried so far. */
  tried: readonly number[] = [];
  private state: LabState;
  /** What was on show when the step opened is not the student's attempt. */
  private runAtOpen: string | null = null;
  private readonly changed: () => void;

  constructor(steps: readonly GuideStep[], progress: GuideProgress, changed: () => void = () => {}, state: LabState = NO_LAB) {
    this.steps = steps;
    this.state = state;
    this.progress = { ...progress, index: Math.max(0, Math.min(steps.length, progress.index)) };
    this.changed = changed;
    this.open();
  }

  /** null at the end. */
  get step(): GuideStep | null {
    return this.steps[this.progress.index] ?? null;
  }

  /** Goes on without waiting for Next. */
  get goesOn(): boolean {
    return this.phase === 'done' && !this.step?.after;
  }

  get target(): LabPart | null {
    const { step, state } = this;
    if (!step || this.phase === 'done') return null;
    if (this.missing) return this.isOff ? (state.supportsUsb ? 'connect' : 'simulated') : null;
    return (typeof step.target === 'function' ? step.target(state) : step.target) ?? null;
  }

  private get isOff(): boolean {
    return this.state.connection === 'off' || this.state.connection === 'error';
  }

  /** What to connect again before the step can go on. */
  get missing(): string | null {
    const { connection } = this.state;
    if (!this.step?.needsDetector || this.phase !== 'open' || connection === 'ready') return null;
    if (connection === 'linking') return 'Connecting…';
    if (connection === 'empty') return 'The Motion Detector is unplugged. Push its cable into DIG 1 until it clicks.';
    return this.state.supportsUsb ? 'No detector is connected. Click **Connect LabQuest**, or **Use simulated sensors**.' : 'No sensor is connected. Click **Use simulated sensors**.';
  }

  get body(): string[] {
    const { step, state } = this;
    if (!step) return [];
    if (step.unsupported && !state.supportsUsb) return step.unsupported;
    return step.simulated && state.isSimulated ? step.simulated : step.body;
  }

  /** The hints are about equipment wherever the text without it is different. */
  get hintTexts(): string[] {
    const { step } = this;
    return step && this.body === step.body ? (step.hints ?? NO_HINTS) : NO_HINTS;
  }

  get after(): string {
    const after = this.step?.after;
    return (typeof after === 'function' ? after(this.state) : after) ?? '';
  }

  private open(): void {
    const { step } = this;
    this.hints = 0;
    this.tried = [];
    this.result = { done: false };
    this.runAtOpen = this.state.run?.id ?? null;
    const outcome = step && this.progress.outcomes[step.id];
    // A step that shows live readings starts empty. Any other may be true already.
    const isDone = step?.check && !step.needsDetector && step.id !== 'sheets' && step.check(this.state).done;
    this.phase = outcome === 'done' || outcome === 'shown' || isDone ? 'already' : 'open';
  }

  /** Looks at the lab again. */
  look(state: LabState): void {
    const { step, missing, target, phase, result, after, hintTexts } = this;
    this.state = state;
    if (!step?.check) {
      if (this.missing !== missing || this.target !== target) this.changed();
      return;
    }
    const isNewRun = state.run !== null && state.run.id !== this.runAtOpen;
    // Going over a recording step again changes nothing until there is another run.
    if (this.phase === 'open' || (this.phase === 'already' && step.setup.records && isNewRun)) {
      const next = step.check(state);
      const isOld = step.setup.records !== undefined && state.elapsed === null && !isNewRun;
      this.result = isOld ? { done: false } : next;
      if (this.result.done) {
        const { records } = step.setup;
        if (records) this.progress = { ...this.progress, runs: { ...this.progress.runs, [records]: state.run!.id } };
        // Another run needs another selection.
        if (records === 'cart') this.progress = { ...this.progress, window: null, outcomes: without(this.progress.outcomes, 'select', 'fit', 'sheets') };
        this.finish('done');
      }
    }
    if (state.analysis && (step.id === 'select' || step.id === 'fit') && selection(state).done) this.keepWindow(state.analysis.window);
    if (
      this.phase !== phase ||
      this.result.problem !== result.problem ||
      this.result.progress !== result.progress ||
      this.missing !== missing ||
      this.target !== target ||
      this.after !== after ||
      this.hintTexts !== hintTexts
    ) this.changed();
  }

  private keepWindow(window: TimeRange): void {
    const { window: old } = this.progress;
    if (old?.min === window.min && old.max === window.max) return;
    this.progress = { ...this.progress, window };
    this.changed();
  }

  private finish(outcome: Outcome): void {
    this.phase = 'done';
    this.progress = { ...this.progress, outcomes: { ...this.progress.outcomes, [this.step!.id]: outcome } };
  }

  /** Answers the question. */
  choose(index: number): void {
    const choice = this.step?.question?.choices[index];
    if (!choice || this.phase === 'done') return;
    if (choice.wrong === undefined) this.finish('done');
    else {
      this.tried = [...this.tried, index];
      this.result = { done: false, problem: choice.wrong };
    }
    this.changed();
  }

  goTo(index: number): void {
    const last = this.steps.length;
    const next = Math.max(0, Math.min(last, index));
    this.progress = { ...this.progress, index: next, finished: this.progress.finished || next === last };
    this.open();
    this.changed();
  }

  back(): void {
    this.goTo(this.progress.index - 1);
  }

  showHint(): void {
    this.hints += 1;
    this.changed();
  }

  /** Marks a step as done by the lab. `run` is the sample run that stands in for a recording. */
  markShown(outcome: Outcome, run?: string): void {
    const { step } = this;
    if (!step) return;
    const { records } = step.setup;
    if (records && run) this.progress = { ...this.progress, runs: { ...this.progress.runs, [records]: run } };
    if (records === 'cart') this.progress = { ...this.progress, window: null, outcomes: without(this.progress.outcomes, 'select', 'fit', 'sheets') };
    this.finish(outcome);
    this.changed();
  }
}

const without = (outcomes: Record<string, Outcome>, ...ids: string[]): Record<string, Outcome> =>
  Object.fromEntries(Object.entries(outcomes).filter(([id]) => !ids.includes(id)));

// --- Opening it from a link ---------------------------------------------------------------

/** For `/measurement/sensor-lab?guide=motion#sensor-lab`. */
export const isGuideLink = (search: string): boolean => new URLSearchParams(search).get('guide') === 'motion';

// --- Keeping the place --------------------------------------------------------------------

export const GUIDE_STORAGE_KEY = 'physics-nook-sensor-lab-guide-v1';

interface SavedGuide {
  isOpen: boolean;
  steps: string;
  progress: GuideProgress;
}

const stepsText = MOTION_GUIDE.map(({ id }) => id).join(' ');

export const writeGuide = (isOpen: boolean, progress: GuideProgress): string =>
  JSON.stringify({ isOpen, steps: stepsText, progress } satisfies SavedGuide);

/** Starts over when the steps have changed since. */
export const readGuide = (stored: string | null): { isOpen: boolean; progress: GuideProgress } => {
  try {
    const { isOpen, steps, progress } = JSON.parse(stored ?? '') as SavedGuide;
    if (steps === stepsText && Number.isInteger(progress.index)) return { isOpen, progress: { ...NEW_GUIDE, ...progress } };
    return { isOpen: false, progress: NEW_GUIDE };
  } catch {
    return { isOpen: false, progress: NEW_GUIDE };
  }
};
