'use client';

import { useId, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Scale,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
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

  // Compute Pure SVG 30-day trend geometry
  const chartGeometry = useMemo(() => {
    const points = bodyweightTrend30d;
    const width = 320;
    const height = 96;
    const padLeft = 14;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 18;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    if (points.length === 0) {
      return null;
    }

    const weights = points.map((p) => p.bodyweight_kg);
    const rawMin = Math.min(...weights);
    const rawMax = Math.max(...weights);
    const span = rawMax - rawMin;
    // Give comfortable vertical breathing room even for flat weight lines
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
      className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-400">
            <Scale className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              增肌补剂 &amp; 体重仪表
            </h2>
            <p className="text-[11px] text-zinc-400">
              补剂一键同步 · 30 天增重趋势曲线
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold ${
            bothTaken
              ? 'border-amber-400/45 bg-amber-500/15 text-amber-300'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400'
          }`}
        >
          {bothTaken ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>双补剂达成</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3 w-3 text-amber-400" />
              <span>双补剂 +10 XP</span>
            </>
          )}
        </span>
      </div>

      {/* Two Big Supplement Toggle Switches (Height >= 64px, crisp fit at 375px) */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={proteinTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('protein_taken')}
          className={`flex min-h-[64px] items-center justify-between gap-1.5 rounded-2xl border px-2.5 py-2.5 text-left transition active:scale-[0.98] disabled:opacity-70 sm:min-h-[68px] sm:gap-2 sm:px-3.5 sm:py-3 ${
            proteinTaken
              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100'
              : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10 ${
                proteinTaken
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-500'
              }`}
            >
              <FlaskConical className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold sm:text-sm">蛋白粉</p>
              <p
                className={`truncate text-[10px] font-medium sm:text-[11px] ${
                  proteinTaken ? 'text-emerald-300' : 'text-zinc-500'
                }`}
              >
                {proteinTaken ? '今日已喝' : '点击打卡'}
              </p>
            </div>
          </div>

          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition sm:h-7 sm:w-7 ${
              proteinTaken
                ? 'border-emerald-300 bg-emerald-400 text-zinc-950'
                : 'border-zinc-700 bg-zinc-950 text-transparent'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[3] sm:h-4 sm:w-4" />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={creatineTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('creatine_taken')}
          className={`flex min-h-[64px] items-center justify-between gap-1.5 rounded-2xl border px-2.5 py-2.5 text-left transition active:scale-[0.98] disabled:opacity-70 sm:min-h-[68px] sm:gap-2 sm:px-3.5 sm:py-3 ${
            creatineTaken
              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100'
              : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10 ${
                creatineTaken
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-500'
              }`}
            >
              <Zap className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold sm:text-sm">肌酸</p>
              <p
                className={`truncate text-[10px] font-medium sm:text-[11px] ${
                  creatineTaken ? 'text-emerald-300' : 'text-zinc-500'
                }`}
              >
                {creatineTaken ? '今日已服' : '点击打卡'}
              </p>
            </div>
          </div>

          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition sm:h-7 sm:w-7 ${
              creatineTaken
                ? 'border-emerald-300 bg-emerald-400 text-zinc-950'
                : 'border-zinc-700 bg-zinc-950 text-transparent'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[3] sm:h-4 sm:w-4" />
          </span>
        </button>
      </div>

      {/* Compact Today Bodyweight Input */}
      <form onSubmit={handleWeightSubmit} className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="fitness-bodyweight-kg"
            className="text-xs font-semibold text-zinc-300"
          >
            今日晨起 / 训练体重
          </label>
          {daily?.bodyweight_kg != null ? (
            <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
              今日已录 {formatKg(daily.bodyweight_kg)} kg
            </span>
          ) : latestBodyweightKg != null ? (
            <span className="font-mono text-[11px] tabular-nums text-zinc-500">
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
              className="h-12 w-full rounded-xl border border-zinc-700/90 bg-zinc-950/90 pl-3.5 pr-11 font-mono text-base font-bold tabular-nums text-zinc-100 placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-zinc-600 focus:border-emerald-500/70 focus:outline-none"
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-zinc-500">
              kg
            </span>
          </div>

          <button
            type="submit"
            disabled={savingWeight}
            className="inline-flex h-12 min-w-[84px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-4 text-xs font-bold text-zinc-950 transition hover:bg-white active:scale-95 disabled:opacity-60"
          >
            {savingWeight ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span>保存体重</span>
            )}
          </button>
        </div>

        {weightError && (
          <p className="mt-1.5 text-xs text-rose-400">{weightError}</p>
        )}
      </form>

      {/* Pure SVG 30-Day Bodyweight Trend Sparkline */}
      <div className="mt-4 rounded-xl bg-zinc-950/65 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-zinc-300">
              近 30 天体重趋势
            </span>
            {bodyweightDelta30d !== null && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  bodyweightDelta30d > 0
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : bodyweightDelta30d < 0
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-zinc-800 text-zinc-400'
                }`}
              >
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
            <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
              {formatShortMonthDay(activePoint.date)} · {formatKg(activePoint.kg)}kg
            </span>
          )}
        </div>

        {!chartGeometry ? (
          <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-zinc-800/90 text-center">
            <p className="text-[11px] text-zinc-500">
              录入今日体重后，自动绘制 30 天增肌曲线
            </p>
          </div>
        ) : (
          <div>
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="h-24 w-full overflow-hidden"
              role="img"
              aria-label="近 30 天体重变化迷你折线图"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34d399" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Subtle min/max dashed reference lines */}
              <line
                x1="8"
                y1={chartGeometry.padTop}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.padTop}
                stroke="rgba(63, 63, 70, 0.45)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <line
                x1="8"
                y1={chartGeometry.baselineY}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.baselineY}
                stroke="rgba(63, 63, 70, 0.55)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />

              {/* Gradient fill */}
              {chartGeometry.areaPath && (
                <path
                  d={chartGeometry.areaPath}
                  fill={`url(#${gradientId})`}
                />
              )}

              {/* Polyline */}
              {chartGeometry.coords.length >= 2 && (
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Interactive data points */}
              {chartGeometry.coords.map((pt, idx) => {
                const isActive = activePoint?.date === pt.date;
                return (
                  <g
                    key={pt.date}
                    className="cursor-pointer"
                    onClick={() => setSelectedPointIndex(idx)}
                    onMouseEnter={() => setSelectedPointIndex(idx)}
                  >
                    <circle cx={pt.x} cy={pt.y} r="13" fill="transparent" />
                    {isActive && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="7"
                        fill="rgba(52, 211, 153, 0.22)"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? '4' : '2.8'}
                      fill={isActive ? '#fde68a' : '#34d399'}
                      stroke="#09090b"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-zinc-500">
              <span>
                最低 {formatKg(chartGeometry.rawMin)}kg · 最高{' '}
                {formatKg(chartGeometry.rawMax)}kg
              </span>
              <span>{bodyweightTrend30d.length} 次记录</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
