import { useState } from 'react';
import { createWork, listWorks } from '../db/repo';
import { WORK_STATUS_LABEL, type Work } from '../db/types';
import { useObjectUrl } from '../components/slot';
import { navigate } from '../lib/router';
import { Card, fmtDate, toast, useAsync } from '../components/ui';
import { WorkFileReceiveCard } from '../components/WorkFileTransfer';
import { LITE } from '../lib/mode';

export default function Works() {
  const { data, error } = useAsync(listWorks);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const w = await createWork(title);
      setTitle('');
      toast('作品を登録しました');
      navigate(`/works/${w.id}`);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Card title="新しい作品">
        <form
          className="add-row"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="作品名" aria-label="作品名" enterKeyHint="done" />
          <button className="btn primary" type="submit" disabled={busy || !title.trim()}>
            登録
          </button>
        </form>
        <p className="muted small">登録したら、次に話（第1話など）とページ数を決めます。</p>
      </Card>

      <Card title={`作品一覧${data ? `（${data.length}）` : ''}`}>
        {error && <p className="error">{error}</p>}
        {data && data.length === 0 && <p className="muted">まだ作品がありません。上の欄から登録できます。</p>}
        {data && data.length > 0 && <p className="muted small">表紙画像は、作品を開いて「基本」の「表紙画像」から入れられます。</p>}
        {data && data.length > 0 && (
          <ul className="work-grid">
            {data.map((w) => (
              <li key={w.id}>
                <WorkTile w={w} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {LITE && <WorkFileReceiveCard />}
    </div>
  );
}

/** 作品一覧の1マス：表紙画像（無ければ作品名の文字）・作品名・状態・更新日 */
function WorkTile({ w }: { w: Work }) {
  const url = useObjectUrl(w.cover);
  return (
    <button className="work-tile" onClick={() => navigate(`/works/${w.id}`)}>
      <span className="work-cover">
        {w.cover && url ? <img src={url} alt="" /> : <span className="work-cover-empty">{w.title.slice(0, 1)}</span>}
        <span className={`badge st-${w.status}`}>{WORK_STATUS_LABEL[w.status]}</span>
      </span>
      <span className="list-title">{w.title}</span>
      <span className="list-sub">更新 {fmtDate(w.updatedAt)}</span>
    </button>
  );
}
