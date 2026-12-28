import type { PosOrder } from '../types/erp';

const DB_NAME = 'madar_pos_offline_db';
const STORE_NAME = 'offline_orders';
const DB_VERSION = 1;

function openPosDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'localId' });
          store.createIndex('orgId', 'orgId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readPosOfflineQueueIdb(orgId: string): Promise<PosOrder[]> {
  const db = await openPosDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('orgId');
      const req = index.getAll(orgId);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as PosOrder[]) : [];
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function writePosOfflineQueueIdb(
  orgId: string,
  ordersForOrg: PosOrder[]
): Promise<boolean> {
  const db = await openPosDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('orgId');
      const req = index.getAllKeys(orgId);
      req.onsuccess = () => {
        const existingKeys = Array.isArray(req.result) ? req.result : [];
        for (const key of existingKeys) {
          store.delete(key);
        }
        for (const order of ordersForOrg) {
          store.put(order);
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Resolves any duplicate orderNumber conflicts between local offline queue
 * and already-synced cloud orders before dispatching to /api/erp/pos/sync.
 */
export function resolvePosOrderNumberConflicts(
  queue: PosOrder[],
  syncedOrders: PosOrder[]
): { resolved: PosOrder[]; conflictResolvedCount: number } {
  const used = new Set(syncedOrders.map((o) => o.orderNumber));
  let conflictResolvedCount = 0;

  const resolved = queue.map((ord, idx) => {
    if (!used.has(ord.orderNumber)) {
      used.add(ord.orderNumber);
      return ord;
    }
    conflictResolvedCount += 1;
    let suffix = 1;
    let candidate = `${ord.orderNumber}-R${suffix}`;
    while (used.has(candidate)) {
      suffix += 1;
      candidate = `${ord.orderNumber}-R${suffix + idx}`;
    }
    used.add(candidate);
    return {
      ...ord,
      orderNumber: candidate,
    };
  });

  return { resolved, conflictResolvedCount };
}
