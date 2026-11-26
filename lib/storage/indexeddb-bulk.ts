/**
 * Client-Side IndexedDB Storage for PostNexa Bulk Upload Persistence
 *
 * Persists the entire 50-item batch state including:
 * - HTML5 File / Blob objects (supported natively by IndexedDB Structured Clone)
 * - Filename, size, mimeType
 * - Captions, schedule matrix dates, times
 * - Selected account IDs
 * - Upload progress, status, retry counts
 * - MediaAsset IDs and R2 URLs for completed items
 *
 * Ensures full resilience against accidental page reloads, tab crashes, or network drops.
 */

export interface PersistedBulkItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  caption: string;
  scheduledDate: string;
  scheduledTime: string;
  selectedAccountIds: string[];
  status: 'QUEUED' | 'UPLOADING' | 'RETRYING' | 'UPLOADED' | 'ERROR';
  progress: number;
  retryCount: number;
  mediaAssetId?: string;
  url?: string;
  errorMessage?: string;
  scheduleStatus?: 'IDLE' | 'SCHEDULING' | 'SCHEDULED' | 'FAILED';
  postId?: string;
  file?: File | Blob;
}

const DB_NAME = 'postnexa_bulk_upload_db';
const DB_VERSION = 1;
const STORE_NAME = 'bulk_items';
const METADATA_STORE = 'batch_metadata';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB is not supported in this environment'));
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(METADATA_STORE)) {
        db.createObjectStore(METADATA_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

/**
 * Save all bulk upload items to IndexedDB
 */
export async function saveBulkItemsToStorage(
  items: PersistedBulkItem[],
  metadata?: {
    batchId?: string;
    bulkMasterCaption?: string;
    startDate?: string;
    postsPerDay?: number;
    timezone?: string;
    scheduleGenerated?: boolean;
    selectedAccountIds?: string[];
    tiktokSettings?: any;
  }
): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;

  try {
    const db = await openDB();
    const tx = db.transaction([STORE_NAME, METADATA_STORE], 'readwrite');
    const itemStore = tx.objectStore(STORE_NAME);
    const metaStore = tx.objectStore(METADATA_STORE);

    // Clear existing and replace with current snapshot
    await new Promise<void>((res, rej) => {
      const clearReq = itemStore.clear();
      clearReq.onsuccess = () => res();
      clearReq.onerror = () => rej(clearReq.error);
    });

    for (const item of items) {
      itemStore.put(item);
    }

    if (metadata) {
      metaStore.put({ key: 'config', ...metadata, updatedAt: Date.now() });
    }

    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(new Error('Transaction aborted'));
    });
  } catch (err) {
    console.warn('[IndexedDB Save Warning]:', err);
  }
}

/**
 * Update a single item's state in IndexedDB (e.g., when uploaded or errored)
 */
export async function updateBulkItemInStorage(item: PersistedBulkItem): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;

  try {
    const db = await openDB();
    const tx = db.transaction([STORE_NAME], 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(item);

    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    console.warn('[IndexedDB Update Warning]:', err);
  }
}

/**
 * Load all saved bulk items and metadata from IndexedDB
 */
export async function loadBulkItemsFromStorage(): Promise<{
  items: PersistedBulkItem[];
  metadata?: {
    bulkMasterCaption?: string;
    startDate?: string;
    postsPerDay?: number;
    timezone?: string;
    scheduleGenerated?: boolean;
    selectedAccountIds?: string[];
    tiktokSettings?: any;
  };
} | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return null;

  try {
    const db = await openDB();
    const tx = db.transaction([STORE_NAME, METADATA_STORE], 'readonly');
    const itemStore = tx.objectStore(STORE_NAME);
    const metaStore = tx.objectStore(METADATA_STORE);

    const items: PersistedBulkItem[] = await new Promise((res, rej) => {
      const req = itemStore.getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });

    const metaRecord: any = await new Promise((res) => {
      const req = metaStore.get('config');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });

    if (items.length === 0 && !metaRecord) {
      return null;
    }

    return { items, metadata: metaRecord };
  } catch (err) {
    console.warn('[IndexedDB Load Warning]:', err);
    return null;
  }
}

/**
 * Clear the saved bulk items and metadata from IndexedDB after successful scheduling
 */
export async function clearBulkItemsStorage(): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;

  try {
    const db = await openDB();
    const tx = db.transaction([STORE_NAME, METADATA_STORE], 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.objectStore(METADATA_STORE).clear();

    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch (err) {
    console.warn('[IndexedDB Clear Warning]:', err);
  }
}
