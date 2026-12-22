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

export const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (byte) => byte.toString(36).padStart(2, '0')).join('');

/** Newest first, without the sheets of lessons. */
export const listFiles = async (): Promise<FileInfo[]> => {
  const db = await database();
  const files = await result(db.transaction(FILES).objectStore(FILES).getAll() as IDBRequest<FileInfo[]>);
  return files.filter(({ id }) => !id.startsWith(LESSON_FILE)).sort((a, b) => b.updated - a.updated);
};

export const readFile = async (id: string): Promise<{ info: FileInfo; data: string } | null> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT]);
  const [info, data] = await Promise.all([
    result(transaction.objectStore(FILES).get(id) as IDBRequest<FileInfo | undefined>),
    result(transaction.objectStore(CONTENT).get(id) as IDBRequest<string | undefined>),
  ]);
  return info && data !== undefined ? { info, data } : null;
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

export const removeFile = async (id: string): Promise<void> => {
  const db = await database();
  const transaction = db.transaction([FILES, CONTENT], 'readwrite');
  transaction.objectStore(FILES).delete(id);
  transaction.objectStore(CONTENT).delete(id);
  await finished(transaction);
};
