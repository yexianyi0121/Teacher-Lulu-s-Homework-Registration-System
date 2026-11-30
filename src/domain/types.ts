// V2 数据模型（设计 04 §4.1，【必须】逐字照抄；两处放宽见注释）
// 与 V1 的差异：值/状态/过关/补交四维正交；等级 8 档（v2.5.9：新增 B-）；方案决定值域；多班级；积分账本。

import type { DigitKeyMode } from './digitKey';
import type { ThemeKey } from './theme';

// ---------- 取值 ----------
export type GradeLetter = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C' | 'D';

/** 折算百分。唯一准据，禁止在别处出现等级→百分的映射表（设计 §4.1 / ADR-13） */
export const GRADE_PERCENT: Record<GradeLetter, number> = {
  'A+': 100, 'A': 95, 'A-': 90,
  'B+': 85,  'B': 80,  'B-': 75,
  'C': 70,
  'D': 55,
};

export type CellValue =
  | { kind: 'grade'; grade: GradeLetter }
  | { kind: 'score'; score: number }   // 0..maxScore
  | { kind: 'text';  text: string }    // ≤ 12 字（显示截断见 Cell）
  | { kind: 'pass' };                  // 纯过关（无分值）

export type EntryStatus = 'normal' | 'missing' | 'leave';

export type Stamp = 'none' | 'corrected' | 'excellent';

export interface Makeup { at: number; note: string }   // note ≤ 30 字，可空串

export interface Entry {
  value: CellValue | null;
  stamp: Stamp;
  status: EntryStatus;          // 'missing' 时 value 必须为 null
  pass: boolean;                // 过关勾；check 方案下的主值，也可与 grade 共存
  makeup: Makeup | null;
  updatedAt: number;
}

export type Entries = Record<string, Entry>;   // 键 '1'..'120'

// ---------- 计分方案 ----------
export type SchemeKind = 'grade' | 'score' | 'check' | 'mixed' | 'text';

export interface ScoringScheme {
  kind: SchemeKind;
  maxScore: number | null;        // score/mixed 必填，10..1000，默认 100
  grades: GradeLetter[];          // grade/mixed 可用等级集，默认全 7 档
  allowCheck: boolean;            // 是否允许 √（仅混合/过关制）
  allowText: boolean;             // 是否允许自定义文字
  decimals: number;               // 0 | 1，分数小数位
  excellentRate: number;          // 0-1，默认 .90
  goodRate: number;               // 默认 .80
  passRate: number;               // 默认 .60
  // ---- v2.6.3 FR-72：过关规则随本表走（方案类型直接决定口径）----
  /** 等级制 / 混合制：哪些等级算过关（默认 ['A+','A']） */
  gradePass?: GradeLetter[];
  /** 分数制 / 混合制的分数口径：≥ 该档才算过关（默认 'pass' 即及格线） */
  scorePassTier?: ScorePassTier;
  /** 缺交是否算过关（默认 false） */
  missingPass?: boolean;
  /** 请假是否算过关（默认 false） */
  leavePass?: boolean;
  /** 听写「全对 / 错 0」自动算过关（默认 true） */
  dictationAutoPass?: boolean;
}

export type Tier = 'excellent' | 'good' | 'pass' | 'fail';

/** 分数口径的过关档（v2.6.3 FR-72.2）：达到该档及以上算过关 */
export type ScorePassTier = 'pass' | 'good' | 'excellent';

// ---------- 过关规则（V3 设计 06 §2.1 / §3.1） ----------
export type PassRuleKind = 'percent' | 'grade' | 'mixed';

export interface PassRule {
  kind: PassRuleKind;
  /** 仅 grade / mixed 生效；默认 ['A+','A'] */
  gradePass: GradeLetter[];
  /** 默认 true：听写「全对/错0」自动算过关 */
  dictationAutoPass: boolean;
  /** v2.6.2 FR-71.3：缺交是否算过关（默认 false；旧数据缺字段按 false 处理） */
  missingPass?: boolean;
  /** v2.6.2 FR-71.3：请假是否算过关（默认 false；旧数据缺字段按 false 处理） */
  leavePass?: boolean;
}

/** 汇总目标（取代 V2 的 posterMode，V3 设计 06 §3.6） */
export type PosterTarget =
  | { mode: 'single'; key: string }
  | { mode: 'daily' }
  | { mode: 'week'; weekStart: string };


