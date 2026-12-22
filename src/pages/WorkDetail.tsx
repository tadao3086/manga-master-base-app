import { DeviceSendCard } from './DeviceTransfer';
import { syncEnabled } from '../db/sync';
import { WorkFileSendCard } from '../components/WorkFileTransfer';
import { LITE } from '../lib/mode';
import { useEffect, useRef, useState } from 'react';
import { getWork, setWorkCover, trashWork, updateWork } from '../db/repo';
import { prepareImage } from '../lib/prepareImage';
import { createChapter, createEpisode, listChapters, listEpisodes, listWorkProposals, moveChapter, renameChapter, summarize, trashChapter } from '../db/manga';
import type { Chapter, Episode, Proposal } from '../db/types';
import { Modal } from '../components/ui';
import { toInt } from './EpisodeView';
import { SlotChip } from '../components/slot';
import CastCard from './CastCard';
import WorkAiCard from '../components/WorkAiCard';
import { NextStepCard, StepBars, progressOf } from '../components/NextStep';
import { CheckLinkCard, StoryLinks } from './StoryPages';
import { WORK_STATUS_LABEL, type Work, type WorkStatus } from '../db/types';
import { navigate } from '../lib/router';
import { Card, Confirm, FoldContext, GrowTextarea, fmtDate, toast, useAsync } from '../components/ui';
import { useObjectUrl } from '../components/slot';

