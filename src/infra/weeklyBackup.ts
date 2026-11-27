import type { PersistedStateV4 } from '../domain/types';
import { isoWeek } from '../domain/points';
import { addDaysISO, todayISO, weekStartOf } from '../domain/date';
import { putWeeklyArchive, type WeeklyArchive } from './idb';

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
  return entry;
}

export function currentWeek(): string {
  return isoWeek(todayISO());
}
