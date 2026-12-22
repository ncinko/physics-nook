/** A lesson as plain data. How it looks is up to the interface. */
import type { Session, SessionEvent } from '../session.ts';
import type { Workbook } from '../workbook.ts';

/** What a step points at. */
export type Target =
  /** "C2:C6"; on the first sheet unless it names another. With an `action`, both are marked. */
  | { cells: string; action?: string; path?: string[] }
  /** A button or menu item, by its id in `actions.tsx`. `path` is the way there through the menus. */
  | { action: string; path: string[] }
  | { part: 'formulaBar' | 'nameBox' | 'tabs' | 'statistics' | 'chart' | 'panel' };

export interface CheckResult {
  done: boolean;
  /** What went wrong, for the student. Only shown once they have changed something. */
  problem?: string;
  /** How far it is, such as "2 of 5 cells". */
  progress?: string;
}

export interface CheckContext {
  session: Session;
  /** Everything that happened since the step opened. */
  events: readonly SessionEvent[];
}

export type Check = (context: CheckContext) => CheckResult;

/**
 * Texts may hold `=B2/10` in backquotes for something to type, and [[Enter]] or
 * [[fillDown]] for a key: the id of a shortcut shows the keys of this computer,
 * and so does a combination such as [[Mod+KeyC]].
 */
export interface Step {
  id: string;
  title: string;
  /** One paragraph each. */
  body: string[];
  target?: Target;
  /** Left out for a step that is only read. */
  check?: Check;
  /** A nudge, how to do it, and the answer. */
  hints?: [nudge: string, how: string, answer: string];
  /** Does the step in the sheet, for “Do it for me” and for a skipped step. Later steps can then count on it. */
  solve?: (session: Session) => void;
  /** Said once it is done. The lesson then waits for Next; without it, it goes on by itself. */
  after?: string;
  /** A page that explains more. */
  link?: { href: string; label: string; /** Saves a file with this name instead of opening a page. */ download?: string };
}

export interface Lesson {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  /** Makes the sheet it starts with. */
  workbook: () => Workbook;
  steps: Step[];
  /** Said at the end. */
  closing: string[];
}
