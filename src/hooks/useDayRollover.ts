import { useEffect } from 'react';
import { useStore } from '../store';
import { todayISO } from '../domain/date';
import { hasEntries } from '../store/initial';

/**
 * 跨天自动切到「今天」。
 *
 * `fromPersisted()` 只在页面打开时决定落在哪张表；如果老师把页面一直开着过夜，
 * 第二天看到的仍是昨天的表（日期、作业内容都不变）。这里每分钟 + 回到前台时检查一次：
 * 只要当前这张表**还没有任何录入**，就切到今天的空表（内容清空）。
 * 若老师正在回看一张旧的有数据的表，则不动它——避免打断批改/回看。
 */
export function useDayRollover() {
  useEffect(() => {
    // 打开页面时“今天”是哪天。只有跨过午夜（today 变了）才允许自动切，
    // 同一天内用户手动点回 11.30 补登记，绝不能把它跳回 12.1。
    let sessionDay = todayISO();

    const check = () => {
      const s = useStore.getState();
      if (s.readOnly) return;
      const today = todayISO();
      // 还在同一天：不做任何自动切换
      if (today === sessionDay) return;
      // 已经跨天：若当前就在今天，或这张表已有录入，则不再动
      if (!s.draft || s.draft.date === today) {
        sessionDay = today;
        return;
      }
      if (hasEntries(s.draft.entries) || s.buffer || s.editing) {
        sessionDay = today;
        return;
      }
      // 刚手动新建/切换过来的空表（5 分钟内操作过）也不要跳走
      if (Date.now() - (s.draft.updatedAt || 0) < 5 * 60 * 1000) {
        sessionDay = today;
        return;
      }
      s.switchRecord({ date: today, content: '' });
      sessionDay = today;
    };

    const timer = window.setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    const onFocus = () => check();

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
}
