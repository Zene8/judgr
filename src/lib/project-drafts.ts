function openDrafts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("judgr-project-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("projects");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function accessDraft<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDrafts();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("projects", mode);
      const request = operation(tx.objectStore("projects"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("Draft storage was interrupted."));
    });
  } finally {
    db.close();
  }
}

export function readProjectDraft<T>(key: string): Promise<T | undefined> {
  return accessDraft("readonly", (store) => store.get(key));
}

export function saveProjectDraft<T>(key: string, draft: T): Promise<IDBValidKey> {
  return accessDraft("readwrite", (store) => store.put(draft, key));
}

export function deleteProjectDraft(key: string): Promise<undefined> {
  return accessDraft("readwrite", (store) => store.delete(key));
}
