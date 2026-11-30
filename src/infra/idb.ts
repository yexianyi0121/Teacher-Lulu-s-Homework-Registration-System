/** 极简 IDB 封装（设计 04 §6.8.7 / §6.7.4，不引 idb 库） */

export interface Snapshot {
  id: string;
  at: number;
  payload: string;
}

export interface WeeklyArchive {
  /** ISO 周，如 2026-W48 */
  week: string;
  /** 周一 / 周日（YYYY-MM-DD） */
  startDate: string;
  endDate: string;
  at: number;
  payload: string;
  records: number;
  history: number;
  classes: number;
}

export interface VoiceLog {
  id: string;
  raw: string;
  normalized: string;
  parsedJson: string;
  accepted: boolean;
  correctedTo: string;
  at: number;
}

const DB_NAME = 'xq-backup';
const DB_VERSION = 5;
const STORE = 'snapshots';
const VOICE_STORE = 'voice_log';
const WEEK_STORE = 'weekly';
const HANDLE_STORE = 'handles';
const ARCHIVE_STORE = 'history_archive';
const KEEP = 5;
const VOICE_KEEP = 200;

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIdb()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(VOICE_STORE)) {
        db.createObjectStore(VOICE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(WEEK_STORE)) {
        db.createObjectStore(WEEK_STORE, { keyPath: 'week' });
      }
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(ARCHIVE_STORE)) {
        db.createObjectStore(ARCHIVE_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDB open failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB tx failed'));
  });
}

export async function putSnapshot(s: Snapshot): Promise<void> {
  if (!hasIdb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(s);
    await txDone(tx);
    db.close();
    await prune();
  } catch {
    // 备份是增强能力，失败不阻断主流程
  }
}

export async function getSnapshots(): Promise<Snapshot[]> {
  if (!hasIdb()) return [];
  try {
    const db = await openDb();
    const all = await new Promise<Snapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as Snapshot[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('IDB read failed'));
    });
    db.close();
    return all.sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export async function prune(): Promise<void> {
  if (!hasIdb()) return;
  try {
    const all = await getSnapshots();
    if (all.length <= KEEP) return;
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const item of all.slice(KEEP)) store.delete(item.id);
    await txDone(tx);
    db.close();
  } catch {
    // ignore
  }
}

/* ---------------- 语音纠错日志（可降级） ---------------- */

export async function putVoiceLog(entry: VoiceLog): Promise<void> {
  if (!hasIdb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(VOICE_STORE, 'readwrite');
    tx.objectStore(VOICE_STORE).put(entry);
    await txDone(tx);
    db.close();
  } catch {
    // 隐私模式下静默失败
  }
}

export async function getVoiceLogs(): Promise<VoiceLog[]> {
  if (!hasIdb()) return [];
  try {
    const db = await openDb();
    const all = await new Promise<VoiceLog[]>((resolve, reject) => {
      const tx = db.transaction(VOICE_STORE, 'readonly');
      const req = tx.objectStore(VOICE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as VoiceLog[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('IDB read failed'));
    });
    db.close();
    return all.sort((a, b) => b.at - a.at).slice(0, VOICE_KEEP);
  } catch {
    return [];
  }
}

/* ---------------- 每周自动存档（v2.9.0） ----------------
 * 与「历史记录 200 条」完全解耦：每周一份完整状态，保留最近 12 周。
 */
export const WEEKLY_KEEP = 12;

export async function putWeeklyArchive(entry: WeeklyArchive): Promise<void> {
  if (!hasIdb()) return;
  const db = await openDb();
  const tx = db.transaction(WEEK_STORE, 'readwrite');
  tx.objectStore(WEEK_STORE).put(entry);
  await txDone(tx);
  db.close();
  await pruneWeekly();
}

export async function getWeeklyArchives(): Promise<WeeklyArchive[]> {
  if (!hasIdb()) return [];
  try {
    const db = await openDb();
    const all = await new Promise<WeeklyArchive[]>((resolve, reject) => {
      const tx = db.transaction(WEEK_STORE, 'readonly');
      const req = tx.objectStore(WEEK_STORE).getAll();
      req.onsuccess = () => resolve((req.result as WeeklyArchive[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('IDB read failed'));
    });
    db.close();
    return all.sort((a, b) => b.week.localeCompare(a.week));
  } catch {
    return [];
  }
}

export async function getWeeklyArchive(week: string): Promise<WeeklyArchive | null> {
  const all = await getWeeklyArchives();
  return all.find((x) => x.week === week) ?? null;
}

export async function pruneWeekly(): Promise<void> {
  if (!hasIdb()) return;
  try {
    const all = await getWeeklyArchives();
    if (all.length <= WEEKLY_KEEP) return;
    const db = await openDb();
    const tx = db.transaction(WEEK_STORE, 'readwrite');
    const store = tx.objectStore(WEEK_STORE);
    for (const item of all.slice(WEEKLY_KEEP)) store.delete(item.week);
    await txDone(tx);
    db.close();
  } catch {
    /* ignore */
  }
}

/* ---------------- 自动保存文件夹句柄（File System Access，Chromium） ---------------- */
export async function putHandle(id: string, handle: unknown): Promise<void> {
  if (!hasIdb()) return;
  const db = await openDb();
  const tx = db.transaction(HANDLE_STORE, 'readwrite');
  tx.objectStore(HANDLE_STORE).put({ id, handle });
  await txDone(tx);
  db.close();
}

export async function getHandle(id: string): Promise<unknown | null> {
  if (!hasIdb()) return null;
  try {
    const db = await openDb();
    const val = await new Promise<unknown | null>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(id);
      req.onsuccess = () => resolve(req.result?.handle ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val;
  } catch {
    return null;
  }
}

export async function deleteHandle(id: string): Promise<void> {
  if (!hasIdb()) return;
  try {
    const db = await openDb();
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).delete(id);
    await txDone(tx);
    db.close();
  } catch { /* ignore */ }
}

/* ---------------- 超过 200 条的旧历史归档（v2.10.0） ----------------
 * 历史列表仍然只留 200 条保证流畅；被挤出的旧历史写进 IndexedDB，
 * 不丢数据，可在设置里导出。
 */
export interface ArchivedHistory {
  key: string;
  at: number;
  payload: string;
}

export async function archiveHistoryEntries(entries: Array<{ key: string; savedAt?: number }>): Promise<void> {
  if (!hasIdb() || !entries.length) return;
  try {
    const db = await openDb();
    const tx = db.transaction(ARCHIVE_STORE, 'readwrite');
    const store = tx.objectStore(ARCHIVE_STORE);
    for (const e of entries) {
      store.put({ key: e.key, at: Date.now(), payload: JSON.stringify(e) });
    }
    await txDone(tx);
    db.close();
  } catch { /* 归档失败不阻断主流程 */ }
}

export async function getHistoryArchives(): Promise<ArchivedHistory[]> {
  if (!hasIdb()) return [];
  try {
    const db = await openDb();
    const all = await new Promise<ArchivedHistory[]>((resolve, reject) => {
      const tx = db.transaction(ARCHIVE_STORE, 'readonly');
      const req = tx.objectStore(ARCHIVE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as ArchivedHistory[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return all.sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}
