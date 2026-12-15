import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { withReconnect } from '../db/db';

/** 読み込み＋再読み込み */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    withReconnect(fn)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}

/** たためる枠にする範囲（作品の画面）。scope ごとに開け閉めを覚える。openByDefault の枠だけ最初から開く */
export const FoldContext = createContext<{ scope: string; openByDefault: string[] } | null>(null);

/** 枠の名前から覚える名前を作る（「登場キャラ（3）」→「登場キャラ」） */
function foldKeyOf(title: ReactNode): string | null {
  return typeof title === 'string' ? title.replace(/[（(].*$/, '').trim() || null : null;
}

export function Card({ title, children, right }: { title?: ReactNode; children: ReactNode; right?: ReactNode }) {
  const fold = useContext(FoldContext);
  const key = fold && title ? foldKeyOf(title) : null;
  if (fold && key) return <FoldCard storeKey={`mmb:fold:${fold.scope}:${key}`} defaultOpen={fold.openByDefault.includes(key)} title={title} right={right}>{children}</FoldCard>;
  return (
    <section className="card">
      {(title || right) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

function readFold(k: string, d: boolean): boolean {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : v === '1';
  } catch {
    return d;
  }
}

/** 押すと開く・閉じる枠。開け閉めはこの端末に覚えておく */
function FoldCard({ storeKey, defaultOpen, title, right, children }: { storeKey: string; defaultOpen: boolean; title: ReactNode; right?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => readFold(storeKey, defaultOpen));
  const toggle = () => {
    const v = !open;
    setOpen(v);
    try {
      localStorage.setItem(storeKey, v ? '1' : '0');
    } catch {
      /* 覚えられなくても開け閉めはする */
    }
  };
  return (
    <section className={open ? 'card fold open' : 'card fold'}>
      <div className="card-head">
        <button type="button" className="fold-btn" aria-expanded={open} onClick={toggle}>
          <h2>{title}</h2>
          <span className="fold-mark" aria-hidden>
            {open ? '▲' : '▼'}
          </span>
        </button>
        {open && right}
      </div>
      {open && children}
    </section>
  );
}

/** ふだんは狭く、押して入力するときだけ広がる入力欄 */
export function GrowTextarea({ idleRows = 1, rows = 4, className = '', onFocus, onBlur, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { idleRows?: number }) {
  const [on, setOn] = useState(false);
  return (
    <textarea
      {...rest}
      rows={on ? rows : idleRows}
      className={`${className} ${on ? 'grow-on' : 'grow-idle'}`}
      onFocus={(e) => {
        setOn(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setOn(false);
        onBlur?.(e);
      }}
    />
  );
}

/** まだ作っていない機能の印。できたように見せない */
export function Planned({ stage }: { stage: string }) {
  return <span className="planned">{stage}で実装予定</span>;
}

/** ページを選ぶボタン（1〜N）。iPhone で選びやすいよう、選択欄ではなく押すボタンにする。
 *  話がまだ選ばれていないときは押せないボタンを並べず、「先に話を選んで」と案内する */
export function PagePicker({ count, value, onChange, optional = false }: { count: number | null; value: string; onChange: (v: string) => void; optional?: boolean }) {
  if (!count) return <p className="muted small page-pick-hint">先に「話」を選ぶと、ページを選べます。</p>;
  const pages = Array.from({ length: count }, (_, i) => String(i + 1));
  return (
    <div className="ai-picks" role="radiogroup" aria-label="ページ">
      {optional && (
        <button type="button" role="radio" aria-checked={value === ''} className={value === '' ? 'pick on' : 'pick'} onClick={() => onChange('')}>
          指定しない
        </button>
      )}
      {pages.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={value === p} className={value === p ? 'pick on' : 'pick'} onClick={() => onChange(optional && value === p ? '' : p)}>
          {p}ページ
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="閉じる" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** 確認のダイアログ（ブラウザ標準の confirm は使わない） */
export function Confirm({
  title,
  message,
  okLabel,
  danger,
  onOk,
  onClose,
}: {
  title: string;
  message: ReactNode;
  okLabel: string;
  danger?: boolean;
  onOk: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="confirm-msg">{message}</div>
      <div className="row-btns">
        <button className="btn" onClick={onClose} disabled={busy}>
          やめる
        </button>
        <button
          className={danger ? 'btn danger' : 'btn primary'}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onOk();
            } finally {
              setBusy(false);
            }
          }}
        >
          {okLabel}
        </button>
      </div>
    </Modal>
  );
}

let toastTimer: number | undefined;
export function toast(msg: string, kind: 'ok' | 'error' = 'ok') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el && (el.className = 'toast'), kind === 'error' ? Math.min(12000, Math.max(5000, msg.length * 90)) : 2200);
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
