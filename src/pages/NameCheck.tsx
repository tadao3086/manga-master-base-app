// 整合性チェックの結果：指摘ごとに「採用・見送る・手で直す」を決め、採用したものをテキストネーム（②③では画像ネームのプロンプトも）に反映する
// 上のタブで ①テキストネーム・②画像ネーム・③完成原稿 を切り替える
import { useState } from 'react';
import { applyCheckFixes, fixKindOf, fixTargetLabel, loadCheckScreen, markHandFixed, pendingFixes, saveCheckReview } from '../db/nameCheck';
import { createRequest } from '../db/requests';
import { getEpisode } from '../db/manga';
import { CHECK_KINDS, SEVERITIES, STAGE_MARK, STAGE_NAME, STAGE_OF, checkKindLabel, countBySeverity, type CheckKind, type Finding, type Severity } from '../lib/nameCheck';
import type { CheckReview } from '../db/types';
import { navigate } from '../lib/router';
import { Card, Confirm, Modal, fmtDate, toast, useAsync } from '../components/ui';

const SEV_CLASS: Record<Severity, string> = { 要修正: 'sev-fix', 注意: 'sev-warn', 確認: 'sev-ask' };
const SKIP_LABEL: Record<NonNullable<CheckReview['reason']>, string> = { intended: 'わざと', later: '後で直す', other: 'その他' };

export async function requestNameCheck(workId: string, episodeId: string, kind: CheckKind = 'namecheck') {
  try {
    const r = await createRequest({ workId, episodeId, purpose: kind });
    navigate(`/requests/${r.id}`);
  } catch (e) {
    toast(String((e as Error).message), 'error');
  }
}

/** ①②③の切り替え */
function StageTabs({ episodeId, kind }: { episodeId: string; kind: CheckKind }) {
  return (
    <div className="check-tabs" role="tablist" aria-label="チェックの段階">
      {CHECK_KINDS.map((k) => (
        <button key={k} role="tab" aria-selected={k === kind} className={k === kind ? 'pick on' : 'pick'} onClick={() => k !== kind && navigate(`/episodes/${episodeId}/${k}`, { replace: true })}>
          {STAGE_MARK[STAGE_OF[k]]} {STAGE_NAME[STAGE_OF[k]]}
        </button>
      ))}
    </div>
  );
}

/** まだ結果がない段階：頼むボタン */
function NoResult({ episodeId, kind }: { episodeId: string; kind: CheckKind }) {
  const { data: ep } = useAsync(() => getEpisode(episodeId), [episodeId]);
  const stage = STAGE_OF[kind];
  return (
    <div className="stack check-screen">
      <div className="ep-head">
        <button className="link-btn" onClick={() => navigate(`/episodes/${episodeId}`)}>
          {ep ? `第${ep.number}話に戻る` : '話の画面に戻る'}
        </button>
        <h2 className="ep-title">
          整合性チェック <span className="ep-sub">{STAGE_NAME[stage]}</span>
        </h2>
      </div>
      <StageTabs episodeId={episodeId} kind={kind} />
      <Card>
        <p>{STAGE_NAME[stage]}のチェックの結果は、まだありません。</p>
        <p className="muted small">
          {stage === 1
            ? 'テキストネームの正式版を、漫画として見てもらいます。'
            : `${stage === 2 ? 'MANGA BLOCKINGで作った画像ネーム' : '作画した完成原稿'}の絵をClaudeに添えて、テキストネームと画像ネームのプロンプトと見比べてもらいます。直す所は、直した文（修正案）と一緒に返ってきます。`}
        </p>
        {ep && (
          <button className="btn primary wide" onClick={() => requestNameCheck(ep.workId, ep.id, kind)}>
            チェックを頼む
          </button>
        )}
      </Card>
    </div>
  );
}

