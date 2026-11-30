import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, currentClass } from '../../store';
import { selectNames } from '../../store/selectors';
import { COMMENT_MAX, EMOJI_CHOICES, GRADE_ORDER, SUBJECTS, DEFAULT_GRADE_EMOJI } from '../../domain/constants';
import { THEMES } from '../../domain/theme';
import { APP_CONTACT_EMAIL, APP_CONTACT_MAILTO, APP_NAME, APP_REPO_URL, APP_AUTHOR, APP_VERSION } from '../../domain/appInfo';
import { formatDateCN, monthOf, stampForFile, todayISO } from '../../domain/date';
import { buildSheetTableBlocks, buildSheetTableCsv } from '../../domain/exporter';
import { downloadBlob, downloadCsv, downloadText, downloadXlsx, safeName } from '../../infra/download';
import { deleteHandle, getHandle, getHistoryArchives, getSnapshots, getVoiceLogs, getWeeklyArchives, putHandle, type WeeklyArchive } from '../../infra/idb';
import { archiveWeek, saveWeeklyFileToFolder } from '../../infra/weeklyBackup';
import { exportAllBlob, importAll, markBackupDone } from '../../infra/backup';
import { allowEmptyOverwriteOnce } from '../../infra/storage';
import { readHealth, type StorageHealth } from '../../infra/storageHealth';
import { Modal } from '../ui/Modal';
import { Pill, Toggle } from '../ui/controls';
import { hasEntries } from '../../store/initial';
import { SHEET_TEMPLATES } from '../../domain/constants';