// ---------- 模板 ----------
export type SheetTemplateId = 'homework' | 'dictation' | 'quality' | 'custom';

export interface SheetTemplate {
  id: SheetTemplateId;
  name: string;                  // 常规作业 / 听写默写 / 质量监测 / 自定义
  icon: string;                  // ✍️ / 📝 / 💯 / 🏷️
  showStatBar: boolean;          // quality=true
  showGraph: boolean;            // quality=true
  dictationQuickKeys: boolean;   // 错N 快捷
  defaultScheme: SchemeKind;
}

// ---------- 班级 ----------
export interface Student { no: number; name?: string }

export interface ClassDoc {
  id: string;                    // `cls_` + nanoid(8)
  name: string;                  // ≤ 20 字
  school: string;
  teacher: string;
  subject: string;
  students: Student[];           // length === count（INV-9）
  count: number;                 // 1..120
  createdAt: number;
}

// ---------- 记录 ----------
export interface RecordDoc {
  key: string;                   // `${classId}|${date}|${content}|${sheetId}`
  classId: string;
  date: string;                  // 'YYYY-MM-DD'
  content: string;
  sheetId: string;               // `sheet_` + id，或模板预设 id
  templateId: SheetTemplateId;
  scheme: ScoringScheme;         // ★ 方案快照：改方案不影响历史
  entries: Entries;
  /** 本表评价语（≤ 60 字，V3 FR-35；空串表示沿用默认） */
  comment?: string;
  /** 本表数字键语义覆盖（V4 FR-46.1；缺省 = 跟随 settings.digitKey，即 auto） */
  digitKey?: DigitKeyMode;
  createdAt: number;
  updatedAt: number;
}

export interface HistoryEntry extends RecordDoc {
  metrics: SessionMetrics;
  // 设计 §4.1 写作字面量 2；§4.6.5 要求旧历史可标记为 1，故放宽为 1 | 2
  metricsVersion: 1 | 2;
  savedAt: number;
}

export interface SessionMetrics {
  n: number; entered: number;
  excellent: number; good: number; pass: number; fail: number;
  missing: number; leave: number; madeUp: number; notSubmitted: number;
  avgPercent: number | null; avgScore: number | null;
  excellentRate: number | null; qualifiedRate: number | null;
  passCount: number;
  max: number | null; min: number | null;
}

export interface RosterGroups {
  honor: number[];        // 光荣榜（等级秩≥A，或分数 percent≥优秀线）
  needsFix: number[];     // 需更正（含子集 corrected）
  corrected: number[];    // needsFix 中已盖「已更正」的子集
  notSubmitted: number[]; // 空白 + 缺交（无补交）
  leave: number[];        // 请假
  passed: number[];       // pass=true（过关制）
  madeUp: number[];       // 有补交记录的人（可与 honor/needsFix 重叠）
}

// ---------- 积分 ----------
export interface PointRule {
  id: string;                     // `rule_` + n
  name: string;                   // ≤ 16 字
  source: 'auto' | 'manual';
  condition: RuleCondition;
  delta: number;                  // -10..+10，非 0
  freq: 'perEntry' | 'perDay' | 'perWeek' | 'once';
  enabled: boolean;
  builtin: boolean;               // 内置 8 条不可删除，只能停用/改分
  nameMatch?: string;             // 规则 4 的「内容含错题」补充条件
}

export type RuleCondition =
  | { kind: 'tierAtLeast'; tier: Tier }              // 本次登记 ≥ 某档
  | { kind: 'streak'; times: number; templateId: SheetTemplateId }  // 连续 N 次达标
  | { kind: 'status'; status: EntryStatus }
  | { kind: 'makeup' }                               // 触发一次补交
  | { kind: 'weeklyDone'; templateId: SheetTemplateId }
  | { kind: 'manual' };

export interface PointLedgerEntry {
  id: string;
  classId: string;
  studentNo: number;
  date: string;                   // 归属日期（= 登记日期）
  ruleId: string | null;
  delta: number;
  reason: string;                 // ≤ 24 字，展示用
  source: 'auto' | 'manual' | 'revert';
  dedupeKey: string;              // 见 §6.7.3
  revertedId?: string;
  createdAt: number;
}

