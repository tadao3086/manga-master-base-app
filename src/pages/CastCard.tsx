import { useMemo, useState } from 'react';
import { latestSnapshot, type CbSnapshot } from '../db/charbase';
import { addCharRef, importCastFromCbWork, listCharRefs, resolveRef, trashCharRef, updateCharRef, type ResolvedRef } from '../db/charrefs';
import { createOwnChar, isOwnChar, listOwnChars, ownCharImages, ownCharUsage, setOwnCharImage, trashOwnChar, updateOwnChar, OWN_IMAGE_MAX_SIDE, OWN_NAME_MAX, OWN_TEXT_MAX } from '../db/ownChars';
import { MAX_IMAGE_BYTES } from '../db/manga';
import { shrinkImage } from '../lib/shrink';
import { toStoredImage, type StoredImage } from '../lib/storedImage';
import { useObjectUrl } from '../components/slot';
import { CB_FIELD_LABEL, CB_FIELD_ORDER, CB_STATUS_LABEL } from '../lib/cbFields';
import { BUILTIN_SNAPSHOT_ID } from '../lib/puppets';
import { navigate } from '../lib/router';
import { Card, Confirm, Modal, fmtDate, toast, useAsync } from '../components/ui';

/** 登場キャラ（作品ごと・話ごと）。CHARACTER BASE のキャラ・最初から入っているキャラ・この端末で作ったキャラをIDで結ぶ。CHARACTER BASE は変えない */
export default function CastCard({ workId, episodeId = null }: { workId: string; episodeId?: string | null }) {
  const { data, reload } = useAsync(async () => {
    const [refs, snap, images] = await Promise.all([listCharRefs(workId), latestSnapshot(), ownCharImages()]);
    return { refs, snap, images };
  }, [workId, episodeId]);
  const [picking, setPicking] = useState(false);
  const [detail, setDetail] = useState<ResolvedRef | null>(null);
  const [removing, setRemoving] = useState<ResolvedRef | null>(null);

  const mine = data ? data.refs.filter((r) => r.episodeId === episodeId).map((r) => resolveRef(r, data.snap)) : [];
  const workCast = data && episodeId ? data.refs.filter((r) => r.episodeId === null) : [];
  return (
    <Card
      title={episodeId ? `この話の登場キャラ（${mine.length}）` : `登場キャラ（${mine.length}）`}
      right={
        data?.snap && (
          <button className="btn small primary" onClick={() => setPicking(true)}>
            ＋ キャラを追加
          </button>
        )
      }
    >
      {data && !data.snap && (
        <div className="empty-inline">
          <p className="muted small">CHARACTER BASE のバックアップをまだ読み込んでいません。設定から読み込むと、キャラを選べるようになります。</p>
          <button className="btn small" onClick={() => navigate('/settings')}>
            設定で読み込む
          </button>
        </div>
      )}
      {data?.snap && mine.length === 0 && (
        <p className="muted small">
          {episodeId
            ? 'この話に出るキャラを選んでおくと、引き継ぎや整合性チェックに使えます。'
            : '最初から入っているパペットマンから選ぶか、「＋ キャラを追加」から自分のキャラを新しく作れます。'}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="list">
          {mine.map((r) => (
            <li key={r.ref.id} className="cast-row">
              <button className="list-btn" onClick={() => setDetail(r)}>
                {data?.images.has(r.ref.characterId) && <CharThumb image={data.images.get(r.ref.characterId)!} />}
                <span className="list-main">
                  <span className="list-title">
                    {r.name}
                    {r.ref.role && <span className="cast-role">{r.ref.role}</span>}
                  </span>
                  {(r.variantName || r.worldName) && (
                    <span className="list-sub">
                      {r.variantName && `派生：${r.variantName}`}
                      {r.variantName && r.worldName && '・'}
                      {r.worldName && `世界線：${r.worldName}`}
                    </span>
                  )}
                  {r.state === 'missing' &&
                    (isOwnChar(r.ref.characterId) ? (
                      <span className="warn-text small">このキャラは消してあります（設定の「一時保管」から戻せます）</span>
                    ) : (
                      <span className="warn-text small">CHARACTER BASE の写しに見つかりません（作品からは消していません）</span>
                    ))}
                  {isOwnChar(r.ref.characterId) && r.state === 'ok' && <span className="list-sub">自分で作ったキャラ</span>}
                  {r.state === 'cbTrash' && <span className="warn-text small">CHARACTER BASE でごみ箱に入っています</span>}
                </span>
                <span className="chev" aria-hidden>
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data?.snap && data.snap.id !== BUILTIN_SNAPSHOT_ID && <p className="muted small">CHARACTER BASE（{fmtDate(data.snap.exportedAt)} 時点の写し）のキャラも選べます。</p>}

      {picking && data?.snap && (
        <Picker
          snap={data.snap}
          images={data.images}
          workId={workId}
          episodeId={episodeId}
          suggestIds={workCast.map((r) => r.characterId)}
          onClose={() => setPicking(false)}
          onAdded={reload}
        />
      )}
      {detail && data && (
        <Detail
          r={detail}
          snap={data.snap}
          onClose={() => setDetail(null)}
          onRemove={() => (setRemoving(detail), setDetail(null))}
          onSaved={() => (setDetail(null), reload())}
          onImage={reload}
        />
      )}
      {removing && (
        <Confirm
          title="登場キャラから外しますか？"
          message={<>「{removing.name}」を{episodeId ? 'この話' : 'この作品'}の登場キャラから外します（一時保管に移ります）。CHARACTER BASE のキャラは消えません。</>}
          okLabel="外す"
          danger
          onClose={() => setRemoving(null)}
          onOk={async () => {
            await trashCharRef(removing.ref.id, removing.name);
            setRemoving(null);
            toast('外しました');
            reload();
          }}
        />
      )}
    </Card>
  );
}

/** 一覧に出す、キャラの小さな画像 */
function CharThumb({ image }: { image: StoredImage }) {
  const url = useObjectUrl(image);
  return url ? <img className="cast-thumb" src={url} alt="" /> : <span className="cast-thumb" aria-hidden />;
}

/** 選んだ画像を、この端末の中で縮めて保存できる形にする（外には送らない） */
async function prepareCharImage(f: File): Promise<StoredImage> {
  if (!f.type.startsWith('image/')) throw new Error('画像のファイルを選んでください。');
  if (f.size > MAX_IMAGE_BYTES) throw new Error('画像が大きすぎます（20MBまで）。');
  const r = await shrinkImage(f, OWN_IMAGE_MAX_SIDE);
  return toStoredImage(r.blob);
}

/** キャラの画像：見る・選ぶ（入れ替える）・外す。iPhone では「写真ライブラリ・写真を撮る・ファイルを選択」が出る */
function CharImageField({ image, onPick, onRemove }: { image: StoredImage | null; onPick: (img: StoredImage) => Promise<void>; onRemove: () => Promise<void> }) {
  const url = useObjectUrl(image ?? undefined);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  return (
    <div className="field">
      <span className="field-label">キャラの画像（任意・1枚）</span>
      {url && <img className="char-big" src={url} alt="キャラの画像" />}
      <div className="row-btns">
        <label className={busy ? 'btn file-btn busy' : 'btn file-btn'}>
          {busy ? '入れています…' : image ? '画像を入れ替える' : '画像を選ぶ'}
          <input
            className="visually-hidden"
            type="file"
            accept="image/*"
            aria-label={image ? '画像を入れ替える' : '画像を選ぶ'}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy(true);
              try {
                await onPick(await prepareCharImage(f));
                setConfirmDel(false);
              } catch (err) {
                toast(String((err as Error).message), 'error');
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {image &&
          (confirmDel ? (
            <button
              className="btn danger"
              onClick={async () => {
                try {
                  await onRemove();
                  setConfirmDel(false);
                } catch (err) {
                  toast(String((err as Error).message), 'error');
                }
              }}
            >
              本当に外す
            </button>
          ) : (
            <button className="btn" onClick={() => setConfirmDel(true)}>
              画像を外す
            </button>
          ))}
      </div>
      <p className="muted small">画像はこの端末の中だけに保存します（バックアップには入り、AIへの引き継ぎ資料には入りません）。</p>
    </div>
  );
}

function Picker({
  snap,
  images,
  workId,
  episodeId,
  suggestIds,
  onClose,
  onAdded,
}: {
  snap: CbSnapshot;
  images: Map<string, StoredImage>;
  workId: string;
  episodeId: string | null;
  suggestIds: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [variantId, setVariantId] = useState('');
  const [worldId, setWorldId] = useState('');
  const [role, setRole] = useState('');
  const [cbWork, setCbWork] = useState('');
  const [creating, setCreating] = useState(false);
  const chars = useMemo(() => {
    const list = snap.characters.filter((c) => !c.deletedAt && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())));
    const rank = (id: string) => (suggestIds.includes(id) ? 0 : 1);
    return list.sort((a, b) => rank(a.id) - rank(b.id) || Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name, 'ja'));
  }, [snap, q, suggestIds]);
  const c = chosen ? snap.characters.find((x) => x.id === chosen) : null;
  const variants = c ? snap.variants.filter((v) => v.characterId === c.id && !v.deletedAt) : [];
  const worlds = snap.worlds.filter((w) => !w.deletedAt);
  const cbWorks = snap.works.filter((w) => !w.deletedAt && snap.workCharacters.some((x) => x.workId === w.id));

  return (
    <Modal title={creating ? 'キャラを新しく作る' : '登場キャラを追加'} onClose={onClose}>
      {creating ? (
        <NewCharForm
          onBack={() => setCreating(false)}
          onCreate={async (input, roleText) => {
            const made = await createOwnChar(input);
            const fresh = await latestSnapshot();
            await addCharRef(workId, episodeId, fresh!, { characterId: made.id, role: roleText });
            toast(`${made.name}を作って、登場キャラに入れました`);
            onAdded();
            onClose();
          }}
        />
      ) : !c ? (
        <>
          <button className="btn primary wide" onClick={() => setCreating(true)}>
            ＋ 新しく作る
          </button>
          <p className="muted small">名前と見た目の特徴を入れるだけで、自分のキャラを作れます。作ったキャラは、ほかの作品でも選べます。</p>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で探す" aria-label="キャラを名前で探す" />
          {episodeId && suggestIds.length > 0 && <p className="muted small">作品の登場キャラを先に並べています。</p>}
          <ul className="list pick-list">
            {chars.map((x) => (
              <li key={x.id}>
                <button className="list-btn" onClick={() => setChosen(x.id)}>
                  {images.has(x.id) && <CharThumb image={images.get(x.id)!} />}
                  <span className="list-title">
                    {x.favorite && '★ '}
                    {x.name}
                  </span>
                  {isOwnChar(x.id) && <span className="chip chip-none">自分で作った</span>}
                  {suggestIds.includes(x.id) && <span className="chip chip-none">作品の登場キャラ</span>}
                </button>
              </li>
            ))}
            {chars.length === 0 && <li className="muted small">見つかりません。</li>}
          </ul>
          {!episodeId && cbWorks.length > 0 && (
            <div className="field">
              <span className="field-label">CHARACTER BASE の作品から、登場キャラをまとめて追加</span>
              <div className="add-row">
                <select className="input" value={cbWork} onChange={(e) => setCbWork(e.target.value)} aria-label="CHARACTER BASE の作品">
                  <option value="">作品を選ぶ</option>
                  {cbWorks.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.title || '（名前なし）'}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  disabled={!cbWork}
                  onClick={async () => {
                    const r = await importCastFromCbWork(workId, snap, cbWork);
                    toast(`${r.added}人を追加しました${r.skipped ? `（${r.skipped}人はすでにいます）` : ''}`);
                    onAdded();
                    onClose();
                  }}
                >
                  追加
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="list-title">{c.name}</p>
          {variants.length > 0 && (
            <label className="field">
              <span className="field-label">派生デザイン（任意）</span>
              <select className="input" value={variantId} onChange={(e) => setVariantId(e.target.value)} aria-label="派生デザイン">
                <option value="">基本</option>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name || '（名前なし）'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {worlds.length > 0 && (
            <label className="field">
              <span className="field-label">世界線（任意）</span>
              <select className="input" value={worldId} onChange={(e) => setWorldId(e.target.value)} aria-label="世界線">
                <option value="">基本</option>
                {worlds.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name || '（名前なし）'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span className="field-label">役どころ（任意）</span>
            <input className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="例：主人公、ライバル、先生" aria-label="役どころ" />
          </label>
          <div className="row-btns">
            <button className="btn" onClick={() => setChosen(null)}>
              選び直す
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await addCharRef(workId, episodeId, snap, { characterId: c.id, variantId, worldId, role });
                  toast(`${c.name}を追加しました`);
                  onAdded();
                  setChosen(null);
                  setVariantId('');
                  setWorldId('');
                  setRole('');
                } catch (e) {
                  toast(String((e as Error).message), 'error');
                }
              }}
            >
              追加
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** キャラの詳細（読むだけ）：CHARACTER BASE の設定項目を、派生・世界線の指定に合わせて表示 */
function Detail({ r, snap, onClose, onRemove, onSaved, onImage }: { r: ResolvedRef; snap: CbSnapshot | null; onClose: () => void; onRemove: () => void; onSaved: () => void; onImage: () => void }) {
  const [role, setRole] = useState(r.ref.role);
  const [note, setNote] = useState(r.ref.note);
  const settings = useMemo(() => {
    if (!snap) return [];
    const all = snap.settings.filter((s) => s.characterId === r.ref.characterId && s.value.trim());
    // 基本設定に、派生・世界線の設定を上書きして見せる
    const pick = new Map<string, (typeof all)[number]>();
    for (const s of all.filter((s) => !s.variantId && !s.worldId)) pick.set(s.fieldKey, s);
    for (const s of all.filter((s) => s.worldId && s.worldId === r.ref.worldId && !s.variantId)) pick.set(s.fieldKey, s);
    for (const s of all.filter((s) => s.variantId && s.variantId === r.ref.variantId)) pick.set(s.fieldKey, s);
    const order = (k: string) => {
      const i = CB_FIELD_ORDER.indexOf(k);
      return i < 0 ? 999 : i;
    };
    return [...pick.values()].sort((a, b) => order(a.fieldKey) - order(b.fieldKey));
  }, [snap, r]);
  const label = (k: string) => CB_FIELD_LABEL[k] ?? snap?.customFieldLabels?.[k] ?? k;
  const own = isOwnChar(r.ref.characterId);
  return (
    <Modal title={r.name} onClose={onClose}>
      {own ? (
        <p className="muted small">自分で作ったキャラです（この端末に保存）。</p>
      ) : (
      <p className="muted small">
        CHARACTER BASE のID {r.ref.characterId}
        {r.variantName && ` ・派生：${r.variantName}`}
        {r.worldName && ` ・世界線：${r.worldName}`}
        <br />
        結んだとき：{fmtDate(r.ref.snapshotExportedAt)} 時点の写し
      </p>
      )}
      <label className="field">
        <span className="field-label">役どころ</span>
        <input className="input" value={role} onChange={(e) => setRole(e.target.value)} aria-label="役どころ" />
      </label>
      <label className="field">
        <span className="field-label">この作品でのメモ</span>
        <textarea className="input textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} aria-label="この作品でのメモ" />
      </label>
      <div className="row-btns">
        <button className="btn small danger" onClick={onRemove}>
          外す
        </button>
        <button
          className="btn small primary"
          onClick={async () => {
            await updateCharRef(r.ref.id, { role: role.trim(), note: note.trim() });
            toast('保存しました');
            onSaved();
          }}
        >
          保存
        </button>
      </div>
      {own ? (
        <OwnCharEdit id={r.ref.characterId} onChanged={onSaved} onImage={onImage} />
      ) : (
        <>
      <h3 className="section-label">CHARACTER BASE の設定（読むだけ）</h3>
      {settings.length === 0 && <p className="muted small">設定が入っていないか、写しに見つかりません。</p>}
      <dl className="settings-list">
        {settings.map((s) => (
          <div key={s.id} className="setting-item">
            <dt>
              {label(s.fieldKey)}
              <span className={s.status === 'confirmed' ? 'st-ok' : 'st-draft'}>{CB_STATUS_LABEL[s.status] ?? s.status}</span>
              {s.locked && <span aria-label="ロック">🔒</span>}
            </dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">設定を変えるときは CHARACTER BASE で変更し、新しいバックアップを読み込んでください。</p>
        </>
      )}
    </Modal>
  );
}

/** 名前・見た目の特徴・メモの入力欄（作るときと直すときで同じ） */
function OwnCharFields({ name, look, memo, set }: { name: string; look: string; memo: string; set: (k: 'name' | 'look' | 'memo', v: string) => void }) {
  return (
    <>
      <label className="field">
        <span className="field-label">名前（必ず）</span>
        <input className="input" value={name} maxLength={OWN_NAME_MAX} onChange={(e) => set('name', e.target.value)} placeholder="キャラの名前" aria-label="キャラの名前" />
      </label>
      <label className="field">
        <span className="field-label">見た目の特徴（任意）</span>
        <textarea
          className="input textarea"
          rows={3}
          value={look}
          maxLength={OWN_TEXT_MAX}
          onChange={(e) => set('look', e.target.value)}
          placeholder="例：黒髪のショートカット、丸めがね、赤いパーカー"
          aria-label="見た目の特徴"
        />
      </label>
      <label className="field">
        <span className="field-label">ひとことメモ（任意）</span>
        <textarea className="input textarea" rows={2} value={memo} maxLength={OWN_TEXT_MAX} onChange={(e) => set('memo', e.target.value)} placeholder="例：明るくておせっかい。口ぐせは「なんとかなるって」" aria-label="ひとことメモ" />
      </label>
    </>
  );
}

/** 新しく作る（作ったら、そのまま登場キャラに入れる） */
function NewCharForm({ onBack, onCreate }: { onBack: () => void; onCreate: (input: { name: string; look: string; memo: string; image: StoredImage | null }, role: string) => Promise<void> }) {
  const [v, setV] = useState({ name: '', look: '', memo: '' });
  const [image, setImage] = useState<StoredImage | null>(null);
  const [role, setRole] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <OwnCharFields {...v} set={(k, val) => setV((x) => ({ ...x, [k]: val }))} />
      <CharImageField image={image} onPick={async (img) => setImage(img)} onRemove={async () => setImage(null)} />
      <label className="field">
        <span className="field-label">この作品での役どころ（任意）</span>
        <input className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="例：主人公、ライバル、先生" aria-label="役どころ" />
      </label>
      <p className="muted small">見た目の特徴とメモは、AIへの引き継ぎ資料にも入ります。あとから直せます。</p>
      <div className="row-btns">
        <button className="btn" onClick={onBack}>
          戻る
        </button>
        <button
          className="btn primary"
          disabled={busy || !v.name.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await onCreate({ ...v, image }, role.trim());
            } catch (e) {
              toast(String((e as Error).message), 'error');
              setBusy(false);
            }
          }}
        >
          作って追加
        </button>
      </div>
    </>
  );
}

/** 自分で作ったキャラを直す・消す */
function OwnCharEdit({ id, onChanged, onImage }: { id: string; onChanged: () => void; onImage: () => void }) {
  const res = useAsync(async () => ({ c: (await listOwnChars()).find((x) => x.id === id) ?? null }), [id]);
  const [v, setV] = useState<{ name: string; look: string; memo: string } | null>(null);
  const [del, setDel] = useState<{ works: number } | null>(null);
  if (res.data === null) return <p className="muted small">読み込み中…</p>;
  const data = res.data.c;
  if (data === null) return <p className="muted small">このキャラは消してあります。設定の「一時保管」から戻せます。</p>;
  const cur = v ?? { name: data.name, look: data.look, memo: data.memo };
  return (
    <>
      <h3 className="section-label">キャラの設定（ほかの作品にも反映されます）</h3>
      <CharImageField
        image={data.image ?? null}
        onPick={async (img) => {
          await setOwnCharImage(id, img);
          toast(data.image ? '画像を入れ替えました' : '画像を入れました');
          res.reload();
          onImage();
        }}
        onRemove={async () => {
          await setOwnCharImage(id, null);
          toast('画像を外しました');
          res.reload();
          onImage();
        }}
      />
      <OwnCharFields {...cur} set={(k, val) => setV({ ...cur, [k]: val })} />
      <div className="row-btns">
        <button className="btn small danger" onClick={async () => setDel(await ownCharUsage(id))}>
          このキャラを消す
        </button>
        <button
          className="btn small primary"
          disabled={!v}
          onClick={async () => {
            try {
              await updateOwnChar(id, cur);
              toast('キャラの設定を保存しました');
              onChanged();
            } catch (e) {
              toast(String((e as Error).message), 'error');
            }
          }}
        >
          キャラを保存
        </button>
      </div>
      {del && (
        <Confirm
          title="このキャラを消しますか？"
          message={
            <>
              「{data.name}」を消します（設定の「一時保管」に移り、戻せます）。
              {del.works > 0 && <>このキャラを入れている{del.works}つの作品では、「消してあります」と表示されます。</>}
            </>
          }
          okLabel="消す"
          danger
          onClose={() => setDel(null)}
          onOk={async () => {
            await trashOwnChar(id);
            setDel(null);
            toast('消しました（一時保管に移しました）');
            onChanged();
          }}
        />
      )}
    </>
  );
}