export function SettingsModal() {
  const s = useStore();
  const cls = currentClass()!;
  const names = useStore(selectNames);
  const setModal = useStore((m) => m.setModal);

  const [countText, setCountText] = useState(String(cls.count));
  const [newClass, setNewClass] = useState('');
  const [countError, setCountError] = useState('');
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // v2.6.4 需求1：按登记表导出表格（打印 / 存档）。
  // 数据来源与「选择登记表」一致：当天的 records + history，同一张表以 records 为准。
  const [exportDate, setExportDate] = useState(todayISO());

  // v2.9.0 每周自动存档（IndexedDB，独立于 200 条历史上限）
  const [weekly, setWeekly] = useState<WeeklyArchive[]>([]);
  const [weeklyDir, setWeeklyDir] = useState('');
  const [archivedCount, setArchivedCount] = useState(0);
  const refreshWeekly = () => { void getWeeklyArchives().then(setWeekly); };
  useEffect(() => {
    refreshWeekly();
    void getHandle('weeklyDir').then((h) => setWeeklyDir((h as { name?: string } | null)?.name ?? ''));
    void getHistoryArchives().then((x) => setArchivedCount(x.length));
  }, []);

  const pickWeeklyDir = async () => {
    const w = window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> };
    if (!w.showDirectoryPicker) {
      s.showToast('当前浏览器不支持自动写文件夹（Safari），请用顶部「保存本周备份」', 'warn', 6000);
      return;
    }
    try {
      const h = await w.showDirectoryPicker();
      await putHandle('weeklyDir', h);
      setWeeklyDir(h.name);
      await archiveWeek(useStore.getState().exportState());
      const path = await saveWeeklyFileToFolder(useStore.getState().exportState());
      s.showToast(path ? `已自动保存到 ${path}` : '文件夹已设置；有登记后每周会自动写入', path ? 'ok' : 'warn', 6000);
      refreshWeekly();
    } catch { /* 用户取消 */ }
  };

  const clearWeeklyDir = async () => {
    await deleteHandle('weeklyDir');
    setWeeklyDir('');
    s.showToast('已取消自动保存文件夹', 'ok');
  };

  const archiveNow = async () => {
    const a = await archiveWeek(s.exportState());
    if (a) {
      refreshWeekly();
      s.showToast(`已保存本周存档（记录 ${a.records} / 历史 ${a.history}）`, 'ok');
    } else {
      s.showToast('当前还没有可存档的登记数据', 'warn');
    }
  };

  const exportWeekly = (a: WeeklyArchive) => {
    try {
      const st = JSON.parse(a.payload);
      downloadBlob(exportAllBlob(st), `学情周备份-${a.week}-${a.startDate}.json`);
      s.showToast('已导出该周完整备份（可用「导入恢复」导回）', 'ok');
    } catch {
      s.showToast('该周存档已损坏，无法导出', 'error');
    }
  };

  const restoreWeekly = (a: WeeklyArchive) => {
    s.openConfirm({
      title: `恢复 ${a.week} 的周存档？`,
      message: `将用 ${a.startDate} ~ ${a.endDate} 的完整存档替换当前数据（记录 ${a.records} 条 / 历史 ${a.history} 条）。\n\n恢复前会自动把当前数据留一份底。确定恢复吗？`,
      confirmText: '恢复该周存档',
      danger: true,
      onConfirm: () => {
        try {
          const st = JSON.parse(a.payload);
          try { localStorage.setItem(`xq.preimport.${Date.now()}`, JSON.stringify(useStore.getState().exportState())); } catch { /* ignore */ }
          useStore.getState().replaceState(st);
          useStore.getState().showToast(`已恢复到 ${a.week} 的存档`, 'ok', 6000);
        } catch {
          useStore.getState().showToast('该周存档已损坏，无法恢复', 'error');
        }
      },
    });
  };
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const daySheets = useMemo(() => {
    const byKey = new Map<string, { key: string; label: string; entered: number }>();
    for (const h of s.history) {
      if (h.classId !== cls.id || h.date !== exportDate || !hasEntries(h.entries)) continue;
      if (!byKey.has(h.key)) byKey.set(h.key, { key: h.key, label: '', entered: 0 });
    }
    for (const r of Object.values(s.records)) {
      if (r.classId !== cls.id || r.date !== exportDate || !hasEntries(r.entries)) continue;
      const entered = Object.values(r.entries).filter((e) => e.value !== null || e.pass || e.status !== 'normal').length;
      byKey.set(r.key, {
        key: r.key,
        label: `${SHEET_TEMPLATES[r.templateId].name}${r.content ? ` · ${r.content}` : ''}`,
        entered,
      });
    }
    return [...byKey.values()].map((x) => {
      const rec = s.records[x.key] ?? s.history.find((h) => h.key === x.key);
      const label = x.label || (rec
        ? `${SHEET_TEMPLATES[rec.templateId].name}${rec.content ? ` · ${rec.content}` : ''}`
        : x.key);
      return { ...x, label };
    });
  }, [s.history, s.records, cls.id, exportDate]);

  const pickedCount = daySheets.filter((x) => picked[x.key]).length;

  const pickedRecords = () =>
    daySheets
      .filter((x) => picked[x.key])
      .map((x) => s.records[x.key] ?? s.history.find((h) => h.key === x.key))
      .filter((r): r is NonNullable<typeof r> => !!r);

  const fileBase = (count: number) =>
    `${safeName(cls.name)}_${exportDate}_登记表${count > 1 ? `${count}张` : ''}`;

  /** v2.6.5 需求1：Excel 优先——列宽已给足，日期按文本写入，不会再出现 `#####` */
  const exportSheetsXlsx = () => {
    const records = pickedRecords();
    if (!records.length) {
      s.showToast('请先勾选要导出的登记表', 'warn');
      return;
    }
    const blocks = buildSheetTableBlocks({ className: cls.name, records, n: cls.count, names });
    downloadXlsx(
      blocks.map((b) => ({
        name: b.name,
        rows: b.rows,
        // A 标签/序号 · B 值/学号 · C 姓名 · D 登记值 · E 状态 · F 是否过关 · G 盖章
        widths: [12, 12, 14, 18, 10, 12, 10],
      })),
      `${fileBase(records.length)}.xlsx`,
    );
    const rows = records.reduce((sum, r) => sum + Object.keys(r.entries).length, 0);
    s.showToast(`已导出 ${records.length} 张表的 Excel（${rows} 条登记）`, 'ok');
  };

  const exportSheetsCsv = () => {
    const records = pickedRecords();
    if (!records.length) {
      s.showToast('请先勾选要导出的登记表', 'warn');
      return;
    }
    const csv = buildSheetTableCsv({ className: cls.name, records, n: cls.count, names });
    downloadCsv(csv, `${fileBase(records.length)}.csv`);
    const rows = records.reduce((sum, r) => sum + Object.keys(r.entries).length, 0);
    s.showToast(`已导出 ${records.length} 张表（${rows} 条登记）`, 'ok');
  };

  useEffect(() => setCountText(String(cls.count)), [cls.count]);

  useEffect(() => {
    void getSnapshots().then((snaps) => setHealth(readHealth(useStore.getState().exportState(), snaps.length)));
  }, []);

  const close = () => setModal(null);

  const commitCount = () => {
    const n = Number(countText);
    if (!Number.isInteger(n) || n < 1 || n > 120) {
      setCountError('请输入 1–120 的整数');
      return;
    }
    setCountError('');
    s.setCount(n);
  };

  const historyByMonth = new Map<string, typeof s.history>();
  for (const h of s.history) {
    const k = monthOf(h.date);
    const arr = historyByMonth.get(k) ?? [];
    arr.push(h);
    historyByMonth.set(k, arr);
  }

  return (
    <Modal
      title="设置"
      size="lg"
      onClose={close}
      footer={<Pill variant="save" onClick={close}>完成</Pill>}
    >
      <section className="settings-section">
        <div className="settings-title">班级信息</div>
        <div className="field">
          <label className="field-label" htmlFor="set-class">班级名</label>
          <input id="set-class" type="text" maxLength={20} value={cls.name}
            onChange={(e) => s.updateClassInfo({ name: e.target.value.slice(0, 20) })} />
        </div>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="set-school">学校名</label>
            <input id="set-school" type="text" maxLength={20} value={cls.school}
              placeholder="用于海报署名" onChange={(e) => s.updateClassInfo({ school: e.target.value.slice(0, 20) })} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="set-teacher">老师姓名</label>
            <input id="set-teacher" type="text" maxLength={20} value={cls.teacher}
              placeholder="用于海报署名" onChange={(e) => s.updateClassInfo({ teacher: e.target.value.slice(0, 20) })} />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="set-subject">学科</label>
            <select id="set-subject" value={cls.subject} onChange={(e) => s.updateClassInfo({ subject: e.target.value })}>
              {SUBJECTS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="set-count">学生人数（1–120）</label>
            <input
              id="set-count"
              type="number"
              min={1}
              max={120}
              value={countText}
              aria-label="学生人数（1–120）"
              onChange={(e) => setCountText(e.target.value)}
              onBlur={commitCount}
              onKeyDown={(e) => { if (e.key === 'Enter') commitCount(); }}
            />
            {countError ? <div className="field-error">{countError}</div> : null}
            <div className="field-hint">调小只会隐藏多出的学号，数据不删（INV-8）。</div>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">班级管理</div>
        <ul className="history-list">
          {s.classes.map((c) => (
            <li key={c.id}>
              <span>{c.name} · {c.count}人 {c.id === s.activeClassId ? '（当前）' : ''}</span>
              <span style={{ display: 'inline-flex', gap: 6 }}>
                <button type="button" className="btn-sm" onClick={() => s.switchClass(c.id)}>切换</button>
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() => {
                    const name = window.prompt('重命名班级', c.name);
                    if (name) s.renameClass(c.id, name);
                  }}
                >
                  重命名
                </button>
                <button
                  type="button"
                  className="btn-sm"
                  data-danger="1"
                  onClick={() =>
                    s.openConfirm({
                      title: '删除班级',
                      message: `删除「${c.name}」后，该班 ${s.history.filter((h) => h.classId === c.id).length} 条历史与积分不再展示（数据保留，可通过导出取回）。确定？`,
                      confirmText: '删除',
                      danger: true,
                      onConfirm: () => s.deleteClass(c.id),
                    })
                  }
                >
                  删除
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="settings-actions" style={{ marginTop: 8 }}>
          <input
            type="text"
            placeholder="新班级名，如：一年一班"
            value={newClass}
            maxLength={20}
            aria-label="新班级名"
            onChange={(e) => setNewClass(e.target.value)}
          />
          <Pill
            variant="ghost"
            onClick={() => {
              s.addClass(newClass);
              setNewClass('');
            }}
          >
            ＋ 新建班级
          </Pill>
        </div>
      </section>

      {/* v2.6.4 需求1：按登记表导出表格（打印 / 存档用），可勾选要导出的表 */}
      <section className="settings-section" data-section="export-sheets">
        <div className="settings-title">导出表格（按登记表）</div>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="set-export-date">日期</label>
            <input
              id="set-export-date"
              type="date"
              aria-label="导出日期"
              value={exportDate}
              onChange={(e) => {
                setExportDate(e.target.value || todayISO());
                setPicked({});
              }}
            />
          </div>
          <div className="field">
            <span className="field-label">已选</span>
            <div className="field-hint" style={{ paddingTop: 6 }}>
              {pickedCount ? `已选 ${pickedCount} 张表` : '还没勾选（默认不选）'}
            </div>
          </div>
        </div>

        {daySheets.length ? (
          <>
            <div className="sheet-pick-list">
              {daySheets.map((x) => (
                <label key={x.key} className="sheet-pick-row">
                  <input
                    type="checkbox"
                    checked={!!picked[x.key]}
                    aria-label={`导出 ${x.label}`}
                    onChange={(e) => setPicked((p) => ({ ...p, [x.key]: e.target.checked }))}
                  />
                  <span className="sheet-pick-label">{x.label}</span>
                  <span className="sheet-pick-meta">{x.entered} 人</span>
                </label>
              ))}
            </div>
            <div className="field-row" style={{ marginTop: 10 }}>
              <Pill variant="ghost" onClick={() => setPicked(Object.fromEntries(daySheets.map((x) => [x.key, true])))}>
                全选
              </Pill>
              <Pill variant="ghost" onClick={() => setPicked({})}>清空勾选</Pill>
              <Pill variant="save" onClick={exportSheetsXlsx}>📊 导出 Excel（.xlsx）</Pill>
              <Pill variant="ghost" onClick={exportSheetsCsv}>📄 导出 CSV</Pill>
            </div>
            <div className="field-hint">
              每张表一个工作表：班级 / 日期 / 登记表 / 作业内容 / 评价语 + 每生一行（学号 / 姓名 / 登记值 / 状态 / 是否过关 / 盖章）。
              <br />
              Excel（.xlsx）已按内容调好列宽、日期按文本写入，打开就是能直接打印的表格；CSV 留给需要导入其他系统的场景。
            </div>
          </>
        ) : (
          <div className="field-hint">这一天还没有已登记的表格，换个日期试试。</div>
        )}
      </section>

      <section className="settings-section" data-section="display">
        <div className="settings-title">显示</div>
        <div className="switch-row">
          <span>秒跳（提交后自动跳下一格）</span>
          <Toggle checked={s.settings.secondsJump} onChange={(v) => s.updateSettings({ secondsJump: v })} label="秒跳" />
        </div>
        <div className="switch-row">
          <span>网格显示姓名</span>
          <Toggle checked={s.settings.showName} onChange={(v) => s.updateSettings({ showName: v })} label="显示姓名" />
        </div>
        <div className="switch-row">
          <span>光荣榜含 A-（等级制）</span>
          <Toggle checked={s.settings.honorIncludesA} onChange={(v) => s.updateSettings({ honorIncludesA: v })} label="光荣榜含 A-" />
        </div>
        <div className="switch-row">
          <span>启用语音识别</span>
          <Toggle checked={s.settings.voiceEnabled} onChange={(v) => s.updateSettings({ voiceEnabled: v })} label="启用语音" />
        </div>
        <div className="switch-row">
          <span>等级旁显示表情</span>
          <Toggle checked={s.settings.showEmoji} onChange={(v) => s.updateSettings({ showEmoji: v })} label="显示表情" />
        </div>
        {s.settings.showEmoji ? (
          <div className="emoji-grid">
            {GRADE_ORDER.map((g) => (
              <label key={g} className="emoji-item">
                <span className="emoji-grade">{g}</span>
                <select
                  aria-label={`${g} 的表情`}
                  value={s.settings.gradeEmoji[g]}
                  onChange={(e) => s.updateSettings({
                    gradeEmoji: { ...s.settings.gradeEmoji, [g]: e.target.value },
                  })}
                >
                  {/* v2.3.1 用户意见 3：每个等级可单独不打表情（如只奖励高等级），
                      空串 → cellDisplay 输出 undefined → 格子不渲染表情（tone.ts 天然支持） */}
                  <option value="">不显示</option>
                  {EMOJI_CHOICES.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
            ))}
            <Pill variant="ghost" onClick={() => s.updateSettings({ gradeEmoji: { ...DEFAULT_GRADE_EMOJI } })}>
              恢复默认表情
            </Pill>
          </div>
        ) : null}
      </section>

      <section className="settings-section" data-section="appearance">
        <div className="settings-title">外观（背景主题）</div>
        <div className="theme-grid" role="radiogroup" aria-label="背景主题">
          {THEMES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={s.settings.theme === t.key}
              className="theme-card"
              data-theme-key={t.key}
              data-on={s.settings.theme === t.key ? '1' : undefined}
              onClick={() => s.updateSettings({ theme: t.key })}
            >
              <span className="theme-swatch" style={{ background: t.bg, borderColor: t.brand }} aria-hidden="true" />
              <span className="theme-name">{t.name}</span>
            </button>
          ))}
        </div>
        <div className="field-hint">
          切换立即生效，只换页面背景与主色；卡片与网格保持白底，发群的海报也不受影响（默认）。
        </div>
        <div className="switch-row">
          <span>海报也套用背景</span>
          <Toggle
            checked={s.settings.posterFollowTheme}
            onChange={(v) => s.updateSettings({ posterFollowTheme: v })}
            label="海报跟随主题"
          />
        </div>
        <div className="field-hint">
          默认关闭：海报保持白底 + 品牌粉，发家长群视觉稳定。打开后海报会跟随上面的主题。
        </div>
      </section>

      <section className="settings-section" data-section="poster">
        <div className="settings-title">海报</div>
        <div className="field">
          <label className="field-label" htmlFor="set-comment">默认评价语（≤200 字）</label>
          <textarea
            id="set-comment"
            rows={2}
            maxLength={COMMENT_MAX}
            value={s.settings.defaultComment}
            placeholder="新登记表默认带上的点评语，可逐表修改"
            onChange={(e) => s.updateSettings({ defaultComment: e.target.value.slice(0, COMMENT_MAX) })}
          />
        </div>
        <div className="switch-row">
          <span>海报页脚显示学校名</span>
          <Toggle
            checked={s.settings.showSchoolInPoster}
            onChange={(v) => s.updateSettings({ showSchoolInPoster: v })}
            label="显示学校名"
          />
        </div>
      </section>

      <section className="settings-section" data-section="data">
        <div className="settings-title">数据健康</div>
        {health ? (
          <ul className="health-list" data-testid="storage-health">
            <li>打开方式：{health.mode === 'file' ? '双击文件（file://）' : `网址（${health.origin}）`}</li>
            <li>存储键：{health.key}</li>
            <li>已用：{(health.bytes / 1024).toFixed(1)} KB</li>
            <li>最后保存：{health.lastSavedAt ? new Date(health.lastSavedAt).toLocaleString() : '尚未保存'}</li>
            <li>自动快照：{health.snapshotCount} 份</li>
            <li>记录 {health.records} 条 · 历史 {health.history} 条 · 班级 {health.classes} 个</li>
          </ul>
        ) : (
          <div className="field-hint">正在读取存储状态…</div>
        )}

        <div className="settings-actions">
          <Pill variant="ghost" onClick={() => {
            downloadBlob(exportAllBlob(s.exportState()), `学情备份-${stampForFile()}.json`);
            markBackupDone();
            s.markExported();      // FR-51.2：导出即重置 7 天未导出提醒
            s.showToast('已导出完整备份（含班级、登记、积分、设置）', 'ok');
          }}>
            📦 导出全部数据
          </Pill>
          <Pill variant="ghost" onClick={() => fileRef.current?.click()}>📥 导入恢复</Pill>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label="选择备份文件"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const text = await f.text();
              e.target.value = '';
              const parsed = importAll(text);
              if (!parsed.ok) {
                s.showToast(`导入失败：${parsed.reason}`, 'error');
                return;
              }
              const recs = parsed.state.records.length;
              const hist = parsed.state.history.length;
              s.openConfirm({
                title: '导入恢复',
                message: `备份含 ${recs} 条记录、${hist} 条历史。导入会合并到当前数据（同 key 保留较新的那份，导入前会自动留一份）。确定继续？`,
                confirmText: '合并导入',
                danger: true,
                onConfirm: () => {
                  try {
                    localStorage.setItem(`xq.preimport.${Date.now()}`, JSON.stringify(s.exportState()));
                  } catch {
                    // 空间不足时仍允许导入：至少还有导出的文件
                  }
                  s.mergeImport(parsed.state);
                  s.showToast('已合并导入数据（导入前的数据已留底）', 'ok');
                },
              });
            }}
          />
          <Pill variant="ghost" onClick={async () => {
            const text = JSON.stringify(health ?? {}, null, 2);
            try {
              await navigator.clipboard.writeText(text);
              s.showToast('诊断信息已复制', 'ok');
            } catch {
              s.showToast('当前浏览器不允许复制，请截图健康面板', 'warn');
            }
          }}>
            📋 复制诊断信息
          </Pill>
          <Pill variant="ghost" onClick={() => {
            const key = Object.keys(localStorage).filter((k) => k.startsWith('xq.preimport.')).sort().pop();
            if (!key) {
              s.showToast('没有可回退的导入记录', 'warn');
              return;
            }
            const raw = localStorage.getItem(key);
            if (!raw) return;
            const parsed = importAll(raw);
            if (!parsed.ok) {
              s.showToast('回退数据已损坏', 'error');
              return;
            }
            allowEmptyOverwriteOnce();
            s.replaceState(parsed.state);
            s.showToast('已回退到导入前的数据', 'ok');
          }}>
            ↩️ 回退到导入前
          </Pill>
          <Pill variant="ghost" onClick={async () => {
            const logs = await getVoiceLogs();
            if (!logs.length) {
              s.showToast('暂无语音纠错日志', 'warn');
              return;
            }
            const rows = [['时间', '原始', '解析结果', '已接受', '问题'], ...logs.map((l) => [
              new Date(l.at).toLocaleString(), l.raw, l.parsedJson, l.accepted ? '是' : '否', l.correctedTo,
            ])];
            const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
            downloadText(csv, `语音纠错日志-${stampForFile()}.csv`, 'text/csv;charset=utf-8');
          }}>
            🎤 导出语音日志
          </Pill>
          <Pill variant="ghost" onClick={() => s.openConfirm({
            title: '清空全部数据',
            message: '将删除全部登记、历史与积分，且不可撤销。建议先导出备份。',
            requireText: '清空',
            confirmText: '清空全部数据',
            danger: true,
            onConfirm: () => s.resetAll(),
          })}>
            🗑️ 清空全部数据
          </Pill>
        </div>

        <div className="field" style={{ marginTop: 8 }}>
          <label className="field-label" htmlFor="backup-days">备份提醒</label>
          <select
            id="backup-days"
            value={String(s.settings.autoBackupDays)}
            onChange={(e) => s.updateSettings({ autoBackupDays: Number(e.target.value) })}
          >
            <option value="0">关闭</option>
            <option value="7">每 7 天提醒一次</option>
            <option value="30">每 30 天提醒一次</option>
          </select>
          <div className="field-hint">只提醒，不会自动下载文件。</div>
        </div>
      </section>

      <section className="settings-section" data-section="weekly">
        <div className="settings-title">每周自动存档（本机，保留最近 12 周）</div>
        <div className="field-hint">
          每周自动保存一份<strong>完整数据</strong>（班级、全部登记表、历史、积分），与「历史记录 200 条」无关。
          主存写满、记录被误删或升级出问题时，可从这里恢复或导出文件。
        </div>
        <div className="settings-actions" style={{ marginTop: 8 }}>
          <Pill variant="ghost" onClick={() => { void archiveNow(); }}>立即存档本周</Pill>
          <Pill variant="ghost" onClick={() => { void pickWeeklyDir(); }}>选择自动保存文件夹</Pill>
          {weeklyDir ? <Pill variant="ghost" onClick={() => { void clearWeeklyDir(); }}>取消自动保存（{weeklyDir}）</Pill> : null}
        </div>
        <div className="field-hint">
          Chrome / Edge 可选一个文件夹，之后每周自动写入「学情周备份-周号.json」；
          Safari 不支持网页静默写文件夹，请用页面顶部的「保存本周备份」按钮。
        </div>
        <div className="field-hint">
          超过 200 条的旧历史：本机已归档 <strong>{archivedCount}</strong> 条（不会丢失）。
          {archivedCount > 0 ? (
            <button
              type="button"
              className="btn-sm"
              style={{ marginLeft: 6 }}
              onClick={() => {
                void getHistoryArchives().then((all) => {
                  const arr = all
                    .map((x) => { try { return JSON.parse(x.payload); } catch { return null; } })
                    .filter(Boolean);
                  downloadText(JSON.stringify(arr, null, 2), `学情历史归档-${todayISO()}.json`);
                  s.showToast('已导出历史归档 JSON', 'ok');
                });
              }}
            >
              导出历史归档
            </button>
          ) : null}
        </div>
        {weekly.length === 0 ? (
          <div className="field-hint">还没有周存档（本周有登记后会自动生成）。</div>
        ) : (
          <ul className="history-list">
            {weekly.map((a) => (
              <li key={a.week}>
                <span>
                  <strong>{a.week}</strong> · {a.startDate} ~ {a.endDate} · 记录 {a.records} / 历史 {a.history}
                </span>
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <button type="button" className="btn-sm" onClick={() => exportWeekly(a)}>导出</button>
                  <button type="button" className="btn-sm" data-danger="1" onClick={() => restoreWeekly(a)}>恢复</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="settings-section">
        <div className="settings-title">
          历史记录（列表显示最近 {s.history.length} 条；更早的自动归档，不会丢失）
        </div>
        {s.history.length === 0 ? (
          <div className="field-hint">暂无历史记录</div>
        ) : (
          <>
            <ul className="history-list">
              {s.history.slice(0, 30).map((h) => (
                <li key={h.key}>
                  <span>
                    {formatDateCN(h.date)} · {h.content || '未填写'} · 录入 {h.metrics.entered} 人
                    {h.metrics.avgScore === null ? '' : ` · 平均 ${h.metrics.avgScore}`}
                    {h.metricsVersion === 1 ? ' · 旧版数据' : ''}
                  </span>
                  <button
                    type="button"
                    className="btn-sm"
                    data-danger="1"
                    aria-label={`删除 ${formatDateCN(h.date)} 的记录`}
                    onClick={() => s.openConfirm({
                      title: '删除历史记录',
                      message: `确定删除「${formatDateCN(h.date)} · ${h.content || '未填写'}」这条历史记录？`,
                      danger: true,
                      onConfirm: () => s.deleteHistory(h.key),
                    })}
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
            <div className="settings-actions" style={{ marginTop: 8 }}>
              <Pill variant="ghost" onClick={() => {
                // D-11：历史记录是「本周汇总」「成长曲线」的唯一数据源，点一下就没是灾难。
                // 与「清空全部数据」对齐：要求手打「清空」，并说明会失去什么。
                const n = s.history.length;
                s.openConfirm({
                  title: '清空历史记录',
                  message:
                    `将删除全部 ${n} 条历史记录。\n\n`
                    + '· 当前正在录的这一条不会受影响；\n'
                    + '· 但「本周汇总」「成长曲线」「月度/学期导出」会随之变空；\n'
                    + '· 此操作不可撤销。\n\n'
                    + '建议先「📦 导出全部数据」留一份备份。',
                  confirmText: '确认清空',
                  danger: true,
                  requireText: '清空',
                  onConfirm: s.clearHistory,
                });
              }}>
                清空历史记录
              </Pill>
            </div>
          </>
        )}
      </section>

      {/* FR-52（v2.4.0）：设置新增「关于」——版本 / 作者 / 联系邮箱 / 开源地址。
          版本号镜像 package.json（appInfo.test.ts 断言同步）；链接均由用户主动点击打开 */}
      <section className="settings-section" data-section="about">
        <div className="settings-title">关于</div>
        <ul className="about-list">
          <li>
            <span className="about-label">系统</span>
            <span className="about-value">{APP_NAME}</span>
          </li>
          <li>
            <span className="about-label">版本</span>
            <span className="about-value" data-testid="about-version">v{APP_VERSION}</span>
          </li>
          <li>
            <span className="about-label">作者</span>
            <span className="about-value">
              <a href={APP_REPO_URL} target="_blank" rel="noopener noreferrer">{APP_AUTHOR}</a>
            </span>
          </li>
          <li>
            <span className="about-label">联系邮箱</span>
            <span className="about-value">
              <a href={APP_CONTACT_MAILTO}>{APP_CONTACT_EMAIL}</a>
            </span>
          </li>
          <li>
            <span className="about-label">开源地址</span>
            <span className="about-value about-repo">
              <a href={APP_REPO_URL} target="_blank" rel="noopener noreferrer">{APP_REPO_URL}</a>
            </span>
          </li>
        </ul>

        <div className="about-update">
          <a
            className="pill pill--primary about-update-link"
            href={`${APP_REPO_URL}/releases/latest`}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="about-update"
          >
            ⬆️ 一键更新（下载最新版）
          </a>
          <div className="field-hint" style={{ marginTop: 6 }}>
            当前 v{APP_VERSION}。按钮会打开 GitHub 的 Releases 页面下载最新版本；替换文件后照常双击启动即可。
            升级前建议先【导出全部数据】备份一次——更新不会动浏览器里的数据。
          </div>
        </div>

        <div className="field-hint">
          纯前端、纯本地：数据只存在这台设备的浏览器里，不上传任何服务器。有问题欢迎发邮件或到 GitHub 提 Issue。
        </div>
      </section>

      <div className="field-hint">
        当前班级学生：{cls.students.length === cls.count ? `${cls.count} 人` : '数据不一致，请检查'} ·
        姓名示例：{names[1] ?? '（未填写）'}
      </div>
    </Modal>
  );
}
