/** Opens workbooks and saves them as they change. */
import { findLesson } from '../../lib/sheets/lessons/index';
import type { LessonRun } from '../../lib/sheets/lessons/run';
import { NEW_PROGRESS, LessonRun as Run } from '../../lib/sheets/lessons/run';
import { Session } from '../../lib/sheets/session';
import { createWorkbook, parseWorkbook, serializeWorkbook } from '../../lib/sheets/workbook';
import type { Workbook } from '../../lib/sheets/workbook';
import { FileConflict, LESSON_FILE, listFiles, readFile, removeFile, writeFile } from './fileStore';
import { loadProgress, saveProgress } from './lessonProgress';

/** `new` has nothing to save yet. */
export type SaveStatus = 'new' | 'saving' | 'saved' | 'failed';

const SAVE_DELAY = 400;
const RETRY_DELAY = 5000;

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (byte) => byte.toString(36).padStart(2, '0')).join('');

const addressFor = (id: string | null): string => {
  const url = new URL(location.href);
  url.searchParams.delete('open');
  url.searchParams.delete('lesson');
  if (id?.startsWith(LESSON_FILE)) url.searchParams.set('lesson', id.slice(LESSON_FILE.length));
  else if (id) url.searchParams.set('open', id);
  return url.href;
};

export class Files {
  /** null while the first one is being opened. */
  session: Session | null = null;
  /** The lesson this sheet belongs to. */
  lesson: LessonRun | null = null;
  id: string | null = null;
  status: SaveStatus = 'new';
  version = 0;
  private revision = 0;
  private savedChanges = 0;
  private seenChanges = 0;
  private timer = 0;
  private saving: Promise<void> | null = null;
  private stopWatching: () => void = () => {};
  private readonly listeners = new Set<() => void>();
  private readonly channel = new BroadcastChannel('nook-sheets');

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }

  get isDirty(): boolean {
    return this.session !== null && this.session.changes !== this.savedChanges;
  }

  /** Opens what the address asks for, or else the last one used. Returns a function that stops saving. */
  start(): () => void {
    void this.openFromAddress(true);
    this.channel.onmessage = ({ data }: MessageEvent<{ id: string; revision: number }>) => {
      // Another tab saved this one. Follow it, unless there are changes here too: saving sorts that out.
      if (data.id === this.id && data.revision > this.revision && !this.isDirty) void this.reload();
    };
    const hidden = (): void => {
      if (document.visibilityState === 'hidden') void this.save();
    };
    const leaving = (event: BeforeUnloadEvent): void => {
      if (!this.isDirty) return;
      void this.save();
      event.preventDefault();
    };
    const back = (): void => void this.openFromAddress(false);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('beforeunload', leaving);
    window.addEventListener('popstate', back);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', leaving);
      window.removeEventListener('popstate', back);
      this.channel.close();
      this.stopWatching();
    };
  }

  private async openFromAddress(orLatest: boolean): Promise<void> {
    await this.save();
    const address = new URLSearchParams(location.search);
    const lessonId = address.get('lesson');
    if (lessonId !== null && (await this.openLessonFile(lessonId))) return;
    const wanted = address.get('open');
    let problem: string | null = lessonId === null ? null : 'There is no lesson with this address. The lessons are in the Help menu.';
    try {
      const id = wanted ?? (orLatest && lessonId === null ? (await listFiles())[0]?.id : undefined);
      const file = id === undefined ? null : await readFile(id);
      if (file) {
        this.show(parseWorkbook(file.data), file.info.id, file.info.revision);
        history.replaceState(null, '', addressFor(file.info.id));
        return;
      }
      if (wanted) problem = 'That spreadsheet is not saved in this browser. It may have been made on another device, or deleted.';
    } catch {
      problem = 'Saved spreadsheets could not be opened in this browser.';
    }
    this.show(createWorkbook(), null, 0);
    history.replaceState(null, '', addressFor(null));
    this.session!.say(problem);
  }

  /** The student's own copy of a lesson, or a new one. */
  private async openLessonFile(lessonId: string): Promise<boolean> {
    const lesson = findLesson(lessonId);
    if (!lesson) return false;
    const id = LESSON_FILE + lessonId;
    const file = await readFile(id).catch(() => null);
    let workbook: Workbook | null = null;
    try {
      workbook = file && parseWorkbook(file.data);
    } catch {
      // Saved by a newer version of this page. Start again.
    }
    const progress = loadProgress(lesson);
    // Steps build on each other, so without the sheet the lesson starts from the top.
    const goesOn = workbook && progress;
    this.show(goesOn ? workbook! : lesson.workbook(), id, file?.info.revision ?? 0, goesOn ? progress : { ...NEW_PROGRESS, finished: progress?.finished ?? false });
    if (workbook && !progress) {
      // An older version of this lesson: its sheet is replaced at once, so that sheet and place stay together.
      saveProgress(lesson, NEW_PROGRESS);
      this.savedChanges = -1;
      await this.save();
    }
    return true;
  }

  private show(workbook: Workbook, id: string | null, revision: number, progress = NEW_PROGRESS): void {
    this.stopWatching();
    clearTimeout(this.timer);
    const session = new Session(workbook);
    this.session = session;
    this.id = id;
    this.revision = revision;
    this.savedChanges = this.seenChanges = session.changes;
    this.status = id ? 'saved' : 'new';
    const stops = [session.subscribe(() => {
      if (session.changes === this.seenChanges) return;
      this.seenChanges = session.changes;
      this.schedule(SAVE_DELAY);
      if (this.status !== 'failed') this.setStatus('saving');
    })];
    const lesson = id?.startsWith(LESSON_FILE) ? findLesson(id.slice(LESSON_FILE.length)) : null;
    const run = lesson && new Run(lesson, session, progress);
    this.lesson = run;
    if (run) stops.push(run.start(), run.subscribe(() => saveProgress(run.lesson, run.progress)));
    this.stopWatching = () => stops.forEach((stop) => stop());
    this.changed();
  }

  private setStatus(status: SaveStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.changed();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.save(), delay);
  }

  /** Saves now if anything changed. Never rejects: `status` tells how it went. */
  async save(): Promise<void> {
    clearTimeout(this.timer);
    // One at a time, so that each knows the revision before it.
    while (this.saving) await this.saving;
    if (!this.isDirty) return;
    this.saving = this.write().finally(() => {
      this.saving = null;
    });
    await this.saving;
  }

  private async write(): Promise<void> {
    const session = this.session!;
    const { changes } = session;
    const isFirst = this.id === null;
    const id = (this.id ??= newId());
    try {
      const revision = await writeFile(id, session.workbook.title, serializeWorkbook(session.workbook), this.revision);
      if (this.session !== session) return;
      this.revision = revision;
      this.savedChanges = changes;
      if (isFirst) history.replaceState(null, '', addressFor(id));
      this.channel.postMessage({ id, revision });
      this.setStatus(this.isDirty ? 'saving' : 'saved');
    } catch (error) {
      if (this.session !== session) return;
      if (error instanceof FileConflict && this.lesson) {
        // The same lesson in two tabs: the last change wins, without a second copy to keep track of.
        this.revision = (await readFile(id).catch(() => null))?.info.revision ?? 0;
        this.schedule(0);
        return;
      }
      if (error instanceof FileConflict) {
        this.id = null;
        this.revision = 0;
        session.setTitle(`Copy of ${session.workbook.title}`);
        session.say('Another tab changed this spreadsheet at the same time, so this version was saved as a copy.');
        this.schedule(0);
        return;
      }
      if (isFirst) this.id = null;
      this.setStatus('failed');
      this.schedule(RETRY_DELAY);
    }
  }

  /** Takes over what another tab saved, staying in the same place. */
  private async reload(): Promise<void> {
    const { id, session: old } = this;
    const file = id && (await readFile(id).catch(() => null));
    if (!file || this.id !== id || this.isDirty || !old) return;
    this.show(parseWorkbook(file.data), file.info.id, file.info.revision, this.lesson ? (loadProgress(this.lesson.lesson) ?? undefined) : undefined);
    const session = this.session!;
    if (session.workbook.sheets.some((sheet) => sheet.id === old.activeSheetId)) {
      session.showSheet(old.activeSheetId);
      const { rows, cols } = session.sheet;
      if (old.selection.ranges.every((range) => range.r2 < rows && range.c2 < cols)) session.select(old.selection);
    }
  }

  // --- What the File menu does --------------------------------------------------------------

  async create(workbook: Workbook = createWorkbook()): Promise<void> {
    if (!(await this.leave())) return;
    history.pushState(null, '', addressFor(null));
    this.show(workbook, null, 0);
  }

  async open(id: string): Promise<void> {
    if (id === this.id || !(await this.leave())) return;
    history.pushState(null, '', addressFor(id));
    await this.openFromAddress(false);
  }

  async openLesson(id: string): Promise<void> {
    if (!(await this.leave())) return;
    if (this.id !== LESSON_FILE + id) history.pushState(null, '', addressFor(LESSON_FILE + id));
    await this.openLessonFile(id);
  }

  /** The lesson as it was at first. */
  async restartLesson(): Promise<void> {
    const { id } = this;
    if (!this.lesson || id === null) return;
    const { lesson, progress: { finished } } = this.lesson;
    await this.save();
    const progress = { ...NEW_PROGRESS, finished };
    saveProgress(lesson, progress);
    this.show(lesson.workbook(), id, this.revision, progress);
    // The old sheet is still the saved one.
    this.savedChanges = -1;
    await this.save();
  }

  /** Goes on in the copy. */
  async copy(): Promise<void> {
    const { session } = this;
    if (!session) return;
    session.commitEdit();
    const workbook = parseWorkbook(serializeWorkbook(session.workbook));
    await this.create(workbook);
    this.session!.setTitle(`Copy of ${workbook.title}`);
  }

  async remove(id: string): Promise<void> {
    await removeFile(id);
    if (id !== this.id) return;
    this.id = null;
    this.savedChanges = this.session!.changes;
    history.replaceState(null, '', addressFor(null));
    this.show(createWorkbook(), null, 0);
  }

  /** Saves before leaving a workbook. When that fails, stays, so that nothing is lost. */
  private async leave(): Promise<boolean> {
    await this.save();
    if (!this.isDirty) return true;
    this.session!.say('This spreadsheet could not be saved, so it was left open. Download it before you go on.');
    return false;
  }
}