export default function NameCheckView({ episodeId, itemId, kind = 'namecheck' }: { episodeId: string; itemId?: string; kind?: CheckKind }) {
  // 結果がないときの null と、読み込み中の null を分けるため、包んで返す
  const { data: got, error, reload } = useAsync(async () => ({ screen: await loadCheckScreen(episodeId, itemId, kind) }), [episodeId, itemId, kind]);
  const [cat, setCat] = useState('');
  const [skipping, setSkipping] = useState<Finding | null>(null);
  const [editing, setEditing] = useState<Finding | null>(null);
  const [applying, setApplying] = useState(false);
  const [manualNote, setManualNote] = useState<string[] | null>(null);

  if (error) return <p className="error">{error}</p>;
  if (got === null) return <p className="muted">読み込み中…</p>;
  const data = got.screen;
  if (!data && !itemId) return <NoResult episodeId={episodeId} kind={kind} />;
  if (!data)
    return (
      <div className="empty">
        <p>整合性チェックの結果が見つかりません。</p>
        <button className="btn primary" onClick={() => navigate(`/episodes/${episodeId}`, { replace: true })}>
          話の画面へ
        </button>
      </div>
    );

  const { item, res, ep, work, lastNo, lastImageNo } = data;
  const ck = data.kind;
  const stage = STAGE_OF[ck];
  const review = item.checkReview ?? {};
  const counts = countBySeverity(res.findings);
  const cats = [...new Set(res.findings.map((f) => f.category).filter(Boolean))];
  const shown = res.findings.filter((f) => !cat || f.category === cat);
  const pend = pendingFixes(res, review);
  const pendCount = [...pend.values()].reduce((n, l) => n + l.length, 0);

  const save = async (f: Finding, r: CheckReview | null) => {
    try {
      const next = await saveCheckReview(item.id, f.key, r);
      if (next.checkDoneAt && !item.checkDoneAt) toast('すべての指摘を決めました。この話は「チェック済み」です');
      window.dispatchEvent(new Event('mmb-inbox-changed'));
      reload();
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };

  // 反映の確認に出す文（「1ページが第2版になります」）
  const pageLines = [...pend.entries()]
    .sort((a, b) => (a[0] ?? 9999) - (b[0] ?? 9999))
    .flatMap(([p, list]) => {
      const nos = list.map((f) => f.no).join('・');
      if (!p) return [`場所のページが分からない指摘（${nos}）は、手で直す扱いになります。`];
      if (stage === 1) {
        const n = lastNo[p];
        return [n === null || n === undefined ? `${p}ページは正式版のテキストネームがないので、指摘${nos}は手で直す扱いになります。` : `${p}ページが第${n + 1}版になります（指摘${nos}）。`];
      }
      // ②③：直す資料ごと（書いていなければ、テキストネーム→画像ネームの順に探す）
      const out: string[] = [];
      for (const [k, name, last] of [
        ['textname', 'テキストネーム', lastNo],
        ['imagename', '画像ネームのプロンプト', lastImageNo],
      ] as const) {
        const own = list.filter((f) => fixKindOf(f, ck) === k).map((f) => f.no);
        if (!own.length) continue;
        const n = last[p];
        out.push(n === null || n === undefined ? `${p}ページは正式版の${name}がないので、指摘${own.join('・')}は手で直す扱いになります。` : `${p}ページの${name}が第${n + 1}版になります（指摘${own.join('・')}）。`);
      }
      const auto = list.filter((f) => fixKindOf(f, ck) === 'auto').map((f) => f.no);
      if (auto.length) out.push(`${p}ページの指摘${auto.join('・')}は、テキストネームか画像ネームのプロンプトの、修正前の文がある方を直します。`);
      return out;
    });

  return (
    <div className="stack check-screen">
      <div className="ep-head">
        <button className="link-btn" onClick={() => navigate(`/episodes/${ep.id}`)}>
          第{ep.number}話に戻る
        </button>
        <h2 className="ep-title">
          {work?.title ?? '作品？'} 第{ep.number}話 <span className="ep-sub">{checkKindLabel(ck)}</span>
        </h2>
        <p className="muted small">
          {item.sourceAi}・{fmtDate(item.createdAt)}に受け取り
        </p>
      </div>
      <StageTabs episodeId={ep.id} kind={ck} />

      {item.checkDoneAt && (
        <Card>
          <p className="check-done">✓ チェック済み{item.checkPages?.length ? `（${item.checkPages.join('・')}ページが新しい版）` : ''}</p>
          <p className="muted small">もう一度見てもらうと、直した所が新しい食い違いを生んでいないかを先に確かめてもらえます。見送った指摘は、くり返さないよう頼みます。</p>
          <button className="btn wide" onClick={() => requestNameCheck(ep.workId, ep.id, ck)}>
            もう一度チェックを頼む
          </button>
        </Card>
      )}

      {res.clean ? (
        <Card>
          <p>食い違いは見つかりませんでした。</p>
        </Card>
      ) : res.findings.length === 0 ? (
        <Card>
          <p className="warn-text small">指摘を読み取れませんでした。AIの返事が決まった形（「## 指摘1」と「- 場所:」などの行）になっていない可能性があります。振り分け窓口で全文を読んで確かめてください。</p>
          <button className="btn small" onClick={() => navigate('/inbox')}>
            振り分け窓口を開く
          </button>
        </Card>
      ) : (
        <>
          <div className="check-counts" aria-label="指摘の数">
            {SEVERITIES.map((s) => (
              <div key={s} className={`check-count ${SEV_CLASS[s]}`}>
                <span className="check-count-n">{counts[s]}</span>
                <span className="check-count-l">{s}</span>
              </div>
            ))}
          </div>

          {cats.length > 1 && (
            <label className="field">
              <span className="field-label">分類で絞りこむ</span>
              <select className="input" aria-label="分類で絞りこむ" value={cat} onChange={(e) => setCat(e.target.value)}>
                <option value="">すべての分類（{res.findings.length}件）</option>
                {cats.map((c) => (
                  <option key={c} value={c}>
                    {c}（{res.findings.filter((f) => f.category === c).length}件）
                  </option>
                ))}
              </select>
            </label>
          )}

          {shown.map((f) => (
            <FindingCard
              key={f.key}
              f={f}
              r={review[f.key]}
              target={fixTargetLabel(f, ck)}
              hand={fixKindOf(f, ck) === 'manual'}
              onAdopt={() => save(f, { status: 'adopt' })}
              onSkip={() => setSkipping(f)}
              onEdit={() => setEditing(f)}
              onIntended={() => save(f, { status: 'skip', reason: 'intended' })}
              onHandFixed={async () => {
                try {
                  await markHandFixed(item.id, f.key);
                  window.dispatchEvent(new Event('mmb-inbox-changed'));
                  reload();
                } catch (e) {
                  toast(String((e as Error).message), 'error');
                }
              }}
              onUndo={() => save(f, null)}
              onOpenPage={
                f.page && f.target !== 'blocking'
                  ? () => navigate(`/episodes/${ep.id}/p/${f.page}/${f.target === 'art' ? 'finalart' : f.target === 'imagename' ? 'imagename' : 'textname'}`)
                  : undefined
              }
            />
          ))}

          {res.questions.length > 0 && (
            <Card title="AIが確認したいこと">
              <ul className="check-questions">
                {res.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
              <p className="muted small">答えが必要なときは、AIとの会話で答えてください（ここでは何も変わりません）。</p>
            </Card>
          )}

        </>
      )}

      {pendCount > 0 && (
        <div className="check-apply-bar">
          <button className="btn primary wide" onClick={() => setApplying(true)}>
            採用した{pendCount}件を{stage === 1 ? 'テキストネームに' : ''}反映
          </button>
        </div>
      )}

      {skipping && (
        <Modal title="見送る理由" onClose={() => setSkipping(null)}>
          <p className="muted small">「わざと」を選ぶと、次にチェックを頼むときの「わざとの所」に自動で入ります。</p>
          <div className="row-btns">
            {(Object.keys(SKIP_LABEL) as NonNullable<CheckReview['reason']>[]).map((k) => (
              <button
                key={k}
                className="btn"
                onClick={async () => {
                  const f = skipping;
                  setSkipping(null);
                  await save(f, { status: 'skip', reason: k });
                }}
              >
                {SKIP_LABEL[k]}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {editing && <EditModal f={editing} r={review[editing.key]} onClose={() => setEditing(null)} onSave={async (text) => (setEditing(null), await save(editing, { status: 'adopt', text }))} />}

      {applying && (
        <Confirm
          title={stage === 1 ? 'テキストネームに反映しますか？' : '採用した指摘を反映しますか？'}
          message={
            <>
              {pageLines.map((l) => (
                <p key={l}>{l}</p>
              ))}
              <p className="muted small">いまの正式版の中の「修正前」の文を「修正案」に置き換えた新しい版を作り、正式版にします。前の版は残るので、いつでも戻せます。</p>
            </>
          }
          okLabel="反映する"
          onClose={() => setApplying(false)}
          onOk={async () => {
            try {
              const out = await applyCheckFixes(item.id);
              setApplying(false);
              const made = [
                ...out.pages.map((p) => `${p.page}ページ${stage === 1 ? '' : 'のテキストネーム'}が第${p.no}版`),
                ...out.imagePages.map((p) => `${p.page}ページの画像ネームが第${p.no}版`),
              ];
              toast(made.length ? `${made.join('、')}になりました` : '自動では置き換えられませんでした。手で直してください');
              if (out.manual.length) setManualNote(out.manual);
              window.dispatchEvent(new Event('mmb-inbox-changed'));
              reload();
            } catch (e) {
              toast(String((e as Error).message), 'error');
              setApplying(false);
            }
          }}
        />
      )}

      {manualNote && (
        <Modal title="手で直してほしい所があります" onClose={() => setManualNote(null)}>
          <p>
            指摘{manualNote.map((k) => res.findings.find((f) => f.key === k)?.no ?? k).join('・')}は、「修正前」の文がいまの{stage === 1 ? 'テキストネーム' : 'テキストネームにも画像ネームのプロンプトにも'}見つからなかったため、置き換えていません。
          </p>
          <p className="muted small">指摘のカードの「ページを開く」から、正式版を直してください。</p>
          <div className="row-btns">
            <button className="btn primary" onClick={() => setManualNote(null)}>
              わかった
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function FindingCard({
  f,
  r,
  target,
  hand,
  onAdopt,
  onSkip,
  onEdit,
  onIntended,
  onHandFixed,
  onUndo,
  onOpenPage,
}: {
  f: Finding;
  r: CheckReview | undefined;
  target: string; // 直す資料の名前（①では空）
  hand: boolean; // 文章では直せない（MANGA BLOCKINGの配置・絵）
  onAdopt: () => void;
  onSkip: () => void;
  onEdit: () => void;
  onIntended: () => void;
  onHandFixed: () => void;
  onUndo: () => void;
  onOpenPage?: () => void;
}) {
  const ask = f.severity === '確認';
  const after = r?.text ?? f.after;
  const label = [f.category, f.item].filter(Boolean).join('／');
  const state = !r
    ? null
    : r.status === 'skip'
      ? `見送り（${SKIP_LABEL[r.reason ?? 'other']}）`
      : r.manual && hand
        ? `✓ ${target || '手'}で直した`
        : r.manual
          ? '採用：自動では置き換えられませんでした。手で直してください'
          : r.appliedAt
            ? `✓ ${target || 'テキストネーム'}に反映しました`
          : `採用${r.text !== undefined ? '（手で直した案）' : ''}：まだ反映していません`;
  return (
    <section className={`card finding${r ? ' decided' : ''}`} aria-label={`指摘${f.no}`}>
      <div className="finding-head">
        <span className={`chip ${SEV_CLASS[f.severity]}`}>{f.severity}</span>
        <span className="finding-place">{f.place || '場所不明'}</span>
        <span className="muted small">指摘{f.no}</span>
      </div>
      {label && <p className="finding-item">{label}</p>}
      {target && <p className="finding-target small">直す所：{hand ? `${target}（手で直す）` : target}</p>}
      {f.problem && <p className="finding-problem">{f.problem}</p>}
      {f.before && (
        <div className="finding-text before">
          <span className="finding-label">修正前</span>
          <p>{f.before}</p>
        </div>
      )}
      {after && (
        <div className="finding-text after">
          <span className="finding-label">{r?.text !== undefined ? '修正案（手で直した）' : '修正案'}</span>
          <p>{after}</p>
        </div>
      )}
      {state && <p className={r?.manual ? 'warn-text small' : 'finding-state'}>{state}</p>}
      <div className="row-btns">
        {!r &&
          (hand && !ask ? (
            <>
              <button className="btn small" onClick={onSkip}>
                見送る
              </button>
              <button className="btn small adopt" onClick={onHandFixed}>
                直した
              </button>
            </>
          ) : ask ? (
            <>
              <button className="btn small" onClick={onEdit}>
                直す
              </button>
              <button className="btn small" onClick={onIntended}>
                わざとです
              </button>
            </>
          ) : (
            <>
              <button className="btn small" onClick={onEdit}>
                手で直す
              </button>
              <button className="btn small" onClick={onSkip}>
                見送る
              </button>
              <button className="btn small adopt" onClick={onAdopt} disabled={!f.after}>
                採用
              </button>
            </>
          ))}
        {r?.manual && !hand && onOpenPage && (
          <button className="btn small" onClick={onOpenPage}>
            {f.page}ページを開く
          </button>
        )}
        {r && !(r.status === 'adopt' && r.appliedAt) && (
          <button className="btn small" onClick={onUndo}>
            決め直す
          </button>
        )}
      </div>
    </section>
  );
}

function EditModal({ f, r, onClose, onSave }: { f: Finding; r: CheckReview | undefined; onClose: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState(r?.text ?? (f.after || f.before));
  return (
    <Modal title={`指摘${f.no}を手で直す`} onClose={onClose}>
      {f.before ? (
        <div className="finding-text before">
          <span className="finding-label">修正前</span>
          <p>{f.before}</p>
        </div>
      ) : (
        <p className="warn-text small">この指摘には「修正前」の文がないので、反映するときは自動で置き換えられません（手で直す扱いになります）。</p>
      )}
      <label className="field">
        <span className="field-label">修正案（修正前の部分を、こう直す）</span>
        <textarea className="input textarea" rows={5} aria-label="修正案" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="row-btns">
        <button className="btn" onClick={onClose}>
          やめる
        </button>
        <button className="btn primary" onClick={() => onSave(text)}>
          この案で採用
        </button>
      </div>
    </Modal>
  );
}
