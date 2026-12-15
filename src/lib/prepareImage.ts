import { MAX_IMAGE_BYTES } from '../db/manga';
import { shrinkImage } from './shrink';
import { toStoredImage, type StoredImage } from './storedImage';

/** 選んだ画像を縮めて、端末に保存できる形にする（長い辺1600px） */
export async function prepareImage(f: File): Promise<StoredImage> {
  if (!f.type.startsWith('image/')) throw new Error('画像ファイルを選んでください。');
  if (f.size > MAX_IMAGE_BYTES) throw new Error('画像が大きすぎます（20MBまで）。');
  const r = await shrinkImage(f, 1600);
  return toStoredImage(r.blob);
}