export default function WorkDetail({ id }: { id: string }) {
  const { data, error } = useAsync(() => getWork(id), [id]);
  if (error) return <p className="error">{error}</p>;
  if (data === null) return <p className="muted">読み込み中…</p>;
  if (data === undefined)
    return (
      <div className="empty">
        <p>この作品は見つかりません（削除されたか、別の端末のデータです）。</p>
        <button className="btn primary" onClick={() => navigate('/works', { replace: true })}>
          作品一覧へ
        </button>
      </div>
    );
  return <Editor key={data.id} initial={data} />;
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

function Editor({ initial }: { initial: Work }) {
  const [work, setWork] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [next, setNext] = useState(initial.nextAction);
  const [design, setDesign] = useState({ theme: initial.theme ?? '', direction: initial.direction ?? '', longPlan: initial.longPlan ?? '', drawingGuide: initial.drawingGuide ?? '' });
  const [save, setSave] = useState<SaveState>('saved');
  const [askDelete, setAskDelete] = useState(false);
  const timer = useRef<number>();
  const pending = useRef<Partial<Work>>({});

  const flush = async () => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = {};
    if (!Object.keys(patch).length) return;
    setSave('saving');
    try {
      setWork(await updateWork(work.id, patch));
      setSave('saved');
    } catch (e) {
      setSave('error');
      toast(String((e as Error).message), 'error');
    }
  };

  /** 自動保存：入力が止まって0.8秒後、または欄を離れたときに保存 */
  const queue = (patch: Partial<Work>) => {
    pending.current = { ...pending.current, ...patch };
    setSave('dirty');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 800);
  };

  // 画面を離れる・アプリを閉じるときに保存し損ねないように
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setStatus = async (s: WorkStatus) => {
    queue({ status: s });
    await flush();
  };

  return (
    <FoldContext.Provider value={WORK_FOLD}>
    <div className="stack">
      <div className="save-line" aria-live="polite">
        {save === 'saved' && <span className="ok-text">✓ 保存済み</span>}
        {save === 'dirty' && <span className="muted">入力中…</span>}
        {save === 'saving' && <span className="muted">保存中…</span>}
        {save === 'error' && <span className="error">保存できませんでした</span>}
        <span className="muted small">更新 {fmtDate(work.updatedAt)}</span>
      </div>

      <Card title="基本">
        <label className="field">
          <span className="field-label">作品名</span>
          <input
            className="input"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (e.target.value.trim()) queue({ title: e.target.value });
            }}
            onBlur={() => {
              if (!title.trim()) {
                setTitle(work.title);
                toast('作品名は空にできません。元に戻しました。', 'error');
              } else flush();
            }}
          />
        </label>
        <CoverField work={work} onChanged={setWork} />
        <div className="field">
          <span className="field-label">状態</span>
          <div className="seg" role="radiogroup" aria-label="状態">
            {(Object.keys(WORK_STATUS_LABEL) as WorkStatus[]).map((s) => (
              <button key={s} role="radio" aria-checked={work.status === s} className={work.status === s ? 'seg-item on' : 'seg-item'} onClick={() => setStatus(s)}>
                {WORK_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
        <WorkNextStep workId={work.id} workTitle={work.title} />
        <label className="field">
          <span className="field-label">次の作業</span>
          <GrowTextarea
            className="input textarea"
            rows={3}
            value={next}
            placeholder="例：第3話のネームをClaudeに依頼する"
            onChange={(e) => {
              setNext(e.target.value);
              queue({ nextAction: e.target.value });
            }}
            onBlur={flush}
          />
          <span className="muted small">ここに書いた内容はホームの「次の作業」に並びます。</span>
        </label>
      </Card>

      <CastCard workId={work.id} />

      <StoryLinks workId={work.id} />

      <Card title="作品の設計">
        {(
          [
            ['theme', '伝えたいこと', 2, '例：本当の友だちって何だろう'],
            ['direction', '方向性', 3, '例：笑えて最後に少し泣ける学園ギャグ。1話完結、毎話4〜8ページ'],
            ['longPlan', '全体構成', 6, '例：1〜5話 出会い編／6〜10話 すれ違い編／最終話 卒業'],
            ['drawingGuide', '作画指示文（予備）', 8, '例：添付の画像ネームのコマ割り・人物の配置どおりに、キャラ参照画像の画風で白黒マンガとして清書してください。セリフはテキストネームのとおりに吹き出しへ…'],
          ] as const
        ).map(([key, label, rows, ph]) => (
          <label className="field" key={key}>
            <span className="field-label">{label}</span>
            <GrowTextarea
              className="input textarea"
              rows={rows}
              value={design[key]}
              placeholder={ph}
              onChange={(e) => {
                setDesign((d) => ({ ...d, [key]: e.target.value }));
                queue({ [key]: e.target.value });
              }}
              onBlur={flush}
            />
          </label>
        ))}
        <span className="muted small">欄を押すと広がります。入力は自動で保存されます。作画指示文（予備）は、ページの画像ネームに「AIへの指示文」が無いときだけ、完成原稿の画面の「作画用に書き出す」で使います。</span>
      </Card>

      <Episodes workId={work.id} />

      {/* 手軽コースはサーバーの受け渡し箱が無いので、ファイルで運ぶ */}
      {/* クラウド保存を使っている端末では、自動で同じ中身になるので出さない（0.62.0） */}
      {LITE ? <WorkFileSendCard workId={work.id} /> : !syncEnabled() && <DeviceSendCard workId={work.id} workTitle={work.title} />}

      <CheckLinkCard workId={work.id} />

      <WorkAiCard workId={work.id} />

      <Card title="削除">
        <p className="muted small">削除すると「一時保管」に移ります。設定の一時保管から元に戻せます。</p>
        <button className="btn danger" onClick={() => setAskDelete(true)}>
          🗑 この作品を削除
        </button>
      </Card>

      {askDelete && (
        <Confirm
          title="作品を削除しますか？"
          message={
            <>
              「{work.title}」を一時保管に移します。
              <br />
              設定 → 一時保管 から元に戻せます。
            </>
          }
          okLabel="一時保管に移す"
          danger
          onClose={() => setAskDelete(false)}
          onOk={async () => {
            await flush();
            try {
              await trashWork(work.id);
              toast('一時保管に移しました');
              navigate('/works', { replace: true });
            } catch (e) {
              toast(String((e as Error).message), 'error');
              setAskDelete(false);
            }
          }}
        />
      )}
    </div>
    </FoldContext.Provider>
  );
}

/** 作品の画面の枠：最初は「基本」だけ開く。開け閉めはこの端末で覚える */
const WORK_FOLD = { scope: 'work', openByDefault: ['基本'] };

/** 「基本」の中：まだ終わっていない最初の話の進み具合と「次の一歩」 */
function WorkNextStep({ workId, workTitle }: { workId: string; workTitle: string }) {
  const { data } = useAsync(async () => {
    const [eps, props] = await Promise.all([listEpisodes(workId), listWorkProposals(workId)]);
    return { eps, props };
  }, [workId]);
  if (!data) return null;
  if (data.eps.length === 0)
    return (
      <div className="field">
        <span className="field-label">進捗状況</span>
        <span className="muted small">まだ話がありません。下の「話」を開くと、第1話を追加できます。</span>
      </div>
    );
  const sorted = [...data.eps].sort((a, b) => a.number - b.number);
  const target = sorted.map((ep) => ({ ep, p: progressOf(ep, data.props) })).find((x) => x.p.next) ?? null;
  if (!target) {
    const last = sorted[sorted.length - 1];
    return <NextStepCard ep={last} p={progressOf(last, data.props)} workTitle={workTitle} openEpisode eyebrow="進捗状況" />;
  }
  return <NextStepCard ep={target.ep} p={target.p} workTitle={workTitle} openEpisode eyebrow="進捗状況" />;
}

/** 話を追加するときに選べるページ数（ほかの数は欄に入力） */
const PAGE_CHOICES = [4, 6, 8];

function Episodes({ workId }: { workId: string }) {
  const { data, reload } = useAsync(async () => {
    const [eps, props, chapters] = await Promise.all([listEpisodes(workId), listWorkProposals(workId), listChapters(workId)]);
    return { eps, props, chapters };
  }, [workId]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [pages, setPages] = useState('8');
  const [busy, setBusy] = useState(false);
  const [chapterEdit, setChapterEdit] = useState(false);
  return (
    <Card
      title={`話（${data?.eps.length ?? 0}）`}
      right={
        <span className="row-btns tight">
          <button className="btn small" onClick={() => setChapterEdit(true)}>
            章
          </button>
          {!adding && data && data.eps.length > 0 && (
            <button className="btn small primary" onClick={() => setAdding(true)}>
              ＋ 話を追加
            </button>
          )}
        </span>
      }
    >
      {chapterEdit && data && <ChapterEditor workId={workId} chapters={data.chapters} onClose={() => setChapterEdit(false)} onChanged={reload} />}
      {adding && (
        <form
          className="ep-add"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              const ep = await createEpisode(workId, { title, pageCount: toInt(pages) });
              setTitle('');
              setAdding(false);
              toast(`第${ep.number}話を追加しました`);
              navigate(`/episodes/${ep.id}`);
            } catch (err) {
              toast(String((err as Error).message), 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="field">
            <span className="field-label">話のタイトル（任意）</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="field">
            <span className="field-label" id="ep-add-pages">ページ数</span>
            <div className="seg seg-3" role="radiogroup" aria-labelledby="ep-add-pages">
              {PAGE_CHOICES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={toInt(pages) === n} className={toInt(pages) === n ? 'seg-item on' : 'seg-item'} onClick={() => setPages(String(n))}>
                  {n}ページ
                </button>
              ))}
            </div>
            <label className="page-other">
              <span className="muted small">ほかの数</span>
              <input className="input" inputMode="numeric" value={pages} onChange={(e) => setPages(e.target.value)} aria-label="ページ数（数字で入力）" />
            </label>
            <span className="muted small">ページ数は、あとから話の画面の「話の設定」で変えられます。</span>
          </div>
          <div className="row-btns">
            <button type="button" className="btn" onClick={() => setAdding(false)}>
              やめる
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              追加
            </button>
          </div>
        </form>
      )}
      {data && data.eps.length === 0 && !adding && (
        <div className="next-step">
          <p className="next-step-title">次は第1話を作りましょう</p>
          <p className="muted small">話（第1話など）ごとに、ストーリー・ネーム・完成原稿を集めていきます。話を作るときにページ数を決めます。</p>
          <button className="btn primary wide" onClick={() => setAdding(true)}>
            ＋ 第1話を追加
          </button>
        </div>
      )}
      {data && data.eps.length > 0 && (
        <>
          {[...data.chapters.map((c) => ({ id: c.id, title: c.title })), { id: '', title: '章なし' }].map((g) => {
            const eps = data.eps.filter((e) => (g.id ? e.chapterId === g.id : !e.chapterId || !data.chapters.some((c) => c.id === e.chapterId)));
            if (!g.id && eps.length === 0) return null;
            return (
              <div key={g.id || 'none'} className="chapter-group">
                {(data.chapters.length > 0 || g.id) && <h3 className="chapter-title">{g.title}</h3>}
                {eps.length === 0 ? (
                  <p className="muted small">この章の話はまだありません（話の画面の「話の設定」で章を選べます）。</p>
                ) : (
                  <ul className="list">
                    {eps.map((ep) => (
                      <EpisodeRow key={ep.id} ep={ep} ps={data.props.filter((p) => p.episodeId === ep.id)} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </>
      )}
    </Card>
  );
}

function EpisodeRow({ ep, ps }: { ep: Episode; ps: Proposal[] }) {
  const pages = Array.from({ length: ep.pageCount }, (_, i) => i + 1);
  // 話の画面と同じく正式版で数える（「自分で書く」で書いた正式版も入れる）
  const t = pages.filter((pg) => summarize(ps, 'textname', pg, ep).official).length;
  const im = pages.filter((pg) => summarize(ps, 'imagename', pg, ep).official).length;
  const cons = ps.filter((p) => p.status === 'considering').length;
  return (
    <li>
      <button className="list-btn" onClick={() => navigate(`/episodes/${ep.id}`)}>
        <EpThumb ep={ep} />
        <span className="list-main">
          <span className="list-title">
            第{ep.number}話{ep.title && ` ${ep.title}`}
          </span>
          <span className="ep-line">
            ストーリー <SlotChip s={summarize(ps, 'story', null, ep)} />
          </span>
          <StepBars p={progressOf(ep, ps)} />
          <span className="list-sub">
            採用済み：テキスト {t}/{ep.pageCount}・画像 {im}/{ep.pageCount}
            {cons > 0 && ` ・検討中 ${cons}案`}
          </span>
        </span>
        <span className="chev" aria-hidden>
          ›
        </span>
      </button>
    </li>
  );
}

/** 作品の表紙画像（作品一覧に出す1枚・任意） */
function CoverField({ work, onChanged }: { work: Work; onChanged: (w: Work) => void }) {
  const url = useObjectUrl(work.cover);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<Work>, msg: string) => {
    setBusy(true);
    try {
      onChanged(await f());
      toast(msg);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field">
      <span className="field-label">表紙画像（作品一覧に出ます・任意）</span>
      <div className="cover-field">
        {work.cover && url ? <img className="cover-thumb" src={url} alt="表紙画像" /> : <span className="cover-thumb empty" aria-hidden>表紙なし</span>}
        <div className="cover-btns">
          <label className={busy ? 'btn small busy' : 'btn small'}>
            {busy ? '保存しています…' : work.cover ? '画像を変える' : '画像を選ぶ'}
            <input
              className="visually-hidden"
              type="file"
              accept="image/*"
              aria-label="表紙画像を選ぶ"
              disabled={busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                await run(async () => setWorkCover(work.id, await prepareImage(f)), '表紙画像を入れました');
              }}
            />
          </label>
          {work.cover && (
            <button className="btn small" disabled={busy} onClick={() => run(() => setWorkCover(work.id, null), '表紙画像を外しました')}>
              外す
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** 話のイメージ画像（あらすじの「絵で見る」で入れた1枚）。無ければ何も出さない */
function EpThumb({ ep }: { ep: Episode }) {
  const url = useObjectUrl(ep.flowImage);
  if (!ep.flowImage || !url) return null;
  return <img className="ep-thumb" src={url} alt="" />;
}

/** 章の追加・名前変更・並べ替え・削除 */
function ChapterEditor({ workId, chapters, onClose, onChanged }: { workId: string; chapters: Chapter[]; onClose: () => void; onChanged: () => void }) {
  const [title, setTitle] = useState('');
  const [names, setNames] = useState<Record<string, string>>(Object.fromEntries(chapters.map((c) => [c.id, c.title])));
  const [deleting, setDeleting] = useState<Chapter | null>(null);
  const run = async (f: () => Promise<unknown>, msg?: string) => {
    try {
      await f();
      if (msg) toast(msg);
      onChanged();
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
  };
  return (
    <Modal title="章（任意）" onClose={onClose}>
      <p className="muted small">章は無くても使えます。章を消しても話は消えず、「章なし」に並びます。</p>
      <ul className="chapter-edit">
        {chapters.map((c, i) => (
          <li key={c.id}>
            <input
              className="input"
              value={names[c.id] ?? c.title}
              aria-label={`章${i + 1}の名前`}
              onChange={(e) => setNames((n) => ({ ...n, [c.id]: e.target.value }))}
              onBlur={() => names[c.id] !== undefined && names[c.id] !== c.title && run(() => renameChapter(c.id, names[c.id]), '章の名前を変えました')}
            />
            <button className="btn small" disabled={i === 0} aria-label="上へ" onClick={() => run(() => moveChapter(c.id, -1))}>
              ↑
            </button>
            <button className="btn small" disabled={i === chapters.length - 1} aria-label="下へ" onClick={() => run(() => moveChapter(c.id, 1))}>
              ↓
            </button>
            <button className="btn small danger" aria-label="この章を削除" onClick={() => setDeleting(c)}>
              🗑
            </button>
          </li>
        ))}
      </ul>
      <form
        className="add-row"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const ch = await createChapter(workId, title);
            setNames((n) => ({ ...n, [ch.id]: ch.title }));
            setTitle('');
          }, '章を追加しました');
        }}
      >
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="新しい章の名前" aria-label="新しい章の名前" />
        <button className="btn primary" type="submit" disabled={!title.trim()}>
          追加
        </button>
      </form>
      {deleting && (
        <Confirm
          title="章を削除しますか？"
          message={<>章「{deleting.title}」を一時保管に移します。中の話は消えず「章なし」に並びます。</>}
          okLabel="一時保管に移す"
          danger
          onClose={() => setDeleting(null)}
          onOk={async () => {
            await run(() => trashChapter(deleting.id), '章を一時保管に移しました');
            setDeleting(null);
          }}
        />
      )}
    </Modal>
  );
}
