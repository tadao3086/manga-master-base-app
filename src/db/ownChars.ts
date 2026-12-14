// この端末で作ったキャラ（CHARACTER BASE を使わずに、MANGA MASTER BASE の中で作るキャラ）
// キャラ参照（charRefs）からは、CHARACTER BASE のキャラと同じように ID で結ぶ。
// 選ぶ一覧・引き継ぎ資料では、いま使っている写し（latestSnapshot）に混ぜて並べる（写しそのものは書き換えない）。
// 画像（任意・1枚）は端末の中だけに置く。引き継ぎ資料に混ぜるのは名前と文字の設定だけで、画像は入れない。
import { db, newId, now } from './db';
import { MAX_IMAGE_BYTES } from './manga';
import type { CharRef, OwnChar, TrashItem } from './types';
import type { CbSnapshot } from './charbase';
import type { StoredImage } from '../lib/storedImage';

export const OWN_PREFIX = 'own_';
export const OWN_NAME_MAX = 40;
export const OWN_TEXT_MAX = 400;
/** キャラの画像を保存するときの長い辺（px）。一覧の小さな絵と、詳細の大きな絵の両方に足りる大きさ */
export const OWN_IMAGE_MAX_SIDE = 1200;
/** 引き継ぎ資料・キャラの詳細に出すときの項目名（CHARACTER BASE の項目と重ならない名前） */
export const OWN_LOOK_KEY = 'own:look';
export const OWN_MEMO_KEY = 'own:memo';
export const OWN_FIELD_LABELS: Record<string, string> = { [OWN_LOOK_KEY]: '見た目の特徴', [OWN_MEMO_KEY]: 'メモ' };

export const isOwnChar = (characterId: string) => characterId.startsWith(OWN_PREFIX);

export async function listOwnChars(): Promise<OwnChar[]> {
  const all = (await (await db()).getAll('ownChars')) as OwnChar[];
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export interface OwnCharInput {
  name: string;
  look?: string;
  memo?: string;
  image?: StoredImage | null; // 作るとき：付ける画像（任意）
}

function checkImage(image: StoredImage): void {
  if (!image.type.startsWith('image/')) throw new Error('画像のファイルを選んでください。');
  if (image.size > MAX_IMAGE_BYTES) throw new Error('画像が大きすぎます（20MBまで）。');
}

function clean(input: OwnCharInput): { name: string; look: string; memo: string } {
  const name = input.name.trim();
  if (!name) throw new Error('キャラの名前を入れてください。');
  if (name.length > OWN_NAME_MAX) throw new Error(`名前は${OWN_NAME_MAX}文字までです。`);
  const look = (input.look ?? '').trim();
  const memo = (input.memo ?? '').trim();
  if (look.length > OWN_TEXT_MAX || memo.length > OWN_TEXT_MAX) throw new Error(`見た目の特徴とメモは、それぞれ${OWN_TEXT_MAX}文字までです。`);
  return { name, look, memo };
}

export async function createOwnChar(input: OwnCharInput): Promise<OwnChar> {
  const v = clean(input);
  if (input.image) checkImage(input.image);
  const c: OwnChar = { id: newId('own'), ...v, ...(input.image ? { image: input.image } : {}), createdAt: now(), updatedAt: now() };
  await (await db()).add('ownChars', c);
  return c;
}

export async function updateOwnChar(id: string, input: OwnCharInput): Promise<OwnChar> {
  const v = clean(input);
  const d = await db();
  const cur = (await d.get('ownChars', id)) as OwnChar | undefined;
  if (!cur) throw new Error('キャラが見つかりません。');
  const next: OwnChar = { ...cur, ...v, updatedAt: now() };
  await d.put('ownChars', next);
  return next;
}

/** 画像を付ける・入れ替える（null で外す）。名前などの文字はそのまま */
export async function setOwnCharImage(id: string, image: StoredImage | null): Promise<OwnChar> {
  if (image) checkImage(image);
  const d = await db();
  const cur = (await d.get('ownChars', id)) as OwnChar | undefined;
  if (!cur) throw new Error('キャラが見つかりません。');
  const next: OwnChar = { ...cur, updatedAt: now() };
  if (image) next.image = image;
  else delete next.image;
  await d.put('ownChars', next);
  return next;
}

/** キャラID → 画像（画像のあるキャラだけ）。一覧に小さく出すため */
export async function ownCharImages(): Promise<Map<string, StoredImage>> {
  return new Map((await listOwnChars()).filter((c) => c.image).map((c) => [c.id, c.image as StoredImage]));
}

/** いくつの作品で登場キャラに入っているか */
export async function ownCharUsage(id: string): Promise<{ works: number; refs: number }> {
  const refs = ((await (await db()).getAll('charRefs')) as CharRef[]).filter((r) => r.characterId === id);
  return { works: new Set(refs.map((r) => r.workId)).size, refs: refs.length };
}

/** 消す（一時保管へ）。登場キャラに入れていた作品からは外さない（戻せば元どおり） */
export async function trashOwnChar(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['ownChars', 'trash'], 'readwrite');
  const c = (await tx.objectStore('ownChars').get(id)) as OwnChar | undefined;
  if (!c) throw new Error('キャラが見つかりません。');
  const item: TrashItem = { id: c.id, store: 'ownChars', label: `自分で作ったキャラ「${c.name}」`, deletedAt: now(), record: c };
  await tx.objectStore('trash').put(item);
  await tx.objectStore('ownChars').delete(id);
  await tx.done;
}

/** いまの写しに、この端末で作ったキャラを混ぜた写しを返す（元の写しは変えない） */
export function withOwnChars(snap: CbSnapshot, own: OwnChar[]): CbSnapshot {
  if (!own.length) return snap;
  const ids = new Set(own.map((c) => c.id));
  return {
    ...snap,
    characters: [...snap.characters.filter((c) => !ids.has(c.id)), ...own.map((c) => ({ id: c.id, name: c.name }))],
    settings: [
      ...snap.settings.filter((s) => !ids.has(s.characterId)),
      ...own.flatMap((c) =>
        (
          [
            [OWN_LOOK_KEY, c.look],
            [OWN_MEMO_KEY, c.memo],
          ] as const
        )
          .filter(([, value]) => value)
          .map(([fieldKey, value]) => ({ id: `${c.id}-${fieldKey}`, characterId: c.id, variantId: null, worldId: null, fieldKey, value, status: 'confirmed', locked: false })),
      ),
    ],
    customFieldLabels: { ...(snap.customFieldLabels ?? {}), ...OWN_FIELD_LABELS },
  };
}
