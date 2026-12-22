/** Workbooks kept in this browser, in IndexedDB. The list and the contents are apart, so the list opens fast. */

export interface FileInfo {
  id: string;
  title: string;
  created: number;
  updated: number;
  /** Goes up with every save, so two tabs cannot silently overwrite each other. */
  revision: number;
}

export class FileConflict extends Error {}

const FILES = 'files';
const CONTENT = 'content';

let opening: Promise<IDBDatabase> | null = null;

const database = (): Promise<IDBDatabase> => {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('nook-sheets', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(FILES, { keyPath: 'id' });
      request.result.createObjectStore(CONTENT);
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version of the page in another tab must be able to upgrade.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
};

const result = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });

/** The student's copy of a lesson is saved like any workbook, under an id that starts with this. */
export const LESSON_FILE = 'lesson-';

/** Where tabs tell each other what they saved. */
export const CHANNEL = 'nook-sheets';

/** The run that a lesson sheet was made from is kept beside its content. */
const runKey = (id: string): string => `run:${id}`;

export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (byte) => byte.toString(36).padStart(2, '0')).join('');

/** Newest first, without the sheets of lessons. */
export const listFiles = async (): Promise<FileInfo[]> => {
  const db = await database();
  const files = await result(db.transaction(FILES).objectStore(FILES).getAll() as IDBRequest<FileInfo[]>);
  return files.filter(({ id }) => !id.startsWith(LESSON_FILE)).sort((a, b) => b.updated - a.updated);
};

export const readFile = async (id: string): Promise<{ info: FileInfo; data: string; run: string | null } | null> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT]);
  const [info, data, run] = await Promise.all([
    result(transaction.objectStore(FILES).get(id) as IDBRequest<FileInfo | undefined>),
    result(transaction.objectStore(CONTENT).get(id) as IDBRequest<string | undefined>),
    result(transaction.objectStore(CONTENT).get(runKey(id)) as IDBRequest<string | undefined>),
  ]);
  return info && data !== undefined ? { info, data, run: run ?? null } : null;
};

/** Saves, and returns the new revision. Throws `FileConflict` when another tab saved since `revision`. */
export const writeFile = async (id: string, title: string, data: string, revision: number): Promise<number> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT], 'readwrite');
  const done = finished(transaction);
  const files = transaction.objectStore(FILES);
  const old = await result(files.get(id) as IDBRequest<FileInfo | undefined>);
  if (old && old.revision !== revision) {
    await done;
    throw new FileConflict();
  }
  const now = Date.now();
  const next = revision + 1;
  files.put({ id, title, created: old?.created ?? now, updated: now, revision: next } satisfies FileInfo);
  transaction.objectStore(CONTENT).put(data, id);
  await done;
  return next;
};

interface LessonReplacement {
  id: string;
  title: string;
  data: string;
  /** Turns the sheet that is replaced, and its run, into a workbook to keep; null when it is not worth keeping. */
  keep?: (data: string, run: string | null) => { title: string; data: string } | null;
  /** The new run, given the title that the old sheet was kept under. Without it, no run is left. */
  run?: (kept: string | null) => string;
}

/** Replaces the sheet of a lesson together with its run, whatever was saved before. Returns the new revision. */
export const replaceLesson = async ({ id, title, data, keep, run }: LessonReplacement): Promise<number> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT], 'readwrite');
  const done = finished(transaction);
  const [files, content] = [transaction.objectStore(FILES), transaction.objectStore(CONTENT)];
  const [old, oldData, oldRun] = await Promise.all([
    result(files.get(id) as IDBRequest<FileInfo | undefined>),
    result(content.get(id) as IDBRequest<string | undefined>),
    result(content.get(runKey(id)) as IDBRequest<string | undefined>),
  ]);
  const now = Date.now();
  const kept = (oldData !== undefined && keep?.(oldData, oldRun ?? null)) || null;
  if (kept) {
    const keptId = newId();
    files.put({ id: keptId, title: kept.title, created: now, updated: now, revision: 1 } satisfies FileInfo);
    content.put(kept.data, keptId);
  }
  const revision = (old?.revision ?? 0) + 1;
  files.put({ id, title, created: now, updated: now, revision } satisfies FileInfo);
  content.put(data, id);
  if (run) content.put(run(kept?.title ?? null), runKey(id));
  else content.delete(runKey(id));
  await done;
  return revision;
};

export const removeFile = async (id: string): Promise<void> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT], 'readwrite');
  transaction.objectStore(FILES).delete(id);
  transaction.objectStore(CONTENT).delete(id);
  transaction.objectStore(CONTENT).delete(runKey(id));
  await finished(transaction);
};
