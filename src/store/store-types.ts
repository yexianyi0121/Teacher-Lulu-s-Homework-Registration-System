import type {
  ClassDoc,
  Entries,
  Entry,
  EntryStatus,
  HistoryEntry,
  PointLedgerEntry,
  PointRule,
  RecordDoc,
  PosterTarget,
  ScoringScheme,
  Settings,
  SheetTemplateId,
  Stamp,
  Student,
} from '../domain/types';
import type { PersistedStateV4 } from '../domain/types';
import type { DigitKeyMode } from '../domain/digitKey';
import type { WeekPart } from '../domain/posterWeek';
import type { VoiceCommand, VoiceIssue } from '../domain/voice/parse';

export interface UndoPatch {
  label: string;
  recordKey: string;
  before: Entries;
  after: Entries;
  /** 动到积分时带上账本长度，撤销时截断回快照（§5.2） */
  pointsBefore?: number;
  focusBefore?: number | null;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmText?: string;
  requireText?: string;
  danger?: boolean;
  onConfirm: () => void;
  /** v2.6.3 问题三：点「取消」时的回调（例如把本表方案回滚到改动前） */
  onCancel?: () => void;
}

export type ToastTone = 'ok' | 'warn' | 'error';
export type ModalKind =
  | 'settings' | 'report' | 'poster' | 'import' | 'scheme' | 'makeup'
  | 'points' | 'export' | 'manual' | 'summary';

export interface PosterPage {
  url: string;
  blob: Blob;
}

export interface VoiceBanner {
  id: string;
  text: string;
  tone: 'ok' | 'warn';
  command?: VoiceCommand;
}

export interface AppState {
  // ---- 数据（持久化） ----
  classes: ClassDoc[];
  activeClassId: string;
  records: Record<string, RecordDoc>;
  history: HistoryEntry[];
  pointRules: PointRule[];
  pointLedger: PointLedgerEntry[];
  settings: Settings;

  // ---- 当前编辑位置 ----
  activeKey: string;
  draft: RecordDoc;

  // ---- UI（不持久化） ----
  focusedNo: number | null;
  selection: Set<number>;
  selectionAnchor: number | null;
  currentStamp: Exclude<Stamp, 'none'>;
  editing: { no: number; draft: string } | null;
  buffer: { no: number; text: string } | null;
  searchOpen: boolean;
  searchQuery: string;
  modal: ModalKind | null;
  /** 新建 / 修改表名弹窗（null = 关闭） */
  sheetDialog: { mode: 'create' | 'rename' } | null;
  confirmRequest: ConfirmRequest | null;
  toast: { id: number; text: string; tone: ToastTone } | null;
  posterUrl: string | null;
  posterBlob: Blob | null;
  /** 本周汇总分卷：单卷时长度 1 */
  posterPages: PosterPage[];
  posterLoading: boolean;
  posterTarget: PosterTarget;
  cellError: number | null;
  envMismatch: boolean;
  blockedOverwrite: boolean;
  /** 另一个窗口改过磁盘数据，本窗口已停止保存，等待用户选择 */
  saveConflict: boolean;
  weekParts: WeekPart[] | null;
  storageDegraded: boolean;
  /**
   * 存储写失败的**具体原因**（D-01：写满静默丢数据）。
   *   'quota'       —— 空间不足（QuotaExceededError），最常见：历史/快照/隔离副本越积越多
   *   'unavailable' —— 浏览器禁用了存储（隐私模式 / file:// 下的极端配置）
   * 为 null 表示当前写入正常。界面据此给不同的自救建议，且**不随「知道了」消失**。
   */
  storageErrorReason: 'quota' | 'unavailable' | null;
  readOnly: boolean;
  /** 只读原因（FR-54）：决定横幅文案与可用的救援入口；null = 非只读 */
  readOnlyReason: 'MIGRATE_FAILED' | 'UNKNOWN_STATE' | 'NEWER_VERSION' | 'BLOCKED_OVERWRITE' | null;
  lastSavedAt: number | null;
  pulsingNo: number | null;
  flashNo: number | null;
  chartsOpen: boolean;
  statsOpen: boolean;
  compareId: string | null;
  filterNotPassed: boolean;
  voiceListening: boolean;
  voiceInterim: string;
  voiceBanners: VoiceBanner[];

  undoStack: UndoPatch[];
  redoStack: UndoPatch[];

