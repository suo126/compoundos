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

function buildSmoothCurvePath(
  coords: ReadonlyArray<{ x: number; y: number }>,
): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  const segments: string[] = [`M ${coords[0].x} ${coords[0].y}`];
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const midX = Math.round(((prev.x + curr.x) / 2) * 10) / 10;
    segments.push(`C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`);
  }
  return segments.join(' ');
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
  const uid = useId().replace(/:/g, '');
  const areaGradId = `bw-mint-area-${uid}`;
  const strokeGradId = `bw-mint-stroke-${uid}`;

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
    const height = 88;
    const padLeft = 12;
    const padRight = 12;
    const padTop = 12;
    const padBottom = 14;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    if (points.length < 2) return null;

    const weights = points.map((p) => p.bodyweight_kg);
    const rawMin = Math.min(...weights);
    const rawMax = Math.max(...weights);
    const span = rawMax - rawMin;
    const yMin = span < 0.6 ? rawMin - 0.5 : rawMin - span * 0.18;
    const yMax = span < 0.6 ? rawMax + 0.5 : rawMax + span * 0.18;
    const yRange = Math.max(0.1, yMax - yMin);

    const coords = points.map((pt, idx) => {
      const x = padLeft + (idx / (points.length - 1)) * innerW;
      const y =
        padTop + innerH - ((pt.bodyweight_kg - yMin) / yRange) * innerH;
      return {
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        date: pt.date,
        kg: pt.bodyweight_kg,
      };
    });

    const linePath = buildSmoothCurvePath(coords);
    const baselineY = height - padBottom;
    const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`;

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

  const singlePoint =
    bodyweightTrend30d.length === 1 ? bodyweightTrend30d[0] : null;

  return (
    <section
      aria-label="增肌补剂与体重追踪"
      className="tactile-card rounded-2xl p-4 sm:p-5"
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold tracking-tight text-[#f7f8fc]">
          补剂与体重
        </h2>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
            bothTaken
              ? 'border-[#2dd4a8]/45 bg-[#2dd4a8]/16 text-[#3de0b6]'
              : 'border-white/[0.1] bg-[#131621] text-[#ffc44d]'
          }`}
        >
          {bothTaken ? (
            <>
              <Check className="h-3 w-3 stroke-[2.75]" />
              <span>双补剂已达成</span>
            </>
          ) : (
            <span>双补剂 +10 XP</span>
          )}
        </span>
      </div>

      {/* Tactile 3D-Lip Mint Supplement Toggle Keycaps */}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={proteinTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('protein_taken')}
          className={`flex min-h-[58px] items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left transition active:translate-y-[1px] disabled:opacity-60 ${
            proteinTaken
              ? 'border border-[#2dd4a8]/65 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#1a4339] to-[#13322b] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(170,255,232,0.24),0_6px_14px_-6px_rgba(45,212,168,0.36)]'
              : 'btn-secondary text-[#c4cbe0]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-bold text-[#f7f8fc]">
              蛋白粉
            </p>
            <p
              className={`mt-0.5 text-[11px] font-medium ${
                proteinTaken ? 'text-[#3de0b6]' : 'text-[#98a2be]'
              }`}
            >
              {proteinTaken ? '今日已服' : '点击打卡'}
            </p>
          </div>

          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
              proteinTaken
                ? 'bg-[#2dd4a8] text-[#081e18] shadow-[0_0_10px_rgba(45,212,168,0.45)]'
                : 'border border-white/[0.16] bg-[#131621] text-transparent'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={creatineTaken}
          disabled={savingSupps}
          onClick={() => void onToggleSupplement('creatine_taken')}
          className={`flex min-h-[58px] items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left transition active:translate-y-[1px] disabled:opacity-60 ${
            creatineTaken
              ? 'border border-[#2dd4a8]/65 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#1a4339] to-[#13322b] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(170,255,232,0.24),0_6px_14px_-6px_rgba(45,212,168,0.36)]'
              : 'btn-secondary text-[#c4cbe0]'
          }`}
        >
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-bold text-[#f7f8fc]">
              肌酸
            </p>
            <p
              className={`mt-0.5 text-[11px] font-medium ${
                creatineTaken ? 'text-[#3de0b6]' : 'text-[#98a2be]'
              }`}
            >
              {creatineTaken ? '今日已服' : '点击打卡'}
            </p>
          </div>

          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
              creatineTaken
                ? 'bg-[#2dd4a8] text-[#081e18] shadow-[0_0_10px_rgba(45,212,168,0.45)]'
                : 'border border-white/[0.16] bg-[#131621] text-transparent'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          </span>
        </button>
      </div>

      {/* Recessed Bodyweight Input + Secondary Keycap Save */}
      <form onSubmit={handleWeightSubmit} className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
          <label
            htmlFor="fitness-bodyweight-kg"
            className="font-semibold text-[#c4cbe0]"
          >
            今日体重
          </label>
          {daily?.bodyweight_kg != null ? (
            <span className="font-mono font-semibold tabular-nums text-[#3de0b6]">
              已录 {formatKg(daily.bodyweight_kg)} kg
            </span>
          ) : latestBodyweightKg != null ? (
            <span className="font-mono tabular-nums text-[#98a2be]">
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
              className="input-obsidian h-11 w-full rounded-xl pl-3.5 pr-10 font-mono text-base font-bold tabular-nums placeholder:font-sans placeholder:text-xs placeholder:font-normal"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#98a2be]">
              kg
            </span>
          </div>

          <button
            type="submit"
            disabled={savingWeight}
            className="btn-secondary inline-flex h-11 shrink-0 items-center justify-center px-4 text-xs font-bold text-[#f7f8fc]"
          >
            {savingWeight ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <span>保存</span>
            )}
          </button>
        </div>

        {weightError && (
          <p className="mt-1.5 text-xs font-medium text-[#ff8080]">
            {weightError}
          </p>
        )}
      </form>

      {/* Smooth Mint Gradient-Fill SVG 30-Day Bodyweight Sparkline */}
      <div className="tactile-well mt-4 rounded-2xl p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#c4cbe0]">近 30 天趋势</span>
            {bodyweightDelta30d !== null && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${
                  bodyweightDelta30d >= 0
                    ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/12 text-[#3de0b6]'
                    : 'border-[#ffb627]/35 bg-[#ffb627]/12 text-[#ffc44d]'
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

          {activePoint ? (
            <span className="font-mono font-bold tabular-nums text-[#f7f8fc]">
              {formatShortMonthDay(activePoint.date)} · {formatKg(activePoint.kg)}kg
            </span>
          ) : singlePoint ? (
            <span className="font-mono font-bold tabular-nums text-[#3de0b6]">
              {formatShortMonthDay(singlePoint.date)} · {formatKg(singlePoint.bodyweight_kg)}kg
            </span>
          ) : null}
        </div>

        {!chartGeometry ? (
          <div className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-center">
            <p className="text-xs font-medium text-[#98a2be]">
              {singlePoint
                ? '再记 1 天体重即可连成 30 天平滑曲线'
                : '录入 2 天以上体重后自动绘制 30 天平滑曲线'}
            </p>
          </div>
        ) : (
          <div>
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="h-[88px] w-full overflow-hidden"
              role="img"
              aria-label="近 30 天体重变化平滑折线图"
            >
              <defs>
                <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2dd4a8" stopOpacity="0.34" />
                  <stop offset="75%" stopColor="#2dd4a8" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#2dd4a8" stopOpacity="0" />
                </linearGradient>
                <linearGradient
                  id={strokeGradId}
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#1eb88f" />
                  <stop offset="55%" stopColor="#2dd4a8" />
                  <stop offset="100%" stopColor="#6cf0cb" />
                </linearGradient>
              </defs>

              <line
                x1="8"
                y1={chartGeometry.padTop}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.padTop}
                stroke="rgba(196, 203, 224, 0.09)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <line
                x1="8"
                y1={chartGeometry.baselineY}
                x2={chartGeometry.width - 8}
                y2={chartGeometry.baselineY}
                stroke="rgba(196, 203, 224, 0.1)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />

              <path d={chartGeometry.areaPath} fill={`url(#${areaGradId})`} />

              <path
                d={chartGeometry.linePath}
                fill="none"
                stroke={`url(#${strokeGradId})`}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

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
                        fill="rgba(45, 212, 168, 0.24)"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? '4' : '2.6'}
                      fill={isActive ? '#f7f8fc' : '#2dd4a8'}
                      stroke="#131621"
                      strokeWidth="1.8"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#98a2be]">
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
