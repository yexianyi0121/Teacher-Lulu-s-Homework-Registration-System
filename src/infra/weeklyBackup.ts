import type { PersistedStateV4 } from '../domain/types';
import { isoWeek } from '../domain/points';
import { addDaysISO, todayISO, weekStartOf } from '../domain/date';
import { getHandle, putWeeklyArchive, type WeeklyArchive } from './idb';

/**
 * 每周自动存档（v2.9.0）。
 *
 * 目的：不再依赖「历史记录最多 200 条」这一条链。每周保存一份**完整状态**
 * （班级、全部记录、历史、积分、设置），存进 IndexedDB，保留最近 12 周。
 * - 与主存储（localStorage）独立：主存写满/写坏不影响周存档；
 * - 与历史 200 条截断独立：周存档保存的是当时的完整快照；
 * - 同一周多次保存只保留最新一份。
 */
export async function archiveWeek(state: PersistedStateV4): Promise<WeeklyArchive | null> {
  const work = state.records.length + state.history.length + state.pointLedger.length;
  // 空库不覆盖已有周存档（防止启动异常把“空”写进档案）
  if (work === 0) return null;

  const today = todayISO();
  const week = isoWeek(today);
  const startDate = weekStartOf(today);
  const entry: WeeklyArchive = {
    week,
    startDate,
    endDate: addDaysISO(startDate, 6),
    at: Date.now(),
    payload: JSON.stringify(state),
    records: state.records.length,
    history: state.history.length,
    classes: state.classes.length,
  };
  await putWeeklyArchive(entry);
  // 若用户选过自动保存文件夹（Chrome/Edge 支持），顺手写一份文件；失败不影响周存档
  void saveWeeklyFileToFolder(state).catch(() => undefined);
  return entry;
}

export function currentWeek(): string {
  return isoWeek(todayISO());
}

/** 把本周完整备份写入用户选定文件夹；Safari 不支持时尝试本地服务 /save */
export async function saveWeeklyFileToFolder(state: PersistedStateV4): Promise<string | null> {
  const today = todayISO();
  const week = isoWeek(today);
  const envelope = {
    app: '学情登记管理系统',
    version: 4,
    exportedAt: new Date().toISOString(),
    state,
  };
  const content = JSON.stringify(envelope, null, 2);
  const filename = `学情周备份-${week}.json`;

  const mark = () => {
    try { localStorage.setItem('xq.weeklyFileWeek', week); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('xq-weekly-saved', { detail: week })); } catch { /* ignore */ }
  };

  // 1) Chrome / Edge：用户选过的文件夹
  try {
    const handle = (await getHandle('weeklyDir')) as
      | (FileSystemDirectoryHandle & {
          queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
          requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
        })
      | null;
    if (handle) {
      let perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (perm !== 'granted' && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const fh = await handle.getFileHandle(filename, { create: true });
        const writable = await fh.createWritable();
        await writable.write(content);
        await writable.close();
        mark();
        return `${handle.name}/${filename}`;
      }
    }
  } catch { /* 继续尝试本地服务 */ }

  // 2) macOS 本地服务（Mac启动（本地服务）.command）→ 写入「保存的登记表」
  try {
    const isLocalHttp =
      typeof location !== 'undefined'
      && location.protocol === 'http:'
      && ['127.0.0.1', 'localhost'].includes(location.hostname);
    if (isLocalHttp) {
      const res = await fetch('/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, content }),
      });
      if (res.ok) {
        mark();
        return `保存的登记表/${filename}`;
      }
    }
  } catch { /* ignore */ }

  return null;
}