// ---------- 设置 ----------
export interface Settings {
  secondsJump: boolean;
  showName: boolean;
  honorIncludesA: boolean;
  voiceEnabled: boolean;
  voiceAutoConfirmMs: number;     // 回显自动确认延时，默认 1500
  theme: ThemeKey;                // V4 FR-48：6 套背景主题，pink 默认（取代原明暗死字段）
  // ---- V3 新增 ----
  // v2.6.3 FR-72：全局过关规则已移除——过关规则改由每张表的方案（ScoringScheme）决定，
  // 老数据里的 settings.passRule 在载入 / 迁移时并入每条记录自己的 scheme。
  gradeEmoji: Record<GradeLetter, string>;
  showEmoji: boolean;
  defaultComment: string;         // 默认评价语，≤ 200 字
  showSchoolInPoster: boolean;    // 默认 false（替代原 Designed by）
  autoBackupDays: number;         // 0 = 关闭；默认 7（仅提醒）
  // ---- V4 新增（设计 09 ADR-28）----
  digitKey: DigitKeyMode;         // 数字键语义；'auto' 默认，新建表沿用（FR-46.1）
  posterFollowTheme: boolean;     // 海报是否跟随背景主题；默认 false（FR-48.3，发群要稳定白底）
  installHintDismissed: boolean;  // 移动端「添加到主屏幕」提示是否已关闭（FR-51.1）
  lastExportAt: string | null;    // 最近一次导出 ISO 时间；null = 从未导出（FR-51.2 七天提醒）
}

// ---------- 持久化根 ----------
export interface PersistedStateV2 {
  version: 2;
  activeClassId: string;
  classes: ClassDoc[];
  records: RecordDoc[];
  history: HistoryEntry[];
  pointRules: PointRule[];
  pointLedger: PointLedgerEntry[];
  settings: Settings;
  lastSavedAt: number;
}

/** V4 持久化根（设计 09 ADR-28；结构同 V3，settings 多 4 个字段） */
export interface PersistedStateV4 {
  /** 写入序号（FR-60）：多窗口互写保护靠它区分「磁盘这份是不是我写的」，同毫秒连写也能分辨 */
  saveSeq?: number;
  version: 4;
  activeClassId: string;
  classes: ClassDoc[];
  records: RecordDoc[];
  history: HistoryEntry[];
  pointRules: PointRule[];
  pointLedger: PointLedgerEntry[];
  settings: Settings;
  lastSavedAt: number;
}

/** V3 持久化根（设计 06 §2.1；history 保留 HistoryEntry 以保住指标快照） */
export interface PersistedStateV3 {
  version: 3;
  activeClassId: string;
  classes: ClassDoc[];
  records: RecordDoc[];
  history: HistoryEntry[];
  pointRules: PointRule[];
  pointLedger: PointLedgerEntry[];
  settings: Settings;
  lastSavedAt: number;
}

/** 单元格视觉色调（沿用 V1 语义，供 CSS 的 data-tone 使用） */
export type CellTone = 'green' | 'blue' | 'amber' | 'red' | 'gray' | 'empty';

/** V1 持久化结构（仅迁移用，不参与运行时） */
export interface V1CellValue {
  kind: string;
  grade?: string;
  score?: number;
  text?: string;
}

export interface V1Entry {
  value: V1CellValue | null;
  stamp: Stamp;
  updatedAt: number;
}

export interface V1Record {
  id: string;
  date: string;
  content: string;
  mode: 'homework' | 'quiz' | 'dictation';
  entries: Record<string, V1Entry>;
  createdAt: number;
  updatedAt: number;
}

export interface V1Metrics {
  entered: number; avg: number | null; excellent: number; good: number;
  pass: number; fail: number; excellentRate: number | null;
  corrected: number; notSubmitted: number; max: number | null; min: number | null;
}

export interface PersistedStateV1 {
  version: 1;
  classInfo: {
    id?: string; name: string; school: string; teacher: string; subject: string;
    students: Student[]; count: number;
  };
  drafts: Record<string, V1Record>;
  activeKey: string;
  history: Array<V1Record & { metrics: V1Metrics; savedAt: number }>;
  settings: {
    count: number; secondsJump: boolean; showName: boolean;
    excellentLine: number; passLine: number; honorIncludesA?: boolean;
  };
}
