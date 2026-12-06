import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllSavedLessonsOffline } from "@/lib/offline/saved-lessons";

describe("Offline data & cache clearing on sign-out / account deletion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("clears the IndexedDB saved_lessons store and deletes Cache Storage caches", async () => {
    const clearSpy = vi.fn();
    const closeSpy = vi.fn();
    const deleteCacheSpy = vi.fn().mockResolvedValue(true);

    const mockTx: Record<string, unknown> = {
      objectStore: vi.fn(() => ({
        clear: clearSpy,
      })),
      oncomplete: null,
      onerror: null,
    };

    const mockDb = {
      objectStoreNames: { contains: () => true },
      transaction: vi.fn(() => {
        queueMicrotask(() => {
          if (typeof mockTx.oncomplete === "function") {
            (mockTx.oncomplete as () => void)();
          }
        });
        return mockTx;
      }),
      close: closeSpy,
    };

    vi.stubGlobal("indexedDB", {
      open: vi.fn(() => {
        const req: Record<string, unknown> = {
          result: mockDb,
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
        };
        queueMicrotask(() => {
          if (typeof req.onsuccess === "function") {
            (req.onsuccess as () => void)();
          }
        });
        return req;
      }),
    });

    vi.stubGlobal("caches", {
      keys: vi.fn().mockResolvedValue(["padhado-shell-v1", "user-data-cache"]),
      delete: deleteCacheSpy,
    });

    await clearAllSavedLessonsOffline();

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(deleteCacheSpy).toHaveBeenCalledWith("padhado-shell-v1");
    expect(deleteCacheSpy).toHaveBeenCalledWith("user-data-cache");
  });
});
