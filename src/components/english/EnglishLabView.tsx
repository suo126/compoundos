'use client';

import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SettingsSectionTab, ToastTone, VocabDeckKey } from '@/types/compound';
import { V12_ASSETS } from '@/lib/page-registry';
import { clearEnglishLabLocalAuth } from '@/lib/learning-loop-storage';
import { copyTextToClipboard } from '@/lib/ui-meta';
import { V12IconThumb } from '@/components/page-chrome/PastelBentoGrid';

export interface EnglishLabViewProps {
  hasEnglishLabUrl: boolean;
  englishLabLaunchUrl: string;
  englishLabNote: string;
  labLocalAuthCode: string;
  setLabLocalAuthCode: (next: string) => void;
  onOpenSettings?: (section?: SettingsSectionTab, focusEnglishUrl?: boolean) => void;
  onOpenImportModal: (deck: VocabDeckKey) => void;
  onOpenEnglishSite: () => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

export function EnglishLabView({
  hasEnglishLabUrl,
  englishLabLaunchUrl,
  englishLabNote,
  labLocalAuthCode,
  setLabLocalAuthCode,
  onOpenSettings,
  onOpenImportModal,
  onOpenEnglishSite,
  onToast,
}: EnglishLabViewProps) {
  const [showLabAuthInput, setShowLabAuthInput] = useState(false);
  const [revealLabAuth, setRevealLabAuth] = useState(false);
  const [copiedLabAuth, setCopiedLabAuth] = useState(false);

  return (
    <div
      role="tabpanel"
      id="english-view-panel-lab"
      aria-labelledby="english-view-tab-lab"
      className="min-w-0 space-y-3.5"
    >
      <section
        aria-label="实验精学区 CET-4 Lab 直达卡"
        className="flex min-w-0 flex-col justify-between gap-3.5 rounded-[20px] border border-sky-accent/25 bg-[var(--v12-bento-sky)] p-4 shadow-[0_4px_20px_rgba(29,62,66,0.05)]"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-3">
              <V12IconThumb
                src={V12_ASSETS.iconLabFlask}
                tone="sky"
                size="sm"
              />
              <div>
                <h2 className="text-sm font-extrabold text-ink">
                  实验精学区 · CET-4 Lab
                </h2>
                <p className="text-[11px] font-medium text-ink-2">
                  语境听读挖词 · JSON/MD 词卡一键回流本地 SRS
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowLabAuthInput((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[32px] ${
                labLocalAuthCode
                  ? 'border border-mint-accent/40 bg-mint-accent/14 text-mint-ink'
                  : 'btn-secondary text-ink-2'
              }`}
            >
              <KeyRound
                className={`h-3 w-3 shrink-0 ${
                  labLocalAuthCode ? 'text-mint-ink' : 'text-amber-ink'
                }`}
              />
              <span>
                {labLocalAuthCode
                  ? '本机认证码已存 · 打开自动解锁'
                  : '本机认证码'}
              </span>
            </button>
          </div>

          <p className="text-xs leading-relaxed text-ink-2">
            {englishLabNote ||
              '在实验精学区完成语境听读与挖词后，将导出的 JSON / Markdown 语境词卡一键粘入 CompoundOS 词库与本地 SRS。'}
          </p>

          {labLocalAuthCode && (
            <p className="flex items-center gap-1.5 rounded-xl border border-mint-accent/28 bg-mint-accent/[0.08] px-3 py-1.5 text-[11px] font-medium text-mint-ink">
              <Check
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-mint-ink"
              />
              <span>
                已开启认证码直达：点击「进入实验精学区」将通过浏览器本地 Hash 自动解锁（不经过服务端）。
              </span>
            </p>
          )}

          {showLabAuthInput && (
            <div className="tactile-well space-y-2 rounded-xl p-3">
              <div className="flex items-center gap-1.5">
                <input
                  type={revealLabAuth ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={labLocalAuthCode}
                  onChange={(e) => setLabLocalAuthCode(e.target.value)}
                  placeholder="仅填你自己的实验区认证码（留空亦可）"
                  aria-label="实验精学区本地认证码"
                  className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-lg px-2.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setRevealLabAuth((v) => !v)}
                  aria-label={revealLabAuth ? '隐藏认证码' : '显示认证码'}
                  className="btn-secondary flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-lg text-ink-2 sm:min-h-[36px] sm:min-w-[36px]"
                >
                  {revealLabAuth ? (
                    <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
                  ) : (
                    <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                </button>
                {labLocalAuthCode && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextToClipboard(labLocalAuthCode);
                      if (ok) {
                        setCopiedLabAuth(true);
                        window.setTimeout(() => setCopiedLabAuth(false), 1800);
                        onToast('已复制本地认证码', undefined, 'success');
                      } else {
                        onToast('复制失败，请手动复制', undefined, 'error');
                      }
                    }}
                    className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1 rounded-lg px-2.5 text-[11px] sm:min-h-[36px]"
                  >
                    {copiedLabAuth ? (
                      <Check
                        aria-hidden="true"
                        className="h-3 w-3 text-mint-ink"
                      />
                    ) : (
                      <Copy aria-hidden="true" className="h-3 w-3" />
                    )}
                    <span>{copiedLabAuth ? '已复制' : '复制'}</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10.5px] leading-snug text-ink-muted">
                  认证码仅存于当前标签页 sessionStorage，PIN 锁定或关闭即清除，绝不上传服务端。
                </p>
                {labLocalAuthCode && (
                  <button
                    type="button"
                    onClick={() => {
                      clearEnglishLabLocalAuth();
                      setRevealLabAuth(false);
                      onToast('已清除本机实验区认证码');
                    }}
                    className="btn-tertiary inline-flex min-h-[38px] shrink-0 touch-manipulation items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-coral-ink hover:bg-coral-accent/14 sm:min-h-[30px]"
                  >
                    <Trash2 aria-hidden="true" className="h-3 w-3" />
                    <span>清除本机认证码</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasEnglishLabUrl ? (
            <a
              href={englishLabLaunchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-sky inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold sm:min-h-[36px]"
            >
              <span>
                {labLocalAuthCode
                  ? '进入实验精学区 · 自动解锁'
                  : '进入实验精学区'}
              </span>
              <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onOpenSettings?.('focus', true)}
              className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 px-3 text-xs sm:min-h-[36px]"
            >
              <Settings2
                aria-hidden="true"
                className="h-3.5 w-3.5 text-amber-ink"
              />
              <span>配置实验区网址</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenImportModal('cet4')}
            className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-[36px]"
          >
            <Upload
              aria-hidden="true"
              className="h-3.5 w-3.5 text-mint-ink"
            />
            <span>导入实验区 JSON / MD 词卡</span>
          </button>

          <button
            type="button"
            onClick={onOpenEnglishSite}
            className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-[36px]"
          >
            <span>去四级刷词站</span>
            <ArrowUpRight
              aria-hidden="true"
              className="h-3.5 w-3.5 text-sky-ink"
            />
          </button>

          {labLocalAuthCode && !showLabAuthInput && (
            <button
              type="button"
              onClick={() => {
                clearEnglishLabLocalAuth();
                setRevealLabAuth(false);
                onToast('已清除本机实验区认证码');
              }}
              className="btn-tertiary inline-flex min-h-[40px] touch-manipulation items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold text-coral-ink hover:bg-coral-accent/14 sm:min-h-[36px]"
            >
              <Trash2 aria-hidden="true" className="h-3 w-3" />
              <span>清除本机认证码</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
