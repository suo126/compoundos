'use client';

import { useId, useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { FitnessDaily } from '@/types/compound';
import { formatKg, type BodyweightPoint } from './fitness-meta';

interface BodyAndSuppsCardProps {
  daily: FitnessDaily | null;
  bodyweightTrend30d: BodyweightPoint[];
  latestBodyweightKg: number | null;
  bodyweightDelta30d: number | null;
  savingSupps: boolean;
  savingWeight: boolean;
  onToggleSupplement: (field: 'protein_taken' | 'creatine_taken') => Promise<void>;
  onSaveBodyweight: (kg: number) => Promise<void>;
}

function formatShortMonthDay(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export function BodyAndSuppsCard({
  daily,
  bodyweightTrend30d,
  latestBodyweightKg,
  bodyweightDelta30d,
  savingSupps,
  savingWeight,
  onToggleSupplement,
  onSaveBodyweight,
}: BodyAndSuppsCardProps) {
  const gradientId = useId();

  const proteinTaken = Boolean(daily?.protein_taken);
  const creatineTaken = Boolean(daily?.creatine_taken);
  const bothTaken = proteinTaken && creatineTaken;

  const [weightDraft, setWeightDraft] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(
    null,
  );

  const weightInputValue =
    weightDraft ??
    (daily?.bodyweight_kg != null ? formatKg(daily.bodyweight_kg) : '');

  async function handleWeightSubmit(e: React.FormEvent) {
    e.preventDefault();
    setWeightError(null);
    const trimmed = weightInputValue.trim();
    if (!trimmed) {
      setWeightError('请输入今日体重（kg）');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 20 || parsed > 300) {
      setWeightError('体重需在 20 ~ 300 kg 之间');
      return;
    }
    await onSaveBodyweight(Math.round(parsed * 100) / 100);
    setWeightDraft(null);
  }

  const chartGeometry = useMemo(() => {
    const points = bodyweightTrend30d;
    const width = 320;
    const height = 84;
    const padLeft = 12;
    const padRight = 12;
    const padTop = 12;
    const padBottom = 14;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    if (points.length === 0) return null;

    const weights = points.map((p) => p.bodyweight_kg);
    const rawMin = Math.min(...weights);
    const rawMax = Math.max(...weights);
    const span = rawMax - rawMin;
    const yMin = span < 0.6 ? rawMin - 0.5 : rawMin - span * 0.18;
    const yMax = span < 0.6 ? rawMax + 0.5 : rawMax + span * 0.18;
    const yRange = Math.max(0.1, yMax - yMin);

    const coords = points.map((pt, idx) => {
      const x =
        points.length === 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (points.length - 1)) * innerW;
      const y =
        padTop + innerH - ((pt.bodyweight_kg - yMin) / yRange) * innerH;
      return {
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        date: pt.date,
        kg: pt.bodyweight_kg,
      };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
      .join(' ');

    const baselineY = height - padBottom;
    const areaPath =
      coords.length >= 2
        ? `${linePath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`
        : '';

    return {
      width,
      height,
      padTop,
      baselineY,
      rawMin,
      rawMax,
      coords,
      linePath,
      areaPath,
    };
  }, [bodyweightTrend30d]);

  const activePoint = useMemo(() => {
    if (!chartGeometry || chartGeometry.coords.length === 0) return null;
    if (
      selectedPointIndex !== null &&
      selectedPointIndex >= 0 &&
      selectedPointIndex < chartGeometry.coords.length
    ) {
      return chartGeometry.coords[selectedPointIndex];
    }
    return chartGeometry.coords[chartGeometry.coords.length - 1];
  }, [chartGeometry, selectedPointIndex]);

  return (
    <section
      aria-label="增肌补剂与体重追踪"
      className="surface-card rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
          补剂与体重
        </h2>
        <span
          className={`text-[11px] font-medium tabular-nums ${
            bothTaken ? 'text-[#d99b43]' : 'text-[#6c727f]'
          }`}
        >
          {bothTaken ? '双补剂已达成' : '双补剂 +10 XP'}
        </span>
      </div>

      {/* Two Clean Supplement Toggles */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={proteinTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('protein_taken')}
          className={`flex h-14 items-center justify-between gap-2 rounded-lg px-3.5 text-left transition active:scale-[0.98] disabled:opacity-60 ${
            proteinTaken
              ? 'bg-[#1c1e22] text-[#f2f3f5] ring-1 ring-[#d99b43]/40'
              : 'bg-[#1c1e22]/70 text-[#a1a6b0] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">蛋白粉</p>
            <p
              className={`text-[11px] ${
                proteinTaken ? 'text-[#d99b43]' : 'text-[#6c727f]'
              }`}
            >
              {proteinTaken ? '今日已服' : '未打卡'}
            </p>
          </div>

          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
              proteinTaken
                ? 'bg-[#d99b43] text-[#0c0d0f]'
                : 'bg-[#0c0d0f] ring-1 ring-white/[0.12] text-transparent'
            }`}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={creatineTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('creatine_taken')}
          className={`flex h-14 items-center justify-between gap-2 rounded-lg px-3.5 text-left transition active:scale-[0.98] disabled:opacity-60 ${
            creatineTaken
              ? 'bg-[#1c1e22] text-[#f2f3f5] ring-1 ring-[#d99b43]/40'
              : 'bg-[#1c1e22]/70 text-[#a1a6b0] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">肌酸</p>
            <p
              className={`text-[11px] ${
                creatineTaken ? 'text-[#d99b43]' : 'text-[#6c727f]'
              }`}
            >
              {creatineTaken ? '今日已服' : '未打卡'}
            </p>
          </div>

          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
              creatineTaken
                ? 'bg-[#d99b43] text-[#0c0d0f]'
                : 'bg-[#0c0d0f] ring-1 ring-white/[0.12] text-transparent'
            }`}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        </button>
      </div>

      {/* Bodyweight Input */}
      <form onSubmit={handleWeightSubmit} className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <label
            htmlFor="fitness-bodyweight-kg"
            className="font-medium text-[#8a8f98]"
          >
            今日体重
          </label>
          {daily?.bodyweight_kg != null ? (
            <span className="tabular-nums text-[#a1a6b0]">
              已录 {formatKg(daily.bodyweight_kg)} kg
            </span>
          ) : latestBodyweightKg != null ? (
            <span className="tabular-nums text-[#6c727f]">
              最近 {formatKg(latestBodyweightKg)} kg
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              id="fitness-bodyweight-kg"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={20}
              max={300}
              value={weightInputValue}
              onChange={(e) => {
                setWeightDraft(e.target.value);
                setWeightError(null);
              }}
              placeholder={
                latestBodyweightKg != null
                  ? `上次 ${formatKg(latestBodyweightKg)}`
                  : '输入体重，如 70.5'
              }
              className="h-10 w-full rounded-lg bg-[#0c0d0f] pl-3 pr-10 text-base font-semibold tabular-nums text-[#f2f3f5] placeholder:text-xs placeholder:font-normal placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#6c727f]">
              kg
            </span>
          </div>

          <button
            type="submit"
            disabled={savingWeight}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] px-4 text-xs font-semibold text-[#f2f3f5] transition hover:bg-[#252830] active:scale-95 disabled:opacity-50"
          >
            {savingWeight ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span>保存</span>
            )}
          </button>
        </div>

        {weightError && (
          <p className="mt-1.5 text-xs text-[#e29797]">{weightError}</p>
        )}
      </form>

      {/* 30-Day Bodyweight Sparkline (Restrained Warm Amber) */}
      <div className="mt-4 rounded-lg bg-[#0c0d0f]/70 p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="text-[#8a8f98]">近 30 天趋势</span>
            {bodyweightDelta30d !== null && (
              <span className="inline-flex items-center gap-0.5 font-medium tabular-nums text-[#d99b43]">
                {bodyweightDelta30d > 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : bodyweightDelta30d < 0 ? (
                  <TrendingDown className="h-3 w-3" />
                ) : null}
                {bodyweightDelta30d > 0
                  ? `+${formatKg(bodyweightDelta30d)}kg`
                  : `${formatKg(bodyweightDelta30d)}kg`}
              </span>
            )}
          </div>

          {activePoint && (
            <span className="font-medium tabular-nums text-[#f2f3f5]">
              {formatShortMonthDay(activePoint.date)} · {formatKg(activePoint.kg)}kg
            </span>
          )}
        </div>

        {!chartGeometry ? (
          <div className="flex h-16 items-center justify-center text-center">
            <p className="text-[11px] text-[#5c616b]">
              录入体重后自动绘制 30 天曲线
            </p>
          </div>
        ) : (
          <div>
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="h-20 w-full overflow-hidden"
              role="img"
              aria-label="近 30 天体重变化迷你折线图"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d99b43" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#d99b43" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              <line
                x1="8"
                y1={chartGeometry.padTop}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.padTop}
                stroke="rgba(255, 255, 255, 0.05)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <line
                x1="8"
                y1={chartGeometry.baselineY}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.baselineY}
                stroke="rgba(255, 255, 255, 0.06)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />

              {chartGeometry.areaPath && (
                <path
                  d={chartGeometry.areaPath}
                  fill={`url(#${gradientId})`}
                />
              )}

              {chartGeometry.coords.length >= 2 && (
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke="#d99b43"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {chartGeometry.coords.map((pt, idx) => {
                const isActive = activePoint?.date === pt.date;
                return (
                  <g
                    key={pt.date}
                    className="cursor-pointer"
                    onClick={() => setSelectedPointIndex(idx)}
                    onMouseEnter={() => setSelectedPointIndex(idx)}
                  >
                    <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? '3.8' : '2.4'}
                      fill={isActive ? '#f2f3f5' : '#d99b43'}
                      stroke="#0c0d0f"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="mt-1 flex items-center justify-between text-[10px] tabular-nums text-[#6c727f]">
              <span>
                最低 {formatKg(chartGeometry.rawMin)}kg · 最高{' '}
                {formatKg(chartGeometry.rawMax)}kg
              </span>
              <span>{bodyweightTrend30d.length} 次</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
