'use client';

import type { Dispatch, SetStateAction } from 'react';
import {
  DEFAULT_WORKBENCH_PREFERENCES,
  type DailyCorePillar,
  type DailyTargets,
  type FitnessDefaultScheme,
  type WorkbenchPreferences,
} from '@/types/compound';
import { CORE_PILLAR_ORDER, PILLAR_META } from '@/lib/ui-meta';
import {
  DRAW_COUNT_PRESETS,
  PILLAR_BAR_COLORS,
  REST_SECOND_PRESETS,
  TARGET_TEMPLATES,
  WEEKLY_MUSCLE_SETS_PRESETS,
  clampQuickMinutes,
  clampQuickWords,
  clampTargetMinutes,
} from './constants';

export interface SettingsTargetsSectionProps {
  initialTargets: DailyTargets;
  liveTargets: DailyTargets;
  totalDailyMinutes: number;
  targetInputs: Record<DailyCorePillar, string>;
  setTargetInputs: Dispatch<SetStateAction<Record<DailyCorePillar, string>>>;
  prefsDraft: WorkbenchPreferences;
  setPrefsDraft: Dispatch<SetStateAction<WorkbenchPreferences>>;
  englishQuickWordsInput: string;
  setEnglishQuickWordsInput: Dispatch<SetStateAction<string>>;
  englishQuickMinutesInput: string;
  setEnglishQuickMinutesInput: Dispatch<SetStateAction<string>>;
  onApplyTemplate: (targets: DailyTargets) => void;
}

