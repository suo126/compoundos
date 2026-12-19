import {
  WORKOUT_SPLIT_TYPES,
  type FitnessDaily,
  type GetFitnessOverviewResponse,
  type CreateWorkoutLogResponse,
  type UpsertFitnessDailyResponse,
  type WorkoutLog,
  type WorkoutSplitType,
} from '@/types/compound';

// ============================================================================
// Extended Fitness Domain Contracts (compatible superset of src/types/compound.ts)
// ============================================================================

export interface ExerciseAttemptSnapshot {
  log_id: string;
  log_date: string;
  weight_kg: number;
  reps: number;
  sets: number;
  estimated_1rm: number;
  created_at: string;
}

export interface ExerciseHistorySummary {
  exercise_name: string;
  normalized_key: string;
  /** 最近一次记录（包含今日最新） */
  last: ExerciseAttemptSnapshot;
  /** 上一次非今日训练记录（如有） */
  previous_session: ExerciseAttemptSnapshot | null;
  /** 历史最佳成绩（按 Epley 估算 1RM 最高，平局取更大重量/更多次数） */
  best_pr: ExerciseAttemptSnapshot;
  /** 历史最大重量记录 */
  max_weight: ExerciseAttemptSnapshot;
  total_entries: number;
}

export interface BodyweightPoint {
  date: string;
  bodyweight_kg: number;
}

export interface RecentSplitDay {
  date: string;
  split_type: WorkoutSplitType | null;
  logs_count: number;
  /** 当日实际总组数（sum(sets)），与今日训练记录保持一致 */
  sets_count?: number;
  has_pr: boolean;
  protein_taken: boolean;
  creatine_taken: boolean;
  bodyweight_kg: number | null;
}

export interface FitnessOverviewData extends GetFitnessOverviewResponse {
  exerciseHistoryMap: Record<string, ExerciseHistorySummary>;
  bodyweight_trend_30d: BodyweightPoint[];
  recent_splits_7d: RecentSplitDay[];
  latest_bodyweight_kg: number | null;
  bodyweight_delta_30d: number | null;
  configured?: boolean;
  warning?: string;
}

export interface CreateWorkoutLogExtendedResponse extends CreateWorkoutLogResponse {
  estimated_1rm: number;
  previous_best_1rm: number | null;
  previous_max_weight: number | null;
}

export interface UpsertFitnessDailyExtendedResponse extends UpsertFitnessDailyResponse {
  supplement_bonus_awarded?: boolean;
}

// ============================================================================
// Workout Split Metadata & 50-Exercise Encyclopedia Library
// ============================================================================

export type SplitPresetScheme = 'bro4' | 'ppl';

export type ExerciseMuscleGroup =
  | 'chest'
  | 'back'
  | 'legs'
  | 'shoulders'
  | 'arms'
  | 'core';

export type RepRangeStyle = 'heavy' | 'hypertrophy' | 'pump';

export interface ExerciseSpec {
  name: string;
  muscleGroup: ExerciseMuscleGroup;
  splits: readonly WorkoutSplitType[];
  primaryMuscle: string;
  secondaryMuscles: string;
  repStyle: RepRangeStyle;
  repRange: string;
  restSeconds: 60 | 90 | 120 | 180;
  cue: string;
}

export const EXERCISE_MUSCLE_GROUP_ORDER: readonly ExerciseMuscleGroup[] = [
  'chest',
  'back',
  'legs',
  'shoulders',
  'arms',
  'core',
] as const;

export const EXERCISE_MUSCLE_GROUP_META: Record<
  ExerciseMuscleGroup,
  { id: ExerciseMuscleGroup; label: string }
> = {
  chest: { id: 'chest', label: '胸' },
  back: { id: 'back', label: '背' },
  legs: { id: 'legs', label: '腿臀' },
  shoulders: { id: 'shoulders', label: '肩' },
  arms: { id: 'arms', label: '臂' },
  core: { id: 'core', label: '核心' },
};

export const REP_STYLE_META: Record<
  RepRangeStyle,
  { id: RepRangeStyle; label: string; badgeClass: string }
