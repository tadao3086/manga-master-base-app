// 手軽コース：作品を1つずつファイルにして、ほかの端末へ運ぶ（サーバーは使わない）
// ・送る側：作品の画面で「この作品をファイルにする」→「共有・保存する」で、メール・LINE・ネットの保存場所などから自分あてに送る
// ・受け取る側：作品の画面（作品一覧）で「ファイルから受け取る」。同じ作品があれば「上書き」か「別の作品として追加」を選ぶ
import { useRef, useState } from 'react';
import { applyReceived, buildWorkFile, existingTitle, planFromFile, type ReceiveMode } from '../db/deviceTransfer';
import type { RestorePlan } from '../db/backup';
import { saveFile } from '../lib/saveFile';
import { navigate } from '../lib/router';
import { Card, Modal, toast } from './ui';

const mb = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))}KB` : `${(n / 1_000_000).toFixed(1)}MB`);
/** これより大きいと、メールに付けられないことが多い */
const MAIL_LIMIT = 20_000_000;

/** 作品の画面：この作品をファイルにして、ほかの端末へ運ぶ */
export function WorkFileSendCard({ workId }: { workId: string }) {
  const [busy, setBusy] = useState(false);
  // ①ファイルを作る → ②「共有・保存する」の2段階（iPhoneの共有画面は、押した直後でないと開けないため）
  const [made, setMade] = useState<{ file: File; bytes: number } | null>(null);
  return (
    <Card title="ほかの端末へ移す">
      <p className="muted small">
        この作品を1つのファイルにします。メールの添付・LINEの自分だけのトーク・iCloud Drive や Googleドライブへの保存など、ふだん使っている方法で自分あてに送り、もう一方の端末の MANGA MASTER BASE で、下のメニューの「作品」→「ファイルから受け取る」で読み込みます。
      </p>
      {!made ? (
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await buildWorkFile(workId);
              setMade({ file: r.file, bytes: r.bytes });
            } catch (e) {
              toast(`ファイルにできませんでした：${(e as Error).message}`, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          📦 {busy ? 'ファイルにしています…' : 'この作品をファイルにする'}
        </button>
      ) : (
        <>
          <p className="ok-text small">
            ✓ ファイルができました（{mb(made.bytes)}）。「共有・保存する」を押して、送り先を選んでください。
          </p>
          <div className="row-btns left">
            <button
              className="btn primary"
              onClick={async () => {
                const r = await saveFile(made.file);
                if (r === 'cancelled') {
                  toast('やめました。送るときは、もう一度「共有・保存する」を押してください。', 'error');
                  return;
                }
                toast(r === 'shared' ? '送り先に渡しました。もう一方の端末で受け取ってください' : 'ファイルを保存しました。もう一方の端末へ送ってください');
              }}
            >
              📤 共有・保存する
            </button>
            <button className="btn" onClick={() => setMade(null)}>
              作り直す
            </button>
          </div>
          {made.bytes > MAIL_LIMIT && <p className="warn-text small">⚠ ファイルが大きいので、メールには付けられないことがあります。iCloud Drive や Googleドライブなど、ネットの保存場所を使ってください。</p>}
        </>
      )}
      <p className="muted small">
        絵（完成原稿など）が多い作品はファイルが大きくなり、メールでは送れないことがあります。作品をよく行き来させる人は、ボタン1つで送り・受け取りができる「しっかりコース」（自分専用のアプリを作る使い方）もあります。
      </p>
    </Card>
  );
}

/** 作品一覧：ほかの端末で作ったファイルから、作品を受け取る */
export function WorkFileReceiveCard() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ plan: RestorePlan; current: string; incoming: string } | null>(null);

  const finish = async (plan: RestorePlan, mode: ReceiveMode) => {
    setBusy(true);
    try {
      const r = await applyReceived(plan, mode, 'ファイル');
      toast(mode === 'overwrite' ? `「${r.title}」を上書きしました` : `「${r.title}」を受け取りました`);
      setAsk(null);
      navigate(`/works/${r.workId}`);
    } catch (e) {
      toast(String((e as Error).message), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="ほかの端末から受け取る">
      <p className="muted small">もう一方の端末の作品の画面で「この作品をファイルにする」で作ったファイルを選ぶと、この端末に作品が入ります。</p>
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
        📥 {busy ? '読み込んでいます…' : 'ファイルから受け取る'}
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="visually-hidden"
        aria-label="受け取るファイル"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            const plan = await planFromFile(f);
            const current = await existingTitle(plan);
            if (current === null) {
              await finish(plan, 'new');
              return;
            }
            setAsk({ plan, current, incoming: String(plan.stores.works[0].title ?? '作品') });
          } catch (err) {
            toast(String((err as Error).message), 'error');
          } finally {
            setBusy(false);
          }
        }}
      />

      {ask && (
        <Modal title="同じ作品があります" onClose={() => setAsk(null)}>
          <div className="confirm-msg">
            この端末にも「{ask.current}」があります。ファイルの作品をどう受け取りますか？
            <ul className="device-choices">
              <li>
                <b>上書きする</b>：この端末の「{ask.current}」を、ファイルの内容に置きかえます。この端末だけで直した所は消えます（設定 → バックアップの「入れ替える前に戻す」で元に戻せます）。
              </li>
              <li>
                <b>別の作品として追加</b>：今の作品はそのまま残し、「{ask.incoming}（ファイルから）」として追加します。
              </li>
            </ul>
          </div>
          <div className="device-choice-btns">
            <button className="btn danger" disabled={busy} onClick={() => finish(ask.plan, 'overwrite')}>
              上書きする
            </button>
            <button className="btn primary" disabled={busy} onClick={() => finish(ask.plan, 'copy')}>
              別の作品として追加
            </button>
            <button className="btn" disabled={busy} onClick={() => setAsk(null)}>
              やめる
            </button>
          </div>
        </Modal>
      )}
    </Card>
  );
}
