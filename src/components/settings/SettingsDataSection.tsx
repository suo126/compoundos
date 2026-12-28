'use client';

import type { RefObject } from 'react';
import {
  Copy,
  Download,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { SystemDiagnostics } from '@/types/compound';
import type { RestorePreviewState } from './constants';

export interface SettingsDataSectionProps {
  diagnostics: SystemDiagnostics | null;
  pinProtected: boolean;
  exportingJson: boolean;
  exportingAnki: boolean;
  restoringJson: boolean;
  lockingSession: boolean;
  restorePreview: RestorePreviewState | null;
  restoreInputRef: RefObject<HTMLInputElement | null>;
  onExportFullBackupJson: () => Promise<void>;
  onSelectBackupFile: (file: File | null) => Promise<void>;
  onConfirmRestoreBackup: () => Promise<void>;
  onCancelRestorePreview: () => void;
  onExportAllAnkiCsv: () => Promise<void>;
  onResetTimers: () => void;
  onResetDefaults: () => void;
  onLockWorkbench: () => Promise<void>;
  onCopyEnvKeys: (envKeys: string) => Promise<void>;
}

export function SettingsDataSection({
  pinProtected,
  exportingJson,
  exportingAnki,
  restoringJson,
  lockingSession,
  restorePreview,
  restoreInputRef,
  onExportFullBackupJson,
  onSelectBackupFile,
  onConfirmRestoreBackup,
  onCancelRestorePreview,
  onExportAllAnkiCsv,
  onResetTimers,
  onResetDefaults,
  onLockWorkbench,
  onCopyEnvKeys,
}: SettingsDataSectionProps) {
  return (
    <div className="space-y-5">
      {/* 4A. Data Export & Snapshot */}
      <div>
        <h3 className="text-sm font-bold text-ink">
          个人数据资产导出与快照备份
        </h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          你的所有复利流水、词卡、路线图、书架与力量训练数据均可随时无损迁出
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="tactile-well flex flex-col justify-between gap-3 rounded-xl p-3.5">
            <div>
              <span className="text-xs font-bold text-ink">
                全站 JSON 数据快照
              </span>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                打包导出战利品、专注记录、词库、编程课题、书架、健身日志与工作台偏好。
              </p>
            </div>
            <button
              type="button"
              disabled={exportingJson}
              onClick={() => void onExportFullBackupJson()}
              className="btn-secondary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              {exportingJson ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 text-amber-ink" />
              )}
              <span>下载 JSON 完整备份</span>
            </button>

            <div className="border-t border-hairline pt-2.5">
              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) =>
                  void onSelectBackupFile(e.target.files?.[0] ?? null)
                }
              />
              {!restorePreview ? (
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-hairline-strong bg-[var(--surface-tint-soft)] px-3 text-[11.5px] font-medium text-ink transition-colors hover:border-mint-accent/45 hover:text-ink"
                >
                  <Upload className="h-3.5 w-3.5 text-mint-ink" />
                  <span>导入 JSON 快照并预览恢复</span>
                </button>
              ) : (
                <div className="space-y-2 rounded-lg border border-mint-accent/35 bg-mint-accent/[0.07] p-2.5">
                  <p className="text-[11px] font-semibold text-mint-ink">
                    已校验「{restorePreview.fileName}」· 共{' '}
                    {restorePreview.totalRows} 条记录
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={restoringJson}
                      onClick={() => void onConfirmRestoreBackup()}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-mint-accent px-2.5 text-[11.5px] font-bold text-[var(--ink-dark)] hover:brightness-105 disabled:opacity-60"
                    >
                      {restoringJson ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      <span>确认幂等恢复</span>
                    </button>
                    <button
                      type="button"
                      disabled={restoringJson}
                      onClick={onCancelRestorePreview}
                      className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-hairline-strong px-2.5 text-[11.5px] text-ink hover:text-ink"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="tactile-well flex flex-col justify-between gap-3 rounded-xl p-3.5">
            <div>
              <span className="text-xs font-bold text-ink">
                英语全库 Anki 记忆卡包
              </span>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                导出包含四级、技术、推文与日常全部分池的 UTF-8 BOM 标准 CSV 文件。
              </p>
            </div>
            <button
              type="button"
              disabled={exportingAnki}
              onClick={() => void onExportAllAnkiCsv()}
              className="btn-secondary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              {exportingAnki ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 text-sky-ink" />
              )}
              <span>导出全库 Anki CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4B. Local Maintenance */}
      <div className="border-t border-hairline pt-4">
        <h3 className="text-sm font-bold text-ink">
          本地缓存维护与恢复默认
        </h3>
        <div className="mt-2.5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onResetTimers}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
          >
            <RotateCcw className="h-3.5 w-3.5 text-sky-ink" />
            <span>重置本地计时器状态</span>
          </button>

          <button
            type="button"
            onClick={onResetDefaults}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
          >
            <RotateCcw className="h-3.5 w-3.5 text-amber-ink" />
            <span>恢复推荐默认参数</span>
          </button>
        </div>
      </div>

      {/* 4C. PIN Security & Session Lock */}
      <div className="border-t border-hairline pt-4">
        <h3 className="text-sm font-bold text-ink">访问安全与 PIN 会话锁</h3>
        <div className="tactile-well mt-2.5 flex flex-col gap-3 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck
                className={`h-4 w-4 shrink-0 ${
                  pinProtected ? 'text-mint-ink' : 'text-amber-ink'
                }`}
              />
              <span className="text-xs font-bold text-ink">
                {pinProtected
                  ? 'PIN 访问保护已启用（HttpOnly 会话）'
                  : '当前为免密本地模式（未配置 APP_ACCESS_PIN）'}
              </span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
              {pinProtected
                ? '在公共设备上使用完毕后，可随时锁定工作台并清除当前登录凭证。'
                : '公网部署时建议在服务端环境变量设置 APP_ACCESS_PIN 开启个人锁屏保护。'}
            </p>
          </div>

          {pinProtected ? (
            <button
              type="button"
              disabled={lockingSession}
              onClick={() => void onLockWorkbench()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs text-coral-ink sm:min-h-0 sm:h-9"
            >
              {lockingSession ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-coral-ink" />
              )}
              <span>立即锁定工作台</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onCopyEnvKeys('APP_ACCESS_PIN')}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              <Copy className="h-3.5 w-3.5 text-amber-ink" />
              <span>复制 APP_ACCESS_PIN</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