> = {
  heavy: {
    id: 'heavy',
    label: '大重量低次',
    badgeClass: 'border-[#d99b43]/40 bg-[#d99b43]/14 text-[#f7dca8]',
  },
  hypertrophy: {
    id: 'hypertrophy',
    label: '中等增肌',
    badgeClass: 'border-white/[0.12] bg-white/[0.06] text-[#d4d8e1]',
  },
  pump: {
    id: 'pump',
    label: '小重量多次',
    badgeClass: 'border-[#34d399]/30 bg-[#34d399]/10 text-[#a7f3d0]',
  },
};

export const EXERCISE_LIBRARY: readonly ExerciseSpec[] = [
  // -------------------- 胸 Chest (8) --------------------
  {
    name: '平板卧推',
    muscleGroup: 'chest',
    splits: ['chest', 'push', 'full'],
    primaryMuscle: '胸大肌中束',
    secondaryMuscles: '肱三头肌 / 三角肌前束',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '沉肩收紧肩胛骨，杠铃落至下胸线，脚蹬地稳控推起',
  },
  {
    name: '上斜哑铃卧推',
    muscleGroup: 'chest',
    splits: ['chest', 'push'],
    primaryMuscle: '胸大肌上束',
    secondaryMuscles: '三角肌前束 / 肱三头肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '凳角调至 30°，手肘内收约 45°，下放充分拉伸上胸',
  },
  {
    name: '双杠臂屈伸',
    muscleGroup: 'chest',
    splits: ['chest', 'push', 'shoulders_arms'],
    primaryMuscle: '胸大肌下束 / 肱三头肌',
    secondaryMuscles: '三角肌前束',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '躯干微前倾、肩带压稳，下至大臂与地面平行再推起',
  },
  {
    name: '器械夹胸',
    muscleGroup: 'chest',
    splits: ['chest', 'push'],
    primaryMuscle: '胸大肌内侧 / 中束',
    secondaryMuscles: '三角肌前束',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '微屈肘固定角度，用大臂向中线合拢并在顶峰停顿 1 秒',
  },
  {
    name: '龙门架绳索夹胸',
    muscleGroup: 'chest',
    splits: ['chest', 'push'],
    primaryMuscle: '胸大肌中下束',
    secondaryMuscles: '三角肌前束 / 核心',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '前倾弓步稳住躯干，全程保持张力，回放慢控不甩肩',
  },
  {
    name: '上斜杠铃卧推',
    muscleGroup: 'chest',
    splits: ['chest', 'push'],
    primaryMuscle: '胸大肌上束',
    secondaryMuscles: '三角肌前束 / 肱三头肌',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '落点在锁骨下方 3–5cm，手腕中立垂直小臂发力',
  },
  {
    name: '平板哑铃卧推',
    muscleGroup: 'chest',
    splits: ['chest', 'push', 'full'],
    primaryMuscle: '胸大肌中束',
    secondaryMuscles: '肱三头肌 / 前锯肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '底部哑铃略低于胸面感受拉伸，推起时呈微弧线靠拢',
  },
  {
    name: '史密斯上斜卧推',
    muscleGroup: 'chest',
    splits: ['chest', 'push'],
    primaryMuscle: '胸大肌上束',
    secondaryMuscles: '三角肌前束 / 肱三头肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '固定轨迹专注胸肌收缩，离心 2–3 秒控制下放至上胸',
  },

  // -------------------- 背 Back (9) --------------------
  {
    name: '高位下拉',
    muscleGroup: 'back',
    splits: ['back', 'pull'],
    primaryMuscle: '背阔肌',
    secondaryMuscles: '肱二头肌 / 菱形肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '先沉肩启动再手肘向下压至锁骨，避免身体大幅后仰借力',
  },
  {
    name: '引体向上',
    muscleGroup: 'back',
    splits: ['back', 'pull', 'full'],
    primaryMuscle: '背阔肌 / 大圆肌',
    secondaryMuscles: '肱二头肌 / 斜方肌下束',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '挺胸面向单杠，肘部向躯干两侧夹紧，全程不摆腿借力',
  },
  {
    name: '杠铃划船',
    muscleGroup: 'back',
    splits: ['back', 'pull', 'full'],
    primaryMuscle: '中背部 / 背阔肌',
    secondaryMuscles: '竖脊肌 / 三角肌后束 / 肱二头肌',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '髋铰链俯身约 45° 保持脊柱中立，杠铃贴大腿拉向肚脐',
  },
  {
    name: '坐姿器械划船',
    muscleGroup: 'back',
    splits: ['back', 'pull'],
    primaryMuscle: '菱形肌 / 斜方肌中束',
    secondaryMuscles: '背阔肌 / 肱二头肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '胸贴靠垫稳住躯干，后拉时夹紧肩胛骨并在末端停顿 1 秒',
  },
  {
    name: '直臂下压',
    muscleGroup: 'back',
    splits: ['back', 'pull'],
    primaryMuscle: '背阔肌孤立',
    secondaryMuscles: '肱三头肌长头 / 核心',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '微屈肘锁定角度，用背阔肌带动手臂压向大腿前侧',
  },
  {
    name: '单臂哑铃划船',
    muscleGroup: 'back',
    splits: ['back', 'pull'],
    primaryMuscle: '背阔肌下沿',
    secondaryMuscles: '核心抗旋 / 肱二头肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '肘贴躯干向髋部画弧拉起，避免耸肩或躯干明显旋转',
  },
  {
    name: 'T杠划船',
    muscleGroup: 'back',
    splits: ['back', 'pull'],
    primaryMuscle: '中背厚度 / 斜方肌中下束',
    secondaryMuscles: '背阔肌 / 竖脊肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '沉肩挺胸收腹，向胸骨下沿拉起并充分挤压背部中缝',
  },
  {
    name: '传统硬拉',
    muscleGroup: 'back',
    splits: ['back', 'pull', 'legs', 'full'],
    primaryMuscle: '竖脊肌 / 臀大肌 / 腘绳肌',
    secondaryMuscles: '背阔肌 / 斜方肌 / 前臂',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '杠铃贴胫骨，拉前绷紧背阔肌消除杠铃间隙，伸髋锁顶不超伸',
  },
  {
    name: '山羊挺身',
    muscleGroup: 'back',
    splits: ['back', 'legs', 'pull'],
    primaryMuscle: '竖脊肌 / 臀大肌',
    secondaryMuscles: '腘绳肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '靠垫低于髋折痕，卷腹屈髋下放、夹臀挺起至身体呈直线',
  },

  // -------------------- 腿臀 Legs & Glutes (10) --------------------
  {
    name: '杠铃深蹲',
    muscleGroup: 'legs',
    splits: ['legs', 'full'],
    primaryMuscle: '股四头肌 / 臀大肌',
    secondaryMuscles: '核心 / 腘绳肌 / 内收肌',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '吸气撑紧腹压，膝盖沿脚尖方向稳定下蹲至髋低于膝',
  },
  {
    name: '罗马尼亚硬拉',
    muscleGroup: 'legs',
    splits: ['legs', 'pull', 'full'],
    primaryMuscle: '腘绳肌 / 臀大肌',
    secondaryMuscles: '竖脊肌 / 前臂',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '微屈膝锁定角度，主动向后推髋贴腿下放至腘绳肌紧绷',
  },
  {
    name: '哈克深蹲',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '股四头肌',
    secondaryMuscles: '臀大肌 / 小腿稳定肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '腰背紧贴靠板不离垫，脚位偏下控制全幅度屈膝蹲底',
  },
  {
    name: '倒蹬腿举',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '股四头肌 / 臀大肌',
    secondaryMuscles: '腘绳肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '下放至下背即将离开靠垫前停住，蹬起顶峰不完全锁死膝盖',
  },
  {
    name: '坐姿腿屈伸',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '股四头肌孤立',
    secondaryMuscles: '股直肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '膝关节对齐转轴，踢起至顶峰收缩 1 秒，慢放保持持续张力',
  },
  {
    name: '俯卧腿弯举',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '腘绳肌',
    secondaryMuscles: '腓肠肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '髋部紧压垫面不撅臀，勾腿时呼气顶峰停顿、离心慢放',
  },
  {
    name: '保加利亚分腿蹲',
    muscleGroup: 'legs',
    splits: ['legs', 'full'],
    primaryMuscle: '臀大肌 / 股四头肌',
    secondaryMuscles: '臀中肌 / 核心稳定',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '重心 80% 压在前脚全掌，躯干微前倾垂直下蹲防膝内扣',
  },
  {
    name: '杠铃臀推',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '臀大肌',
    secondaryMuscles: '腘绳肌 / 核心',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '顶峰保持小腿垂直地面、骨盆微后倾挤压臀部，避免顶腰',
  },
  {
    name: '哑铃箭步蹲',
    muscleGroup: 'legs',
    splits: ['legs', 'full'],
    primaryMuscle: '股四头肌 / 臀大肌',
    secondaryMuscles: '腘绳肌 / 髋稳定肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '迈步稳控重心，后膝轻触地面前发力蹬起，躯干保持挺直',
  },
  {
    name: '站姿提踵',
    muscleGroup: 'legs',
    splits: ['legs'],
    primaryMuscle: '腓肠肌 / 比目鱼肌',
    secondaryMuscles: '足踝稳定肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '底部充分拉长跟腱停顿 1 秒，踮至最高点挤压小腿不弹震',
  },

  // -------------------- 肩 Shoulders (8) --------------------
  {
    name: '坐姿哑铃推举',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'push', 'full'],
    primaryMuscle: '三角肌前束 / 中束',
    secondaryMuscles: '肱三头肌 / 上胸',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 120,
    cue: '椅背约 80°，手肘略向前收于肩胛平面，核心收紧不顶腰',
  },
  {
    name: '哑铃侧平举',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '三角肌中束',
    secondaryMuscles: '斜方肌上束',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '微屈肘、肩沉下，肘领先向两侧略前约 30° 抬至肩高停顿 1 秒',
  },
  {
    name: 'Y字侧平举',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '三角肌中束 / 下斜方肌',
    secondaryMuscles: '冈上肌 / 前锯肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '手臂沿斜前 30–45° Y 字轨迹抬起，沉肩不耸肩，顶峰微停顿',
  },
  {
    name: '绳索面拉',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'pull', 'back'],
    primaryMuscle: '三角肌后束 / 菱形肌',
    secondaryMuscles: '冈下肌 / 肩外旋肌群',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '绳索拉向眉心两侧并顺势外旋双拳，顶峰展胸挤压后束',
  },
  {
    name: '站姿推举',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'push', 'full'],
    primaryMuscle: '三角肌前中束',
    secondaryMuscles: '肱三头肌 / 核心 / 上胸',
    repStyle: 'heavy',
    repRange: '4–6',
    restSeconds: 180,
    cue: '夹臀锁核心，杠铃贴面直上推过头顶后微微探头锁定',
  },
  {
    name: '绳索单臂侧平举',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '三角肌中束',
    secondaryMuscles: '核心抗侧屈',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '滑轮调至腕高或髋高，单臂向斜外侧拉起全程保持中束张力',
  },
  {
    name: '反向蝴蝶机夹胸',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '三角肌后束',
    secondaryMuscles: '菱形肌 / 斜方肌中束',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '胸贴靠垫沉肩微屈肘，向外后方画弧推展而非单纯向后夹背',
  },
  {
    name: '哑铃俯身飞鸟',
    muscleGroup: 'shoulders',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '三角肌后束',
    secondaryMuscles: '菱形肌 / 竖脊肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '俯身稳定躯干，手肘微屈向两侧斜外上方抬起，忌借力甩动',
  },

  // -------------------- 臂 Arms (9) --------------------
  {
    name: '绳索V把上推',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '肱三头肌外侧 / 内侧头',
    secondaryMuscles: '三角肌前束 / 核心稳定',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '大臂贴稳躯干或固定前倾角度，专注伸肘发力，回放慢控不借惯性',
  },
  {
    name: '绳索颈后臂屈伸',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '肱三头肌长头',
    secondaryMuscles: '核心稳定',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '背对龙门架大臂贴耳固定，底部充分拉长三头长头再完全伸肘',
  },
  {
    name: '绳索下压',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '肱三头肌外侧头',
    secondaryMuscles: '肘肌 / 核心',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '肘部紧锁在体侧不动，下压至底端微微向外掰开绳索挤压',
  },
  {
    name: '杠铃弯举',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '肱二头肌',
    secondaryMuscles: '肱肌 / 前臂屈肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '大臂贴体侧不前摆，手腕中立弯举至锁骨前慢放 2 秒',
  },
  {
    name: '哑铃交替弯举',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '肱二头肌',
    secondaryMuscles: '前臂旋后肌 / 肱肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 60,
    cue: '上举同时掌心外旋（小指略高）强化二头肌峰收缩',
  },
  {
    name: '锤式弯举',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '肱肌 / 肱桡肌',
    secondaryMuscles: '肱二头肌长头',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 60,
    cue: '对握保持大拇指朝上，肘固定在体侧稳步上举增厚上臂与前臂',
  },
  {
    name: '上斜哑铃弯举',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '肱二头肌长头',
    secondaryMuscles: '肱肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 60,
    cue: '靠背 45° 让大臂垂于躯干后侧，底部充分拉长二头长头不前移肘部',
  },
  {
    name: '牧师凳弯举',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'pull'],
    primaryMuscle: '肱二头肌短头',
    secondaryMuscles: '肱肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 60,
    cue: '腋窝紧贴斜板消除借力，底部留微屈防过度拉扯肘关节',
  },
  {
    name: '仰卧杠铃臂屈伸',
    muscleGroup: 'arms',
    splits: ['shoulders_arms', 'push'],
    primaryMuscle: '肱三头肌长头 / 外侧头',
    secondaryMuscles: '前臂稳定肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '大臂微向头顶后倾保持持续张力，曲杠下放至额后慢控推起',
  },

  // -------------------- 核心 Core (6) --------------------
  {
    name: '悬垂举腿',
    muscleGroup: 'core',
    splits: ['full', 'legs', 'back'],
    primaryMuscle: '腹直肌下束',
    secondaryMuscles: '髂腰肌 / 前臂握力',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '卷起骨盆让耻骨靠近胸骨，下放慢控不靠身体晃动借力',
  },
  {
    name: '绳索卷腹',
    muscleGroup: 'core',
    splits: ['full', 'chest', 'shoulders_arms'],
    primaryMuscle: '腹直肌',
    secondaryMuscles: '腹斜肌',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '跪姿锁定髋部不动，用胸廓向下卷向骨盆而非坐臀下压',
  },
  {
    name: '健腹轮滚动',
    muscleGroup: 'core',
    splits: ['full', 'chest', 'back'],
    primaryMuscle: '腹直肌 / 腹横肌',
    secondaryMuscles: '背阔肌 / 肱三头肌',
    repStyle: 'hypertrophy',
    repRange: '8–12',
    restSeconds: 90,
    cue: '全程微拱上背、骨盆后倾夹臀，严防塌腰代偿',
  },
  {
    name: '平板支撑',
    muscleGroup: 'core',
    splits: ['full'],
    primaryMuscle: '腹横肌 / 腹直肌',
    secondaryMuscles: '竖脊肌 / 臀部 / 前锯肌',
    repStyle: 'pump',
    repRange: '45–90s',
    restSeconds: 60,
    cue: '头肩髋踝成一直线，手肘轻向脚尖发力对抗，均匀呼吸不憋气',
  },
  {
    name: '龙门架伐木转体',
    muscleGroup: 'core',
    splits: ['full', 'back'],
    primaryMuscle: '腹内外斜肌',
    secondaryMuscles: '髋部稳定肌 / 肩带',
    repStyle: 'pump',
    repRange: '12–20',
    restSeconds: 60,
    cue: '双臂伸直由核心驱动胸椎旋转，下盘稳定防腰椎扭伤',
  },
  {
    name: '农夫行走',
    muscleGroup: 'core',
    splits: ['full', 'legs', 'back'],
    primaryMuscle: '核心抗侧屈 / 斜方肌',
    secondaryMuscles: '前臂握力 / 臀中肌',
    repStyle: 'heavy',
    repRange: '30–40m',
    restSeconds: 90,
    cue: '沉肩挺胸目视前方，小步快走稳住骨盆不左右晃动',
  },
] as const;

