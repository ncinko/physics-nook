/** Follows the guided lab: keeps the place, sets the lab up for each step, and marks what it is about. */
import { useCallback, useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import {
  GUIDE_STORAGE_KEY,
  GuideRun,
  isGuideLink,
  MOTION_GUIDE,
  NEW_GUIDE,
  readGuide,
  rollOf,
  writeGuide,
  type GuideProgress,
  type LabPart,
  type LabState,
} from '../../lib/sensors/guide';
import { windowProblem } from '../../lib/sensors/motionRuns';
import type { FitKind } from '../../lib/sensors/analysis';
import type { RecordedMotion } from '../../lib/sensors/sampleRuns';
import type { SimulatedScene } from '../../lib/sensors/source';
import type { TimeRange } from '../../lib/sensors/types';

/** What the guide may do to the lab. */
export interface LabControls {
  /** Back to one graph of position, with no lab recipe and no zoom. */
  reset: () => void;
  setScene: (scene: SimulatedScene | null) => void;
  /** Settings for a run of this kind, so that the student does not have to open them. */
  prepareRecording: (motion: RecordedMotion) => void;
  showLive: () => void;
  /** False when that run no longer exists. */
  showRun: (id: string) => boolean;
  /** Shows a run that comes with the lab, and returns its id. */
  showSample: (motion: RecordedMotion) => string;
  setGraphs: (count: 1 | 2) => void;
  analyze: (window: TimeRange, fit?: FitKind) => void;
}

/** Menus and graphs come and go, so this looks again now and then. */
const LOOK_EVERY = 200;

const useMark = (rootRef: RefObject<HTMLElement | null>, part: LabPart | null): void => {
  useEffect(() => {
    if (!part) return undefined;
    let marked: Element[] = [];
    const mark = (now: Element[]) => {
      marked.filter((element) => !now.includes(element)).forEach((element) => element.removeAttribute('data-lab-guide'));
      now.forEach((element) => element.setAttribute('data-lab-guide', ''));
      marked = now;
    };
    const look = () => mark([...(rootRef.current?.querySelectorAll(`[data-lab-part~="${part}"]`) ?? [])]);
    look();
    const timer = window.setInterval(look, LOOK_EVERY);
    return () => {
      window.clearInterval(timer);
      mark([]);
    };
  }, [rootRef, part]);
};

const save = (isOpen: boolean, progress: GuideProgress) => {
  try {
    window.localStorage.setItem(GUIDE_STORAGE_KEY, writeGuide(isOpen, progress));
  } catch {
    /* storage blocked: the place lasts until the page closes */
  }
};

interface Lab {
  rootRef: RefObject<HTMLElement | null>;
  /** Saved runs have been read. */
  isLoaded: boolean;
  /** The position channel on the graphs; it is null before there is any. */
  positionId: string | null;
  state: LabState;
  controls: LabControls;
}

export interface LabGuide {
  run: GuideRun | null;
  /** Whether there is a place to go on from. */
  hasPlace: () => boolean;
  start: () => void;
  restart: () => void;
  close: () => void;
  /** Does the current step, or passes over it. */
  solve: (outcome: 'shown' | 'skipped') => void;
  next: () => void;
}

export const useLabGuide = ({ rootRef, isLoaded, positionId, state, controls }: Lab): LabGuide => {
  const [run, setRun] = useState<GuideRun | null>(null);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const labRef = useRef({ state, controls });
  labRef.current = { state, controls };

  const follow = useCallback((progress: GuideProgress) => {
    const changed = () => {
      save(true, next.progress);
      redraw();
    };
    const next: GuideRun = new GuideRun(MOTION_GUIDE, progress, changed, labRef.current.state);
    save(true, next.progress);
    setRun(next);
  }, []);

  const saved = () => {
    try {
      return readGuide(window.localStorage.getItem(GUIDE_STORAGE_KEY));
    } catch {
      return readGuide(null);
    }
  };

  const start = () => {
    const { progress } = saved();
    if (progress.index === 0) controls.reset();
    follow(progress.index >= MOTION_GUIDE.length ? { ...NEW_GUIDE, finished: true } : progress);
  };
  const openRef = useRef(() => {});
  openRef.current = () => {
    if (!run && state.elapsed === null) start();
  };

  useEffect(() => {
    if (!isLoaded) return;
    const { isOpen, progress } = saved();
    if (isGuideLink(window.location.search)) {
      openRef.current();
      // Loading the page again must not open a guide that was closed since.
      const url = new URL(window.location.href);
      url.searchParams.delete('guide');
      window.history.replaceState(window.history.state, '', url);
    } else if (isOpen) follow(progress); // It was open when the page closed.
  }, [isLoaded, follow]);

  useEffect(() => {
    // A link to the guide on this page would load the page again and drop the connection.
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      const isPlain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
      if (!link || !isPlain || link.target || link.pathname !== window.location.pathname || !isGuideLink(link.search)) return;
      event.preventDefault();
      openRef.current();
      document.getElementById(link.hash.slice(1))?.scrollIntoView();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const step = run?.step ?? null;
  const isReady = state.connection === 'ready';

  useEffect(() => {
    if (!run || !step) return;
    const lab = labRef.current.controls;
    const { setup } = step;
    lab.setScene(setup.scene);
    if (setup.records) lab.prepareRecording(setup.records);
    if (run.phase === 'done' || !setup.show) return;
    if (setup.show === 'live') lab.showLive();
    else if (!lab.showRun(run.progress.runs[setup.show] ?? '')) lab.showSample(setup.show);
    // Only a new step or a new connection sets the lab up; after that it is the student's.
  }, [run, step, isReady]);

  useEffect(() => {
    if (step?.setup.graphs && positionId) labRef.current.controls.setGraphs(step.setup.graphs);
  }, [step, positionId]);

  const shownRun = state.run;
  const hasVelocity = state.graphs.some((shown) => shown.includes('Velocity'));
  useEffect(() => {
    if (!run || !step?.setup.analysis || !shownRun || !hasVelocity) return;
    const { analysis } = labRef.current.state;
    const roll = rollOf(shownRun);
    if (!roll.ok) return;
    const fits = (range: TimeRange | null | undefined): range is TimeRange => !!range && windowProblem(range, roll.straight) === null;
    const isSelected = analysis?.quantity === 'Velocity' && fits(analysis.window);
    if (isSelected && (step.setup.analysis === 'window' || analysis.fit === 'linear')) return;
    const range = isSelected ? analysis.window : fits(run.progress.window) ? run.progress.window : roll.straight;
    labRef.current.controls.analyze(range, step.setup.analysis === 'fit' ? 'linear' : undefined);
  }, [run, step, shownRun, hasVelocity]);

  // After every change of the lab, and while readings arrive.
  useEffect(() => run?.look(state));

  useMark(rootRef, run?.target ?? null);

  const solve = (outcome: 'shown' | 'skipped') => {
    if (!run?.step) return;
    const { action, setup, id } = run.step;
    // Something that was done before is not replaced.
    if (run.phase === 'open') {
      let sample: string | undefined;
      if (action === 'sample-run' && setup.records) sample = controls.showSample(setup.records);
      if (action === 'add-velocity') controls.setGraphs(2);
      const roll = state.run && rollOf(state.run);
      if ((action === 'select-roll' || action === 'linear-fit') && roll?.ok) {
        controls.analyze(roll.straight, id === 'fit' ? 'linear' : undefined);
      }
      run.markShown(outcome, sample);
    }
    if (outcome === 'skipped') run.goTo(run.progress.index + 1);
  };

  return {
    run,
    hasPlace: () => {
      const { index } = saved().progress;
      return index > 0 && index < MOTION_GUIDE.length;
    },
    start,
    restart: () => {
      controls.reset();
      follow({ ...NEW_GUIDE, finished: run?.progress.finished ?? false });
    },
    close: () => {
      if (run) save(false, run.progress);
      controls.setScene(null);
      setRun(null);
    },
    solve,
    next: () => {
      if (!run) return;
      if (run.phase === 'open') solve('skipped');
      else run.goTo(run.progress.index + 1);
    },
  };
};
