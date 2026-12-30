'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import type { VocabDeckKey } from '@/types/compound';
import { importVocabCards } from '@/lib/v2/client';
import { useV2 } from '../context';
import { Button, SectionLabel } from '../ui';

const STARTER_PACK_META: ReadonlyArray<{ key: VocabDeckKey; label: string; count: number }> = [
  { key: 'cet4', label: '四级核心', count: 12 },
  { key: 'coding', label: '编程', count: 12 },
  { key: 'tweet', label: '推文', count: 12 },
  { key: 'daily', label: '日常', count: 12 },
];

export function StarterVocabPacksBlock({
  onImported,
}: {
  onImported: () => void;
}) {
  const { toast } = useV2();
  const [loadingKey, setLoadingKey] = useState<VocabDeckKey | 'all' | null>(null);

  async function loadPack(deckKey: VocabDeckKey) {
    if (loadingKey) return;
    setLoadingKey(deckKey);
    try {
      const { STARTER_VOCAB_PACK_CARDS } = await import(
        '@/components/english/starter-vocab-packs'
      );
      const cards = STARTER_VOCAB_PACK_CARDS[deckKey] ?? [];
      const res = await importVocabCards(deckKey, cards);
      if (!res.ok) {
        toast(`载入词包失败：${res.error}`, 'error');
        return;
      }
      toast(
        `已导入 ${res.data.inserted_count} 个，跳过 ${res.data.skipped_count} 个（重复）`,
        'success',
      );
      onImported();
    } catch {
      toast('载入预置词包失败，请重试', 'error');
    } finally {
      setLoadingKey(null);
    }
  }

  async function loadAllPacks() {
    if (loadingKey) return;
    setLoadingKey('all');
    try {
      const { STARTER_VOCAB_PACK_CARDS } = await import(
        '@/components/english/starter-vocab-packs'
      );
      let insertedTotal = 0;
      let skippedTotal = 0;
      for (const pack of STARTER_PACK_META) {
        const cards = STARTER_VOCAB_PACK_CARDS[pack.key] ?? [];
        const res = await importVocabCards(pack.key, cards);
        if (!res.ok) {
          toast(`载入「${pack.label}」失败：${res.error}`, 'error');
          if (insertedTotal > 0) onImported();
          return;
        }
        insertedTotal += res.data.inserted_count;
        skippedTotal += res.data.skipped_count;
      }
      toast(`已导入 ${insertedTotal} 个，跳过 ${skippedTotal} 个（重复）`, 'success');
      onImported();
    } catch {
      toast('载入预置词包失败，请重试', 'error');
    } finally {
      setLoadingKey(null);
    }
  }

  return (
    <section aria-label="预置词包" className="space-y-2.5">
      <SectionLabel
        action={
          <Button
            size="md"
            variant="ghost"
            loading={loadingKey === 'all'}
            disabled={loadingKey !== null}
            onClick={() => void loadAllPacks()}
            className="px-3 text-v2-accent-ink"
          >
            全部载入 48 词
          </Button>
        }
      >
        预置词包（48 词）
      </SectionLabel>
      <ul className="divide-y divide-v2-line border-y border-v2-line">
        {STARTER_PACK_META.map((pack) => (
          <li key={pack.key} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <span className="text-[14px] font-medium text-v2-ink">{pack.label}</span>
              <span className="v2-num ml-2 text-[12px] text-v2-ink-3">{pack.count} 词</span>
            </div>
            <Button
              size="md"
              variant="secondary"
              icon={<Download className="h-4 w-4" />}
              loading={loadingKey === pack.key}
              disabled={loadingKey !== null}
              onClick={() => void loadPack(pack.key)}
            >
              一键载入
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
