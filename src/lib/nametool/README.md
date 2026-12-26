# MANGA BLOCKINGの編集部品（写し）

`tadao3086/manga-blocking-app` の `src/core/`（2026-12-21 時点・アプリ 1.37.0・保存形式 2）を写したもの。
（もとは manga-name-tool 1.1.2 の写し。0.60.0 で、コマの背景・枠なし・吹き出しの形と声・擬音・ショット・ミニキャラが入った 1.37.0 に写し直した）
（0.65.0 で、話の中のページ番号 `pageNo.ts` と、`types.ts`・`ops.ts`・`notes.ts`・`migrate.ts` を 1.42.0 から写した）
画像ネームの設計メモ（`../nameDraft.ts`）を、MANGA BLOCKINGで「読み込み」できる作品ファイルに変換するために使う。
アプリ自身の部品なので、できたファイルはアプリで作ったものと同じ形になる。

- ここは直接直さない。MANGA BLOCKINGの保存形式（SCHEMA_VERSION）が変わったら、向こうの `src/core/` を写し直す
- `guide.ts`・`backupRule.ts`（画面用）は写していない
