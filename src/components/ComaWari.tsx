// コマ割り（MANGA BLOCKING）への入り口（0.65.0〜）：テキストネームを採用したページから、1ページずつでも進められる
import { useState } from 'react';
import { createRequest } from '../db/requests';
import type { Episode } from '../db/types';
import { navigate } from '../lib/router';
import { toast } from './ui';

/** コマ割りの下書きの依頼を作って開く。page が null なら、テキストネームを採用済みのページ全部 */
export async function openComaWari(ep: Pick<Episode, 'id' | 'workId'>, page: number | null): Promise<void> {
  try {
    const r = await createRequest({ workId: ep.workId, episodeId: ep.id, page, purpose: 'namedraft' });
    navigate(`/requests/${r.id}`);
  } catch (e) {
    toast(String((e as Error).message), 'error');
  }
}

export function ComaWariButton({ ep, page, className, label }: { ep: Pick<Episode, 'id' | 'workId'>; page: number | null; className: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      disabled={busy}
      aria-label={label ? undefined : `${page}ページのコマ割りを作る`}
      onClick={async () => {
        setBusy(true);
        await openComaWari(ep, page);
        setBusy(false);
      }}
    >
      {label ?? 'このページのコマ割りを作る'}
    </button>
  );
}

/** ページの画面のカード：テキストネームを採用したら「次はコマ割り」と分かるようにする */
export function ComaWariCard({ ep, page, hasImage }: { ep: Episode; page: number; hasImage: boolean }) {
  return (
    <section id="coma-wari" className="next-step-bar coma-card" aria-label="次はコマ割り">
      <p className="next-line">{hasImage ? 'コマ割り（MANGA BLOCKING）' : '次は コマ割り（MANGA BLOCKING）'}</p>
      <p className="small next-hint">
        {hasImage
          ? 'このページには、もう画像ネームの案があります。コマ割りから作り直したいときに押してください（いまの案は消えません）。'
          : 'ほかのページのテキストネームが残っていても、このページはもうコマ割りに進めます。できた下書きは、棒人間のまま MANGA BLOCKING で動かせます。'}
      </p>
      <ComaWariButton ep={ep} page={page} className={hasImage ? 'btn wide' : 'btn primary wide'} />
      <p className="muted small next-hint">押すと、{page}ページだけの下書きをAIに頼む文ができます。答えを振り分け窓口に入れて MANGA BLOCKING へ渡すと、同じ話の作品に {page}ページとして入ります。</p>
    </section>
  );
}