  // ---- actions ----
  setFocusedNo: (no: number | null) => void;
  moveFocus: (delta: number) => void;
  setSelection: (nos: Set<number>) => void;
  exitSelection: () => void;
  toggleSelectAll: () => void;
  setCurrentStamp: (stamp: Exclude<Stamp, 'none'>) => void;
  setEditing: (editing: { no: number; draft: string } | null) => void;
  setBuffer: (buffer: { no: number; text: string } | null) => void;
  setSearchOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setModal: (modal: ModalKind | null) => void;
  openSheetDialog: (mode: 'create' | 'rename') => void;
  closeSheetDialog: () => void;
  openConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;
  showToast: (text: string, tone?: 'ok' | 'warn' | 'error', ms?: number) => void;
  clearToast: () => void;
  setPoster: (url: string | null, blob?: Blob | null) => void;
  setPosterPages: (pages: PosterPage[]) => void;
  setPosterLoading: (loading: boolean) => void;
  setPosterTarget: (target: PosterTarget) => void;
  setCellError: (no: number | null) => void;
  setEnvMismatch: (v: boolean) => void;
  setBlockedOverwrite: (v: boolean) => void;
  setSaveConflict: (v: boolean) => void;
  setWeekParts: (parts: WeekPart[] | null) => void;
  setStorageDegraded: (v: boolean, reason?: 'quota' | 'unavailable' | null) => void;
  setReadOnly: (v: boolean, reason?: AppState['readOnlyReason']) => void;
  markSaved: (at: number) => void;
  setPulsingNo: (no: number | null) => void;
  setFlashNo: (no: number | null) => void;
  setChartsOpen: (open: boolean) => void;
  setStatsOpen: (open: boolean) => void;
  setCompareId: (id: string | null) => void;
  setFilterNotPassed: (v: boolean) => void;
  setVoiceListening: (v: boolean) => void;
  setVoiceInterim: (v: string) => void;
  pushVoiceBanner: (b: VoiceBanner) => void;
  removeVoiceBanner: (id: string) => void;
  clearVoiceBanners: () => void;

  // 录入
  commitValue: (no: number, value: Entry['value']) => void;
  commitText: (no: number, text: string) => void;
  clearCell: (no: number) => void;
  toggleStamp: (no: number) => void;
  batchStamp: (nos: number[]) => void;
  batchClear: (nos: number[]) => void;
  togglePass: (no: number) => void;
  setStatus: (no: number, status: EntryStatus) => void;
  setMakeup: (nos: number[], note: string) => void;
  clearMakeup: (nos: number[]) => void;

  // 登记表 / 记录
  switchTemplate: (templateId: SheetTemplateId) => void;
  switchSheet: (sheetId: string, templateId: SheetTemplateId) => void;
  setDate: (v: string) => void;
  setContent: (v: string) => void;
  switchRecord: (patch: { date?: string; content?: string; sheetId?: string; templateId?: SheetTemplateId }) => void;
  setScheme: (patch: Partial<ScoringScheme>) => void;
  setComment: (v: string) => void;
  /** v2.5.10 FR-66.2：按记录 key 写某张表的评价语（汇总图里逐表编辑） */
  setSheetComment: (key: string, v: string) => void;
  setDigitKey: (mode: DigitKeyMode) => void;
  /** v2.6.2 FR-71.2：删除一整张登记表（records + history 同清） */
  deleteRecord: (key: string) => void;
  /** v2.6.3 问题四：点「新建登记」才建表（内容非空由调用方保证） */
  newSheet: (content: string) => void;
  /** 原地修改当前表名（保留录入数据；重名则拒绝） */
  renameCurrentSheet: (name: string) => boolean;
  /** v2.6.3 问题三：方案改动确认后按新方案清理不再适用的已登记值，返回清空格数 */
  applySchemePrune: (prevScheme: ScoringScheme) => number;
  resetScheme: () => void;
  commitToHistory: () => void;
  clearCurrentRecord: () => void;
  applyVoiceCommands: (commands: VoiceCommand[]) => void;

  // 撤销
  pushUndo: (label: string, before: Entries, after: Entries, pointsBefore?: number, touchNo?: number) => void;
  undo: () => void;
  redo: () => void;

  // 班级 / 设置
  addClass: (name: string) => void;
  renameClass: (id: string, name: string) => void;
  deleteClass: (id: string) => void;
  switchClass: (id: string) => void;
  setCount: (n: number) => void;
  updateClassInfo: (patch: Partial<Pick<ClassDoc, 'name' | 'school' | 'teacher' | 'subject'>>) => void;
  importRoster: (students: Student[]) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  markExported: () => void;

  // 积分
  manualAward: (nos: number[], delta: number, reason: string, ruleId?: string | null) => void;
  revokePoint: (id: string) => void;
  setRules: (rules: PointRule[]) => void;
  removeRule: (id: string) => void;

  // 历史 / 存档
  deleteHistory: (key: string) => void;
  clearHistory: () => void;
  exportState: () => PersistedStateV4;
  replaceState: (next: PersistedStateV4) => void;
  /** 合并导入：records/history 按 key 合并，同 key 保留较新的那份 */
  mergeImport: (next: PersistedStateV4) => void;
  resetAll: () => void;
}

export type StoreSet = (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;
export type StoreGet = () => AppState;

export type { VoiceIssue };
