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
      className="pt-1"
    >
      {/* Open Hairline Header (Eliminates Box Stacking on Left Column) */}
      <div className="flex items-baseline justify-between gap-2 border-b border-white/[0.06] pb-3">
        <h2 className="text-sm font-semibold tracking-tight text-[#f7f8fb]">
          补剂与体重
        </h2>
        <span
          className={`font-mono text-[11px] font-medium tabular-nums ${
            bothTaken ? 'text-[#8ba0ff]' : 'text-[#646e82]'
          }`}
        >
          {bothTaken ? '双补剂已达成' : '双补剂 +10 XP'}
        </span>
      </div>

      {/* Two Tactile Supplement Toggles */}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={proteinTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('protein_taken')}
          className={`flex h-14 items-center justify-between gap-2 rounded-xl px-3.5 text-left transition active:scale-[0.98] disabled:opacity-60 ${
            proteinTaken
              ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/14 text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
              : 'btn-secondary text-[#9aa3b5]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">蛋白粉</p>
            <p
              className={`text-[11px] ${
                proteinTaken ? 'text-[#a5b4fc]' : 'text-[#646e82]'
              }`}
            >
              {proteinTaken ? '今日已服' : '未打卡'}
            </p>
          </div>

          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
              proteinTaken
                ? 'bg-[#6e85ff] text-white shadow-[0_0_10px_rgba(110,133,255,0.5)]'
                : 'border border-white/[0.14] bg-[#080a0f] text-transparent'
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
          className={`flex h-14 items-center justify-between gap-2 rounded-xl px-3.5 text-left transition active:scale-[0.98] disabled:opacity-60 ${
            creatineTaken
              ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/14 text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
              : 'btn-secondary text-[#9aa3b5]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">肌酸</p>
            <p
              className={`text-[11px] ${
                creatineTaken ? 'text-[#a5b4fc]' : 'text-[#646e82]'
              }`}
            >
              {creatineTaken ? '今日已服' : '未打卡'}
            </p>
          </div>

          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
              creatineTaken
                ? 'bg-[#6e85ff] text-white shadow-[0_0_10px_rgba(110,133,255,0.5)]'
                : 'border border-white/[0.14] bg-[#080a0f] text-transparent'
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
            className="font-medium text-[#8e97aa]"
          >
            今日体重
          </label>
          {daily?.bodyweight_kg != null ? (
            <span className="font-mono tabular-nums text-[#9aa3b5]">
              已录 {formatKg(daily.bodyweight_kg)} kg
            </span>
          ) : latestBodyweightKg != null ? (
            <span className="font-mono tabular-nums text-[#646e82]">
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
              className="input-obsidian h-10 w-full rounded-lg pl-3 pr-10 font-mono text-base font-semibold tabular-nums placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#525b6e]"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[#646e82]">
              kg
            </span>
          </div>

          <button
            type="submit"
            disabled={savingWeight}
            className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center rounded-lg px-4 text-xs font-semibold transition active:scale-95 disabled:opacity-50"
          >
            {savingWeight ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span>保存</span>
            )}
          </button>
        </div>

        {weightError && (
          <p className="mt-1.5 text-xs text-[#fca5a5]">{weightError}</p>
        )}
      </form>

      {/* 30-Day Bodyweight Sparkline (Cool Luminous Indigo-Sky) */}
      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="text-[#8e97aa]">近 30 天趋势</span>
            {bodyweightDelta30d !== null && (
              <span className="inline-flex items-center gap-0.5 font-mono font-medium tabular-nums text-[#7dd3fc]">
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
            <span className="font-mono font-medium tabular-nums text-[#f7f8fb]">
              {formatShortMonthDay(activePoint.date)} · {formatKg(activePoint.kg)}kg
            </span>
          )}
        </div>

        {!chartGeometry ? (
          <div className="flex h-16 items-center justify-center text-center">
            <p className="text-[11px] text-[#525b6e]">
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
                  <stop offset="0%" stopColor="#6e85ff" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#6e85ff" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient
                  id={`${gradientId}-stroke`}
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#5e72eb" />
                  <stop offset="100%" stopColor="#7dd3fc" />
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
                  stroke={`url(#${gradientId}-stroke)`}
                  strokeWidth="2.2"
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
                      r={isActive ? '4' : '2.4'}
                      fill={isActive ? '#f7f8fb' : '#7dd3fc'}
                      stroke="#080a0f"
                      strokeWidth="1.6"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[#646e82]">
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