const EXERCISE_SPEC_INDEX: Record<string, ExerciseSpec> = (() => {
  const map: Record<string, ExerciseSpec> = {};
  for (const spec of EXERCISE_LIBRARY) {
    map[spec.name.trim().toLowerCase().replace(/\s+/g, ' ')] = spec;
  }
  return map;
})();

export function lookupExerciseSpec(name: string): ExerciseSpec | null {
  const key = normalizeExerciseKey(name);
  if (!key) return null;
  return EXERCISE_SPEC_INDEX[key] ?? null;
}

export function getExercisesByMuscleGroup(
  group: ExerciseMuscleGroup,
): readonly ExerciseSpec[] {
  return EXERCISE_LIBRARY.filter((item) => item.muscleGroup === group);
}

export interface SplitMeta {
  id: WorkoutSplitType;
  label: string;
  shortLabel: string;
  subtitle: string;
  exercises: readonly string[];
  badgeClass: string;
}

export const SPLIT_META: Record<WorkoutSplitType, SplitMeta> = {
  chest: {
    id: 'chest',
    label: '胸',
    shortLabel: '胸',
    subtitle: '胸部推举与夹胸',
    exercises: [
      '平板卧推',
      '上斜哑铃卧推',
      '双杠臂屈伸',
      '器械夹胸',
      '龙门架绳索夹胸',
      '上斜杠铃卧推',
      '平板哑铃卧推',
      '史密斯上斜卧推',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  back: {
    id: 'back',
    label: '背',
    shortLabel: '背',
    subtitle: '垂直下拉与水平划船',
    exercises: [
      '高位下拉',
      '引体向上',
      '杠铃划船',
      '坐姿器械划船',
      '直臂下压',
      '单臂哑铃划船',
      'T杠划船',
      '传统硬拉',
      '山羊挺身',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  legs: {
    id: 'legs',
    label: '腿',
    shortLabel: '腿',
    subtitle: '深蹲硬拉与下肢轰炸',
    exercises: [
      '杠铃深蹲',
      '罗马尼亚硬拉',
      '哈克深蹲',
      '倒蹬腿举',
      '坐姿腿屈伸',
      '俯卧腿弯举',
      '保加利亚分腿蹲',
      '杠铃臀推',
      '哑铃箭步蹲',
      '站姿提踵',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  shoulders_arms: {
    id: 'shoulders_arms',
    label: '肩臂',
    shortLabel: '肩臂',
    subtitle: '三角肌推举与二三头',
    exercises: [
      '坐姿哑铃推举',
      '哑铃侧平举',
      'Y字侧平举',
      '绳索面拉',
      '绳索V把上推',
      '绳索颈后臂屈伸',
      '杠铃弯举',
      '绳索下压',
      '站姿推举',
      '绳索单臂侧平举',
      '反向蝴蝶机夹胸',
      '哑铃俯身飞鸟',
      '哑铃交替弯举',
      '锤式弯举',
      '上斜哑铃弯举',
      '牧师凳弯举',
      '仰卧杠铃臂屈伸',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  push: {
    id: 'push',
    label: '推',
    shortLabel: '推',
    subtitle: '胸 · 肩前中束 · 三头',
    exercises: [
      '平板卧推',
      '上斜哑铃卧推',
      '坐姿哑铃推举',
      '双杠臂屈伸',
      '哑铃侧平举',
      'Y字侧平举',
      '绳索V把上推',
      '绳索颈后臂屈伸',
      '绳索下压',
      '器械夹胸',
      '龙门架绳索夹胸',
      '仰卧杠铃臂屈伸',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  pull: {
    id: 'pull',
    label: '拉',
    shortLabel: '拉',
    subtitle: '背 · 后束 · 二头',
    exercises: [
      '引体向上',
      '高位下拉',
      '杠铃划船',
      '坐姿器械划船',
      '绳索面拉',
      '单臂哑铃划船',
      '直臂下压',
      '反向蝴蝶机夹胸',
      '杠铃弯举',
      '哑铃交替弯举',
      '锤式弯举',
      '上斜哑铃弯举',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
  full: {
    id: 'full',
    label: '全身',
    shortLabel: '全',
    subtitle: '三大项与复合动作',
    exercises: [
      '杠铃深蹲',
      '平板卧推',
      '传统硬拉',
      '引体向上',
      '站姿推举',
      '罗马尼亚硬拉',
      '保加利亚分腿蹲',
      '悬垂举腿',
      '健腹轮滚动',
      '农夫行走',
    ],
    badgeClass: 'bg-white/[0.06] text-[#9aa0ad]',
  },
};

export const SPLIT_SCHEME_GROUPS: Record<
  SplitPresetScheme,
  readonly WorkoutSplitType[]
> = {
  bro4: ['chest', 'back', 'legs', 'shoulders_arms'],
  ppl: ['push', 'pull', 'legs', 'full'],
};

const WORKOUT_SPLIT_SET = new Set<string>(WORKOUT_SPLIT_TYPES);

export function isWorkoutSplitType(value: unknown): value is WorkoutSplitType {
  return typeof value === 'string' && WORKOUT_SPLIT_SET.has(value);
}

export function getSplitSchemeForType(
  split: WorkoutSplitType | null | undefined,
): SplitPresetScheme {
  if (split === 'push' || split === 'pull' || split === 'full') {
    return 'ppl';
  }
  return 'bro4';
}

// ============================================================================
// Normalization, Epley 1RM & Formatting Helpers
// ============================================================================

export function normalizeExerciseKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Unrounded Epley 1RM used for exact PR comparisons.
 * Formula: weight * (1 + reps / 30) (when reps === 1, exact 1RM equals weight).
 */
export function calcEpley1RMRaw(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return 0;
  if (weightKg <= 0 || reps <= 0) return 0;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

/**
 * Rounded Epley 1RM (1 decimal place) for UI display.
 */
export function calcEpley1RM(weightKg: number, reps: number): number {
  const raw = calcEpley1RMRaw(weightKg, reps);
  return Math.round(raw * 10) / 10;
}

export function formatKg(weightKg: number): string {
  if (!Number.isFinite(weightKg)) return '0';
  const rounded = Math.round(weightKg * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatLiftDisplay(weightKg: number, reps: number): string {
  if (weightKg <= 0) {
    return `自重 × ${reps}`;
  }
  return `${formatKg(weightKg)}kg × ${reps}`;
}

export function formatRestClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function lookupExerciseHistory(
  map: Record<string, ExerciseHistorySummary>,
  exerciseName: string,
): ExerciseHistorySummary | null {
  const trimmed = exerciseName.trim();
  if (!trimmed) return null;
  const key = normalizeExerciseKey(trimmed);
  return map[key] ?? map[trimmed] ?? null;
}

export function compareAttemptForPR(
  candidate: { weight_kg: number; reps: number },
  incumbent: { weight_kg: number; reps: number },
): number {
  const cand1RM = calcEpley1RMRaw(candidate.weight_kg, candidate.reps);
  const inc1RM = calcEpley1RMRaw(incumbent.weight_kg, incumbent.reps);
  if (Math.abs(cand1RM - inc1RM) > 1e-6) {
    return cand1RM - inc1RM;
  }
  if (Math.abs(candidate.weight_kg - incumbent.weight_kg) > 1e-6) {
    return candidate.weight_kg - incumbent.weight_kg;
  }
  return candidate.reps - incumbent.reps;
}

export function normalizeWorkoutLogRow(raw: Record<string, unknown>): WorkoutLog {
  const splitCandidate = String(raw.split_type ?? 'full');
  const splitType: WorkoutSplitType = isWorkoutSplitType(splitCandidate)
    ? splitCandidate
    : 'full';

  return {
    id: String(raw.id ?? ''),
    log_date: String(raw.log_date ?? '').slice(0, 10),
    split_type: splitType,
    exercise_name: String(raw.exercise_name ?? '').trim(),
    weight_kg: Number(raw.weight_kg) || 0,
    reps: Math.max(0, Math.round(Number(raw.reps) || 0)),
    sets: Math.max(1, Math.round(Number(raw.sets) || 1)),
    is_pr: Boolean(raw.is_pr),
    notes:
      typeof raw.notes === 'string' && raw.notes.trim().length > 0
        ? raw.notes.trim()
        : null,
    created_at: String(raw.created_at ?? new Date().toISOString()),
  };
}

export function normalizeFitnessDailyRow(
  raw: Record<string, unknown>,
): FitnessDaily {
  const rawWeight = raw.bodyweight_kg;
  const parsedWeight =
    rawWeight === null || rawWeight === undefined || rawWeight === ''
      ? null
      : Number(rawWeight);

  return {
    log_date: String(raw.log_date ?? '').slice(0, 10),
    bodyweight_kg:
      parsedWeight !== null && Number.isFinite(parsedWeight)
        ? Math.round(parsedWeight * 100) / 100
        : null,
    protein_taken: Boolean(raw.protein_taken),
    creatine_taken: Boolean(raw.creatine_taken),
    split_type:
      typeof raw.split_type === 'string' && raw.split_type.trim().length > 0
        ? raw.split_type.trim()
        : null,
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
  };
}
