// 話の画面の「整合性チェック（テキストネーム）」カード：状態の一行と、幅いっぱいのボタン1つ
import { nameCheckState } from '../db/nameCheck';
import type { Episode } from '../db/types';
import { summaryLine } from '../lib/nameCheck';
import { navigate } from '../lib/router';
import { requestNameCheck } from '../pages/NameCheck';
import { Card, useAsync } from './ui';

export default function NameCheckCard({ ep }: { ep: Episode }) {
  const { data } = useAsync(() => nameCheckState(ep), [ep.id, ep.updatedAt]);
  const hasText = Object.keys(ep.official ?? {}).some((k) => k.startsWith('textname|'));
  let line = '';
  let cls = 'check-card-line';
  let btn: { label: string; go: () => void } | null = null;
  if (!data) line = '読み込み中…';
  else if (data.kind === 'none') {
    line = hasText ? 'まだチェックしていません' : 'テキストネームの正式版ができたら、チェックを頼めます';
    if (hasText) btn = { label: 'チェックを頼む', go: () => requestNameCheck(ep.workId, ep.id) };
  } else if (data.kind === 'requested') {
    line = data.sent ? '依頼しました。AIの返事を振り分け窓口に取り込むと、結果が見られます' : '依頼文を作りました。コピーしてAIに送ってください';
    btn = { label: '依頼を開く', go: () => navigate(`/requests/${data.requestId}`) };
  } else if (data.kind === 'result') {
    line = summaryLine(data.res.findings) + (data.left < data.res.findings.length ? `・残り${data.left}件` : '');
    btn = { label: '結果を見る', go: () => navigate(`/episodes/${ep.id}/namecheck/${data.item.id}`) };
  } else if (data.changed) {
    line = 'チェックのあとで変わったページがあります';
    btn = { label: 'もう一度チェックを頼む', go: () => requestNameCheck(ep.workId, ep.id) };
  } else {
    cls += ' ok';
    line = `✓ チェック済み${data.pages.length ? `（${data.pages.join('・')}ページが新しい版）` : data.res.clean ? '（食い違いなし）' : ''}`;
    btn = { label: '結果を見る', go: () => navigate(`/episodes/${ep.id}/namecheck/${data.item.id}`) };
  }
  return (
    <Card title="整合性チェック（テキストネーム）">
      <p className={cls}>{line}</p>
      {btn && (
        <button className="btn wide" onClick={btn.go}>
          {btn.label}
        </button>
      )}
    </Card>
  );
}
