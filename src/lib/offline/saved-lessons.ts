"use client";

export interface SavedLessonOffline {
  topicId: string;
  subjectId: string;
  subjectName: string;
  title: string;
  simpleExplanation: string;
  examAnswer: string;
  visualAid: {
    kind: "formula" | "example" | "diagram" | "none";
    label: string;
    content: string;
  };
  relatedPyq: {
    questionNumber: string;
    year: number | null;
    marks: number;
    questionText: string;
  } | null;
  sourceCitations: Array<{
    fileName: string;
    pageNumber: number;
    excerpt: string;
  }>;
  insufficientMaterial: boolean;
  savedAt: string;
}

const DB_NAME = "padhado_offline_v1";
const STORE_NAME = "saved_lessons";

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "topicId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLessonOffline(lesson: SavedLessonOffline): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(lesson);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback gracefully if IndexedDB is blocked in private mode
  }
}

export async function removeLessonOffline(topicId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(topicId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function listSavedLessonsOffline(
  subjectId?: string
): Promise<SavedLessonOffline[]> {
  try {
    const db = await openOfflineDb();
    const all = await new Promise<SavedLessonOffline[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SavedLessonOffline[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return subjectId ? all.filter((l) => l.subjectId === subjectId) : all;
  } catch {
    return [];
  }
}

/**
 * Clears all offline saved lessons in IndexedDB as well as any browser Cache Storage
 * entries that may hold user-specific pages or cached responses. Safe to call on
 * sign-out or permanent account deletion.
 */
export async function clearAllSavedLessonsOffline(): Promise<void> {
  if (typeof indexedDB !== "undefined") {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fallback gracefully if IndexedDB is blocked in private mode
    }
  }

  if (typeof caches !== "undefined") {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    } catch {
      // Fallback gracefully if Cache Storage is unavailable
    }
  }
}
