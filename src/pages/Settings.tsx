import { useEffect, useState } from 'react';
import { listTrash, loadDashboard, purgeTrash, restoreTrash } from '../db/repo';
import { requestPersist } from '../db/db';
import { DATA_FORMAT_VERSION, STORE_LABEL, type TrashItem } from '../db/types';
import { checkServerVersion } from '../lib/update';
import CbLinkCard from '../components/CbLinkCard';
import { navigate } from '../lib/router';
import { Card, Confirm, fmtDate, toast, useAsync } from '../components/ui';
import { CharacterBaseCard } from './CharacterBase';
import { addSampleWorks, hasSampleWorks, removeSampleWorks } from '../lib/sampleWorks';
import BackupCard from './BackupCard';
import { logout } from '../lib/session';
import { LITE } from '../lib/mode';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

/** 端末保存を「消されにくい設定」にできたか */
export function usePersist() {
  const [v, setV] = useState<boolean | null>(null);
  useEffect(() => {
    requestPersist().then(setV);
  }, []);
  return v;
}

export default function Settings() {
  const persisted = usePersist();
  const [usage, setUsage] = useState<string>('—');
  const [server, setServer] = useState<string>('未確認');
  const trash = useAsync(listTrash);
  const dash = useAsync(loadDashboard);
  const [purging, setPurging] = useState<TrashItem | null>(null);
  const [askLogout, setAskLogout] = useState(false);

  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((e) => setUsage(`${((e.usage ?? 0) / 1024 / 1024).toFixed(1)} MB 使用中`))
      .catch(() => {});
  }, []);

  const check = async () => {
    setServer('確認中…');
    const r = await checkServerVersion();
    if (!r) setServer('確認できません（オフライン、またはお試し起動）');
    else if (r.build === __BUILD_ID__) setServer(`最新です（${r.version}）`);
    else setServer(`新しい版 ${r.version} があります。アプリを開き直してください`);
  };

  return (
    <div className="stack">
      {/* 0.54.0：ホームにあった「保存の状態」をここへ移し、「この端末への保存」とまとめた（2026-12-15 本人の希望） */}
      <Card title="保存の状態">
        <dl className="kv">
          <dt>この端末への保存</dt>
          <dd>
            自動保存 ON（この端末の中に保存）
            {persisted === true && <span className="ok-text">（消されにくい設定 済）</span>}
            {persisted === false && <span className="warn-text">（ホーム画面に追加して使うと安定します）</span>}
          </dd>
          <dt>使用量</dt>
          <dd>{usage}</dd>
          <dt>キャラ参照</dt>
          <dd>
            {dash.data?.charSnapshotAt ? (
              <button className="link-btn" onClick={() => navigate('/characters')}>
                {fmtDate(dash.data.charSnapshotAt)} 時点のキャラ
              </button>
            ) : (
              <span className="muted">まだ読み込んでいません（下の「CHARACTER BASE 連携」から）</span>
            )}
          </dd>
          <dt>クラウド同期</dt>
          <dd>
            <span className="muted">使っていません（この端末だけに保存）</span>
          </dd>
          <dt>バックアップ</dt>
          <dd>{dash.data ? (dash.data.lastBackupAt ? fmtDate(dash.data.lastBackupAt) : 'まだありません（下の「バックアップ（ZIP）」から）') : '—'}</dd>
          <dt>一時保管</dt>
          <dd>{trash.data?.length ?? 0}件</dd>
        </dl>
      </Card>

      <Card title="アプリの版">
        <dl className="kv">
          <dt>版</dt>
          <dd>
            {__APP_VERSION__}（{__BUILD_ID__}）
          </dd>
          <dt>データ形式</dt>
          <dd>v{DATA_FORMAT_VERSION}</dd>
          <dt>サーバーの版</dt>
          <dd>{server}</dd>
        </dl>
        <button className="btn" onClick={check}>
          最新か確認する
        </button>
      </Card>


      <BackupCard />

      <CharacterBaseCard />

      <SampleCard />

      <Card title={`一時保管（${trash.data?.length ?? 0}）`}>
        <p className="muted small">削除したものはここに残ります。「完全に削除」は確認してから消します。</p>
        {trash.data && trash.data.length === 0 && <p className="muted">ありません。</p>}
        {trash.data && trash.data.length > 0 && (
          <ul className="list">
            {trash.data.map((t) => (
              <li key={t.id} className="trash-row">
                <span className="list-main">
                  <span className="list-title">{t.label}</span>
                  <span className="list-sub">
                    {STORE_LABEL[t.store]}・削除 {fmtDate(t.deletedAt)}
                  </span>
                </span>
                <span className="row-btns tight">
                  <button
                    className="btn small"
                    onClick={async () => {
                      try {
                        await restoreTrash(t.id);
                        toast('元に戻しました');
                        trash.reload();
                      } catch (e) {
                        toast(String((e as Error).message), 'error');
                      }
                    }}
                  >
                    元に戻す
                  </button>
                  <button className="btn small danger" onClick={() => setPurging(t)}>
                    完全に削除
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {LITE && (
        <Card title="手軽コースで使っています">
          <p className="muted small">
            ログインなしで使える手軽コースです。作品はこの端末の中にだけ保存され、サーバーには何も送りません。アプリどうしの受け渡しは、ファイルで行います。他の端末へは、作品の画面の「他の端末へ移す」で作品1つずつファイルにして運べます（受け取るのは、下のメニューの「作品」→「ファイルから受け取る」）。
          </p>
          <p className="muted small">
            AIとの直接連携・MANGA BLOCKING / CHARACTER BASE との受け渡し箱・iPhone ⇄ PC の「送る・受け取る」は、自分専用のアプリを作る「しっかりコース」で使えます。手軽コースの作品は、バックアップのZIPでしっかりコースへ運べます。
          </p>
        </Card>
      )}
      {!LITE && (
        <Card title="ログイン">
          <p className="muted small">
            この端末は30日間ログインしたままになります。ログアウトしても、この端末に保存した作品・案は消えません。パスワードを変えると、すべての端末のログインが切れます（Cloudflare の Secret「APP_PASSWORD」を変更）。
          </p>
          <button className="btn" onClick={() => setAskLogout(true)}>
            ログアウト
          </button>
        </Card>
      )}

      {!LITE && (
        <Card title="AIとの直接連携">
          <p className="muted small">Claude などのAIが、許可した作品を直接読んで、案を振り分け窓口に出せるようにします（読むことと案を出すことだけ。採用・削除はできません）。</p>
          <button className="btn" onClick={() => navigate('/ai')}>
            AIとの直接連携を開く
          </button>
        </Card>
      )}

      {!LITE && (
        <Card title="MANGA BLOCKINGとの連携">
          <p className="muted small">連携コードを1回貼るだけで、コマ割りの下書き（棒人間で編集できます）と仕上がりの画像ネームを、ファイルを保存せずにやり取りできます。</p>
          <button className="btn" onClick={() => navigate('/blocking')}>
            MANGA BLOCKINGとの連携を開く
          </button>
        </Card>
      )}

      {!LITE && <CbLinkCard />}

      {!LITE && (
        <Card title="他の端末との送り・受け取り">
          <p className="muted small">作品はこの端末の中だけに保存されています。iPhone と Mac など、他の端末へ作品を送ったり、届いた作品を受け取ったりできます（届いたものは7日で消えます）。</p>
          <button className="btn" onClick={() => navigate('/devices')}>
            送り・受け取りを開く
          </button>
        </Card>
      )}

      <Card title="共通の制作ルール">
        <p className="muted small">全作品のAIへの依頼に入れるルールです。無くても使えます。作品ごとのルールは、作品の画面の「制作ルール」から。</p>
        <button className="btn" onClick={() => navigate('/rules')}>
          共通の制作ルールを開く
        </button>
      </Card>

      <Card title="これから追加する設定">
        <ul className="plan-rows">
          <li>
            <span>クラウド同期</span>
            <span className="muted small">使わない（必要になったら検討）</span>
          </li>
        </ul>
      </Card>

      {askLogout && (
        <Confirm
          title="ログアウトしますか？"
          message={<>この端末からログアウトします。作品・案のデータは消えません。次に開くときはパスワードが必要です。</>}
          okLabel="ログアウト"
          onClose={() => setAskLogout(false)}
          onOk={logout}
        />
      )}
      {purging && (
        <Confirm
          title="完全に削除しますか？"
          message={<>「{purging.label}」を完全に削除します。元に戻せません。</>}
          okLabel="完全に削除"
          danger
          onClose={() => setPurging(null)}
          onOk={async () => {
            await purgeTrash(purging.id);
            setPurging(null);
            toast('完全に削除しました');
            trash.reload();
          }}
        />
      )}
    </div>
  );
}

/** サンプル作品（0.45.0。3アプリ共通）：入れる・まとめて消す */
function SampleCard() {
  const has = useAsync(hasSampleWorks, []);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  return (
    <Card title="サンプル作品">
      <p className="muted small">
        3アプリ共通のサンプル「作る側へ」（1ページ・4コマ）です。ストーリー・テキストネーム・画像ネーム・完成原稿が正式版として入り、マンガができるまでの流れをたどれます。CHARACTER BASE・MANGA BLOCKING のサンプルと同じキャラ・同じお話です。
      </p>
      {has.data ? (
        <button className="btn wide" disabled={busy} onClick={() => setAsk(true)}>
          サンプル作品をまとめて消す
        </button>
      ) : (
        <button
          className="btn wide"
          disabled={busy || has.data === null}
          onClick={async () => {
            setBusy(true);
            try {
              await addSampleWorks();
              toast('サンプル作品「作る側へ」を入れました');
              has.reload();
            } catch (e) {
              toast('入れられませんでした：' + (e as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? '入れています…' : 'サンプル作品を入れる'}
        </button>
      )}
      {ask && (
        <Confirm
          title="サンプル作品を消しますか？"
          message="「（サンプル）」の付いた作品2つを、話・案・正式版ごとまとめて消します。一時保管には残りません。あなたの作品は消えません。"
          okLabel="まとめて消す"
          danger
          onOk={async () => {
            const n = await removeSampleWorks();
            toast(n ? `サンプル作品を${n}つ消しました` : 'サンプル作品はありませんでした');
            setAsk(false);
            has.reload();
          }}
          onClose={() => setAsk(false)}
        />
      )}
    </Card>
  );
}
