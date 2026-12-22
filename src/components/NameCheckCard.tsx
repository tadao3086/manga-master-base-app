// 話の画面の「整合性チェック」カード：①テキストネーム・②画像ネーム・③完成原稿ごとに、状態の一行とボタン1つ
import { nameCheckState } from '../db/nameCheck';
import type { Episode } from '../db/types';
import { CHECK_KINDS, STAGE_MARK, STAGE_NAME, STAGE_OF, summaryLine, type CheckKind } from '../lib/nameCheck';
import { navigate } from '../lib/router';
import { requestNameCheck } from '../pages/NameCheck';
import { Card, useAsync } from './ui';

function StageRow({ ep, kind }: { ep: Episode; kind: CheckKind }) {
  const { data } = useAsync(() => nameCheckState(ep, kind), [ep.id, ep.updatedAt, kind]);
  const stage = STAGE_OF[kind];
  const keys = Object.keys(ep.official ?? {});
  const hasText = keys.some((k) => k.startsWith('textname|'));
  const ready = stage === 1 ? hasText : hasText || keys.some((k) => k.startsWith('imagename|'));
  const go = `/episodes/${ep.id}/${kind}`;
  let line = '';
  let cls = 'check-card-line';
  let btn: { label: string; go: () => void } | null = null;
  if (!data) line = '読み込み中…';
  else if (data.kind === 'none') {
    line = ready ? 'まだチェックしていません' : stage === 1 ? 'テキストネームの正式版ができたら、チェックを頼めます' : 'テキストネームか画像ネームの正式版ができたら、チェックを頼めます';
    if (ready) btn = { label: 'チェックを頼む', go: () => requestNameCheck(ep.workId, ep.id, kind) };
  } else if (data.kind === 'requested') {
    line = data.sent ? '依頼しました。AIの返事を振り分け窓口に取り込むと、結果が見られます' : stage === 1 ? '依頼文を作りました。コピーしてAIに送ってください' : '依頼文を作りました。絵と一緒にClaudeに送ってください';
    btn = { label: '依頼を開く', go: () => navigate(`/requests/${data.requestId}`) };
  } else if (data.kind === 'result') {
    line = summaryLine(data.res.findings) + (data.left < data.res.findings.length ? `・残り${data.left}件` : '');
    btn = { label: '結果を見る', go: () => navigate(`${go}/${data.item.id}`) };
  } else if (data.changed) {
    line = 'チェックのあとで変わったページがあります';
    btn = { label: 'もう一度チェックを頼む', go: () => requestNameCheck(ep.workId, ep.id, kind) };
  } else {
    cls += ' ok';
    line = `✓ チェック済み${data.pages.length ? `（${data.pages.join('・')}ページが新しい版）` : data.res.clean ? '（食い違いなし）' : ''}`;
    btn = { label: '結果を見る', go: () => navigate(`${go}/${data.item.id}`) };
  }
  return (
    <div className="check-stage">
      <p className="check-stage-name">
        {STAGE_MARK[stage]} {STAGE_NAME[stage]}
      </p>
      <p className={cls}>{line}</p>
      {btn && (
        <button className="btn wide" onClick={btn.go}>
          {btn.label}
        </button>
      )}
    </div>
  );
}

export default function NameCheckCard({ ep }: { ep: Episode }) {
  return (
    <Card title="整合性チェック">
      {CHECK_KINDS.map((k) => (
        <StageRow key={k} ep={ep} kind={k} />
      ))}
    </Card>
  );
}