export function SettingsTargetsSection({
  initialTargets,
  liveTargets,
  totalDailyMinutes,
  targetInputs,
  setTargetInputs,
  prefsDraft,
  setPrefsDraft,
  englishQuickWordsInput,
  setEnglishQuickWordsInput,
  englishQuickMinutesInput,
  setEnglishQuickMinutesInput,
  onApplyTemplate,
}: SettingsTargetsSectionProps) {
  return (
    <div className="space-y-5">
      {/* 1A. Daily Pillar Targets + Proportional Allocation Bar */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ink">每日四大支柱目标时长</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              决定首页四环满贯阈值与 90 天热力图的完美日判定
            </p>
          </div>
          <span className="rounded-lg border border-amber-accent/30 bg-amber-accent/14 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-amber-ink">
            日总计 {totalDailyMinutes}m（{(totalDailyMinutes / 60).toFixed(1)}
            h）
          </span>
        </div>

        {/* Quick Target Presets */}
        <div className="mt-3 flex flex-wrap gap-2">
          {TARGET_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onApplyTemplate(tpl.targets)}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
            >
              <span>{tpl.label}</span>
              <span className="font-mono text-[10.5px] text-ink-muted">
                {tpl.subtitle}
              </span>
            </button>
          ))}
        </div>

        {/* 4 Pillar Inputs */}
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {CORE_PILLAR_ORDER.map((pillar) => {
            const meta = PILLAR_META[pillar];
            return (
              <div
                key={pillar}
                className={`tactile-well rounded-xl border p-3 ${meta.accentBorder}`}
              >
                <label
                  htmlFor={`target-${pillar}`}
                  className="flex items-center gap-1.5 text-xs font-bold text-ink"
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                  <span>{meta.shortLabel}</span>
                </label>
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    id={`target-${pillar}`}
                    type="number"
                    min={5}
                    max={300}
                    value={targetInputs[pillar]}
                    onChange={(e) =>
                      setTargetInputs((prev) => ({
                        ...prev,
                        [pillar]: e.target.value,
                      }))
                    }
                    onBlur={() =>
                      setTargetInputs((prev) => ({
                        ...prev,
                        [pillar]: String(
                          clampTargetMinutes(
                            prev[pillar],
                            initialTargets[pillar],
                          ),
                        ),
                      }))
                    }
                    className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-9"
                  />
                  <span
                    className={`font-mono text-xs font-semibold ${meta.accentText}`}
                  >
                    {meta.targetSuffix}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Time-Allocation Stacked Bar Visualization */}
        {totalDailyMinutes > 0 && (
          <div className="tactile-well mt-3 rounded-xl p-3">
            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span>每日投入结构配比预览</span>
              <span className="font-mono tabular-nums">
                周基准 {Math.round((totalDailyMinutes * 7) / 60)}h
              </span>
            </div>
            <div className="mt-2 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-surface p-[1px]">
              {CORE_PILLAR_ORDER.map((pillar) => {
                const pct = (liveTargets[pillar] / totalDailyMinutes) * 100;
                return (
                  <div
                    key={pillar}
                    style={{ width: `${pct}%` }}
                    className={`h-full first:rounded-l-full last:rounded-r-full transition-[width] duration-300 ${PILLAR_BAR_COLORS[pillar]}`}
                    title={`${PILLAR_META[pillar].shortLabel} ${liveTargets[pillar]}m (${Math.round(pct)}%)`}
                  />
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums text-ink-2">
              {CORE_PILLAR_ORDER.map((pillar) => (
                <span key={pillar} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-[3px] ${PILLAR_BAR_COLORS[pillar]}`}
                  />
                  <span>{PILLAR_META[pillar].shortLabel}</span>
                  <span className="font-mono text-ink-muted">
                    {Math.round(
                      (liveTargets[pillar] / totalDailyMinutes) * 100,
                    )}
                    %
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 1B. Fitness Rules */}
      <div className="border-t border-hairline pt-4">
        <h3 className="text-sm font-bold text-ink">体能健身默认规则</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          驱动今日智能分化推荐、组间倒计时默认秒数与近 7 天肌群容量目标
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="tactile-well rounded-xl p-3">
            <span className="block text-xs font-semibold text-ink-2">
              默认训练分化体系
            </span>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'bro4', label: '四分化·胸背腿肩' },
                  { id: 'ppl', label: '推拉腿 · PPL' },
                ] as Array<{ id: FitnessDefaultScheme; label: string }>
              ).map((opt) => {
                const active = prefsDraft.fitness_default_scheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setPrefsDraft((p) => ({
                        ...p,
                        fitness_default_scheme: opt.id,
                      }))
                    }
                    className={`min-h-[40px] whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold transition sm:min-h-0 sm:h-8 ${
                      active
                        ? 'border border-mint-accent/45 bg-mint-accent/16 text-mint-ink'
                        : 'border border-hairline bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="tactile-well rounded-xl p-3">
            <span className="block text-xs font-semibold text-ink-2">
              默认组间休息时长
            </span>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {REST_SECOND_PRESETS.map((sec) => {
                const active =
                  prefsDraft.fitness_default_rest_seconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() =>
                      setPrefsDraft((p) => ({
                        ...p,
                        fitness_default_rest_seconds: sec,
                      }))
                    }
                    className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                      active
                        ? 'border border-amber-accent/45 bg-amber-accent/16 text-amber-ink'
                        : 'border border-hairline bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="tactile-well rounded-xl p-3">
            <span className="block text-xs font-semibold text-ink-2">
              单肌群近 7 天目标有效组数
            </span>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {WEEKLY_MUSCLE_SETS_PRESETS.map((sets) => {
                const active =
                  prefsDraft.fitness_weekly_muscle_target_sets === sets;
                return (
                  <button
                    key={sets}
                    type="button"
                    onClick={() =>
                      setPrefsDraft((p) => ({
                        ...p,
                        fitness_weekly_muscle_target_sets: sets,
                      }))
                    }
                    className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                      active
                        ? 'border border-mint-accent/45 bg-mint-accent/16 text-mint-ink'
                        : 'border border-hairline bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {sets} 组/周
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefsDraft.fitness_auto_rest}
            onClick={() =>
              setPrefsDraft((p) => ({
                ...p,
                fitness_auto_rest: !p.fitness_auto_rest,
              }))
            }
            className="tactile-well flex min-h-[56px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-hairline-strong"
          >
            <div>
              <span className="block text-xs font-bold text-ink">
                记完一组自动开启组休
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                保存顶组后无缝启动环形计时器
              </span>
            </div>
            <span
              className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                prefsDraft.fitness_auto_rest
                  ? 'bg-mint-accent'
                  : 'bg-surface-raised'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  prefsDraft.fitness_auto_rest
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* 1C. English Practice Defaults */}
      <div className="border-t border-hairline pt-4">
        <h3 className="text-sm font-bold text-ink">英语实战默认参数</h3>
        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="tactile-well rounded-xl p-3">
            <label
              htmlFor="pref-en-words"
              className="block text-xs font-semibold text-ink-2"
            >
              速记默认词数
            </label>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                id="pref-en-words"
                type="number"
                inputMode="numeric"
                min={5}
                max={5000}
                value={englishQuickWordsInput}
                onChange={(e) => setEnglishQuickWordsInput(e.target.value)}
                onBlur={() => {
                  const clamped = clampQuickWords(
                    englishQuickWordsInput,
                    DEFAULT_WORKBENCH_PREFERENCES.english_quick_words,
                  );
                  setEnglishQuickWordsInput(String(clamped));
                  setPrefsDraft((p) => ({
                    ...p,
                    english_quick_words: clamped,
                  }));
                }}
                className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-8"
              />
              <span className="text-xs text-ink-muted">词</span>
            </div>
          </div>

          <div className="tactile-well rounded-xl p-3">
            <label
              htmlFor="pref-en-mins"
              className="block text-xs font-semibold text-ink-2"
            >
              速记默认时长
            </label>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                id="pref-en-mins"
                type="number"
                inputMode="numeric"
                min={5}
                max={300}
                value={englishQuickMinutesInput}
                onChange={(e) => setEnglishQuickMinutesInput(e.target.value)}
                onBlur={() => {
                  const clamped = clampQuickMinutes(
                    englishQuickMinutesInput,
                    DEFAULT_WORKBENCH_PREFERENCES.english_quick_minutes,
                  );
                  setEnglishQuickMinutesInput(String(clamped));
                  setPrefsDraft((p) => ({
                    ...p,
                    english_quick_minutes: clamped,
                  }));
                }}
                className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-8"
              />
              <span className="text-xs text-ink-muted">分</span>
            </div>
          </div>

          <div className="tactile-well rounded-xl p-3">
            <span className="block text-xs font-semibold text-ink-2">
              造句机默认抽词量
            </span>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {DRAW_COUNT_PRESETS.map((cnt) => {
                const active = prefsDraft.english_draw_count === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() =>
                      setPrefsDraft((p) => ({
                        ...p,
                        english_draw_count: cnt,
                      }))
                    }
                    className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                      active
                        ? 'border border-sky-accent/45 bg-sky-accent/16 text-sky-ink'
                        : 'border border-hairline bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {cnt}词
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 1D. Atomic Habits If-Then Implementation Intentions */}
      <div className="border-t border-hairline pt-4">
        <h3 className="text-sm font-bold text-ink">
          四大支柱 If-Then 实施意图（原子习惯·显而易见）
        </h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          为每项支柱绑定明确触发情境，例如「吃完晚饭坐回桌前 → 先开编程伴学 2 分钟」
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2">
          {CORE_PILLAR_ORDER.map((pillar) => {
            const meta = PILLAR_META[pillar];
            return (
              <div key={pillar} className="tactile-well rounded-xl p-3">
                <label
                  htmlFor={`atomic-cue-${pillar}`}
                  className="flex items-center gap-1.5 text-xs font-bold text-ink"
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                  <span>{meta.shortLabel} 触发线索</span>
                </label>
                <input
                  id={`atomic-cue-${pillar}`}
                  type="text"
                  maxLength={160}
                  value={prefsDraft.atomic_cues[pillar]}
                  onChange={(e) =>
                    setPrefsDraft((p) => ({
                      ...p,
                      atomic_cues: {
                        ...p.atomic_cues,
                        [pillar]: e.target.value,
                      },
                    }))
                  }
                  placeholder={`当……时 → 先做${meta.shortLabel} 2 分钟破冰…`}
                  className="input-obsidian mt-2 min-h-[40px] w-full rounded-lg px-2.5 text-xs sm:min-h-0 sm:h-9"
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
