// クラウド保存（自動保存と、端末どうしの同期）の画面の部品
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { clearCopies, cloudInfo, setSyncEnabled, subscribeSync, syncAll, syncEnabled, syncStatus } from '../db/sync';
import { LITE } from '../lib/mode';
import { navigate } from '../lib/router';
import { Card, fmtDate } from './ui';

export const useSync = () => useSyncExternalStore(subscribeSync, syncStatus);

/** いまの状態のひとこと */
export function syncLine(s: ReturnType<typeof syncStatus>): string {
  if (s.phase === 'off') return '止めています（この端末だけに保存）';
  if (s.phase === 'running' && s.progress) return s.progress;
  if (s.phase === 'error') return 'まだ保存できていない変更があります';
  return s.lastAt ? `保存済み（${fmtDate(s.lastAt)}）` : '合わせています…';
}

/** 入力の途中か（書きかけを消さないため、画面を勝手に新しくしない） */
const typing = () =>
  !!document.querySelector('.modal') ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.main textarea, .main input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range])')].some((x) => x === document.activeElement || !!x.value.trim());

/**
 * ほかの端末の変更が届いたら、画面を新しくする。入力欄のある画面では、押したときだけ。
 * key が変わると、画面の中身を読み直す
 */
export function useSyncRefresh(place: string): { key: number; pending: boolean; refresh: () => void } {
  const { applied } = useSync();
  const [key, setKey] = useState(0);
  const [pending, setPending] = useState(false);
  const seen = useRef(applied);
  useEffect(() => setPending(false), [place]); // 画面を移ると、新しい内容が読み込まれる
  useEffect(() => {
    if (seen.current === applied) return;
    seen.current = applied;
    if (typing()) setPending(true);
    else setKey((k) => k + 1);
  }, [applied]);
  return {
    key,
    pending,
    refresh: () => {
      setPending(false);
      setKey((k) => k + 1);
    },
  };
}

/** ホームのお知らせ：保存できていない・重なったので別の作品として残した */
export function CloudNotice() {
  const s = useSync();
  if (LITE) return null;
  return (
    <>
      {s.copies.length > 0 && (
        <div className="notice">
          2つの端末で同じ所を直していたので、この端末の内容を別の作品として残しました：{s.copies.join('、')}。見比べて、いらない方を削除してください。
          <button className="link-btn" onClick={clearCopies}>
            わかった
          </button>
        </div>
      )}
      {s.phase === 'error' && (
        <button className="notice" onClick={() => navigate('/settings')}>
          ☁ まだクラウドに保存できていない変更があります。{s.error} ›
        </button>
      )}
      {s.phase === 'running' && s.progress && <p className="muted small" role="status">☁ {s.progress}</p>}
    </>
  );
}

const mb = (n: number) => `${Math.round(n / 1_000_000)}MB`;

export function CloudSaveCard() {
  const s = useSync();
  const [info, setInfo] = useState<{ works: number; used: number; max: number } | null>(null);
  const on = syncEnabled();
  useEffect(() => {
    let live = true;
    cloudInfo()
      .then((r) => live && setInfo(r))
      .catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [s.lastAt]);
  return (
    <Card title="クラウド保存（端末どうしで同じ中身）">
      <p className="muted small">
        作品・話・案・画像を、あなたのMANGA MASTER BASE（Cloudflare）にも自動で保存します。同じパスワードでログインしたiPhoneとPCで、同じ中身になります。ホーム画面のアイコンを消しても、入れ直してログインすれば戻ります。
      </p>
      <dl className="kv">
        <dt>状態</dt>
        <dd className={s.phase === 'error' ? 'warn-text' : undefined}>{syncLine(s)}</dd>
        {info && (
          <>
            <dt>クラウドの作品</dt>
            <dd>{info.works}作品</dd>
            <dt>置き場の残り（MANGA BLOCKINGの分も合わせて）</dt>
            <dd className={info.used > info.max * 0.8 ? 'warn-text' : undefined}>
              {mb(Math.max(0, info.max - info.used))}（{mb(info.max)}のうち {mb(info.used)} 使用）
            </dd>
          </>
        )}
      </dl>
      {s.error && <p className="error small">{s.error}</p>}
      <div className="row-btns left">
        <button className="btn primary" disabled={!on || s.phase === 'running'} onClick={() => void syncAll()}>
          {s.phase === 'running' ? '合わせています…' : 'いま合わせる'}
        </button>
        <button className="btn" onClick={() => setSyncEnabled(!on)}>
          {on ? 'この端末では止める' : 'この端末で使う'}
        </button>
      </div>
      <p className="muted small">サンプル作品は合わせません。アイコンを消す前は、「状態」が「保存済み」になっているか確かめてください。</p>
    </Card>
  );
}
