# AIマンガ制作の3アプリ

<p align="center"><img src="public/samples/sample-tsukuru-result.jpg" width="420" alt="サンプルマンガ「作る側へ」"></p>

<p align="center">この3アプリで作ったサンプルマンガ「作る側へ」（アプリの中のサンプルで、キャラ → ストーリー・テキストネーム → 画像ネーム → 完成までをたどれます）</p>

AI（ChatGPT・Claude など）といっしょにマンガを作るための、3つのアプリです。
使い方は2つのコースから選べます。手軽コースの作品やキャラは、あなたの端末の中にだけ保存されます。しっかりコースでは、MANGA MASTER BASE と MANGA BLOCKING の作品が、あなた専用のサーバーにも自動で保存されます（クラウド保存）。

| アプリ | 何をするか | ホーム画面の名前 |
|---|---|---|
| **CHARACTER BASE** | オリジナルキャラの設定・画像・関係をまとめる | CHARACTER BASE |
| **MANGA MASTER BASE** | 話ごと・ページごとに、ストーリー・ネーム・完成原稿と「どのAIの案を採用したか」を管理する母艦 | M.M.BASE |
| **MANGA BLOCKING** | 画像生成AIに渡す「画像ネーム」（コマ割り・人型・吹き出し）を作る | M.BLOCKING |

### 最初から入っているキャラ「パペットマン」

<p align="center"><img src="public/puppets/puppetman.jpg" width="220" alt="パペットマン"> <img src="public/puppets/puppetman-girl.jpg" width="220" alt="パペットマン（女の子Ver.）"></p>

顔を描かない、どんな話にも使える役者キャラが2人、最初から入っています。CHARACTER BASE には設定画つきで、MANGA MASTER BASE では登場キャラとして、MANGA BLOCKING ではキャラ登録のボタン1つで使えます。自分のキャラを作る前の練習にも、そのまま主役にもどうぞ。

自分のキャラは、MANGA MASTER BASE の作品の画面の「登場キャラ」→「＋ キャラを追加」→「＋ 新しく作る」で、名前と見た目の特徴を入れるだけでも作れます（CHARACTER BASE を使わなくても大丈夫です）。キャラの画像も1枚付けられます（AIへの引き継ぎ資料には入りません）。

マンガづくりの流れは、キャラ（CHARACTER BASE）→ ストーリー・テキストネーム（MANGA MASTER BASE）→ 画像ネーム（MANGA BLOCKING）→ 作画（外の画像生成AI）→ 採用（MANGA MASTER BASE）の5段です。

## コースを選ぶ

| | 手軽コース | しっかりコース |
|---|---|---|
| はじめ方 | 下のURLを開くだけ | ボタンで自分専用のアプリを作る（10〜15分） |
| 必要なもの | iPhone の Safari か、PC・Mac のブラウザ | ＋ GitHub と Cloudflare のアカウント（どちらも無料） |
| ログイン | なし | MANGA MASTER BASE だけパスワードあり |
| アプリどうしの受け渡し | ファイル（書き出し・読み込み）とコピー＆ペースト | ＋ 受け渡し箱でボタン1つ |
| 作品の保存場所 | 端末の中だけ（**アイコンを消すと作品も消える**） | 端末＋自分専用のサーバー（MANGA MASTER BASE・MANGA BLOCKING は、**アイコンを消しても戻せる**） |
| iPhone ⇄ PC | バックアップ（ZIP）で運ぶ | 自動で同じ中身になる（CHARACTER BASE は「送る・受け取る」ボタン） |
| AIとの直接連携 | なし（AIの答えはコピー＆ペーストで取り込む） | あり（Claude などが作品を読んで、案を受信箱に出せる） |
| 新しい版 | 自動で届く | 更新のページから、ボタンで取り込む（下の「更新について」） |

まずは手軽コースで試して、気に入ったらしっかりコースへ。手軽コースの作品は、バックアップ（ZIP）でしっかりコースへ運べます。

---

## 手軽コース：URLを開くだけ

| アプリ | URL |
|---|---|
| CHARACTER BASE | https://character-base-app.heychuhbj.workers.dev |
| MANGA MASTER BASE | https://manga-master-base-app.heychuhbj.workers.dev |
| MANGA BLOCKING | https://manga-blocking-app.heychuhbj.workers.dev |

- 開いたら、iPhone では共有ボタン →「ホーム画面に追加」で、アプリのように使えます
- 作品は、その端末の中にだけ保存されます。配布元のサーバーには届きません
- 使う人がとても多いときは、無料で使える量の上限で、一時的に止まることがあります

> **大切**：**ホーム画面のアイコンを消すと、その中の作品も消えます。** 各アプリの「設定」で、ときどきバックアップ（ZIP）を保存してください。

---

# しっかりコース：自分専用のアプリを作る

## 必要なもの（どれも無料）

- **GitHub のアカウント**（アプリの中身の置き場。ボタンを押すと、あなたのアカウントに写しが作られます）
- **Cloudflare のアカウント**（アプリを動かす場所。無料プランのまま使えます）
- iPhone の Safari、または PC・Mac のブラウザ

## 1. 3つのアプリをつくる（この順がおすすめ）

### ① CHARACTER BASE

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tadao3086/character-base-app)

### ② MANGA MASTER BASE

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tadao3086/manga-master-base-app)

### ③ MANGA BLOCKING

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tadao3086/manga-blocking-app)

**ボタンを押したあと（3つとも同じ）**

1. Cloudflare にログインする（アカウントがなければ、その場で無料で作れます）
2. GitHub とつなぐ画面が出たら、つなぐ
3. 準備の画面で「Deploy（作成してデプロイ）」を押して、数分待つ
4. できあがると、あなたのアプリの住所（`https://〇〇.あなたの名前.workers.dev` の形）が出ます。メモしておいてください

**MANGA MASTER BASE だけ、準備の画面でもう1つ決めます**

- **APP_PASSWORD**：MANGA MASTER BASE に入るための**パスワード**を、自分で決めて入力します。8文字以上で、ほかのサービスと同じものは使わないでください
- パスワードを入れなかったときは、手軽コースと同じ「ログインなし・サーバー機能なし」で動きます（あとから Cloudflare の画面で決めれば、しっかりコースになります）
- データベース（受け渡し箱などの置き場）は、ボタンを押したときに自動で作られます。自分で準備する作業はありません

## 2. iPhone のホーム画面に入れる

3つとも、Safari で自分のアプリの住所を開き、共有ボタン →「ホーム画面に追加」。

> **大切**：MANGA MASTER BASE は、ログインすると自動でクラウド保存が始まります。MANGA BLOCKING は、次の「3. 3つをつなぐ」が済むと始まります。
> **CHARACTER BASE と、つなぐ前の MANGA BLOCKING は、ホーム画面のアイコンを消すと中身も消えます。** ときどきバックアップを保存してください。

## 3. 3つをつなぐ（最初の1回だけ・端末ごと）

つなぐと、ファイルを保存しなくても、アプリどうしで受け渡しができます。
受け渡しは、あなたの MANGA MASTER BASE の「受け渡し箱」（一時置き場）を通ります。受け取ったら消え、受け取らなくても7日で自動で消えます。

**MANGA BLOCKING とつなぐ**

1. MANGA MASTER BASE の「設定」→「MANGA BLOCKINGとの連携を開く」→「連携コードを作る」→ コピー
2. MANGA BLOCKING のホームのいちばん下「MANGA MASTER BASE とつなぐ」に貼って「つなぐ」

**CHARACTER BASE とつなぐ**

1. MANGA MASTER BASE の「設定」→「CHARACTER BASEとの連携」→「CHARACTER BASE用の連携コードを作る」→ コピー
2. CHARACTER BASE の「設定」→「ほかの端末へ送る・受け取る」に貼って「つなぐ」

つなぐと、こんなことができます。

- MANGA BLOCKING の作品が、自分の MANGA MASTER BASE に自動で保存され、つないだ端末どうしで同じ中身になる（クラウド保存）
- MANGA MASTER BASE の画像ネームの下書きを MANGA BLOCKING へ送り、仕上がりを送り返す
- CHARACTER BASE も、iPhone ⇄ PC の間で「送る・受け取る」ができる
- キャラの設定は、CHARACTER BASE でコピーして、MANGA MASTER BASE・MANGA BLOCKING に貼る

連携コードは鍵の代わりです。人に見せないでください。いらなくなったら、MANGA MASTER BASE の設定からいつでも取り消せます。

## クラウド保存（しっかりコースだけ・自動）

- 作品を直すと、数秒後に自分の MANGA MASTER BASE に保存されます。電波が無いときは、つながってから保存します
- 保存できているかは、MANGA MASTER BASE は「設定」→「クラウド保存」、MANGA BLOCKING はホームのいちばん下で見られます。**アイコンを消す前や機種変更の前に「保存済み」を確かめてください**
- アイコンを入れ直したら、MANGA MASTER BASE はログイン、MANGA BLOCKING は連携コードを作って貼り直すと、作品が戻ります
- 2つの端末で同じ所を違う内容に直していたら、片方を「（iPhoneの分 …）」のような別の作品として残します
- **片方で作品を消すと、もう片方からも消えます。** 大事な作品は、バックアップも残しておいてください
- 画像などを置けるのは、2つのアプリの合計で約420MBまでです。いっぱいになってもお金はかからず、画面で知らせます

## 安全に使うために

- MANGA MASTER BASE は、パスワードを決めたときだけ、サーバーの機能（クラウド保存・受け渡し箱・AIとの直接連携）が動きます
- 同じ場所からパスワードを5回まちがえると、15分ロックされます（当てずっぽう対策）
- 作品が保存されるのは、あなたの Cloudflare アカウントの中です。配布元には届きません
- サーバーに置かれるのは、クラウド保存の作品・受け渡し箱の中身（一時置き場）・AIとの直接連携に使うものです
- **Cloudflare は無料プランのままにしてください。** 無料プランは、使える量を超えると止まるだけで、お金はかかりません

### MANGA MASTER BASE のパスワードを変えたいとき・あとから決めるとき

Cloudflare の画面で、MANGA MASTER BASE（Worker）を開き →「設定（Settings）」→「変数とシークレット（Variables and Secrets）」で、
名前「APP_PASSWORD」の **Secret**（秘密の値）を作り直します。変えると、すべての端末でログインし直しになります（作品は消えません）。

## 更新について

### 手軽コース

配布元が直すと、自動で新しい版になります。アプリを開き直すと、新しい版が使えます。

### しっかりコース（自分で取り込む）

ボタンで作ったアプリは、あなたのものとして独立しているので、新しい版は**自分のタイミングで取り込みます**。
アプリのホームに「新しい版 ○○ があります」と出たら、次のページを開いて、書いてあるとおりに進めてください（アプリごとに1回ずつ。**MANGA MASTER BASE を先に**）。

**更新のページ**：https://manga-master-base-app.heychuhbj.workers.dev/update.html

- 最初の1回だけ、「更新ボタン」を自分の置き場に入れます。ボタンで作った写しには、更新のしくみが入らないことがあるためです
- あなた専用の設定（アプリの名前・データベースの番号）は、そのまま残ります
- 作品・キャラは、更新しても消えません（念のため、更新の前にバックアップ（ZIP）を保存すると安心です）
- 中身を自分で直した形跡があるときは、上書きせずに止まります。直した部分が消えてもよいときは、「Run workflow」で「自分で直した部分を消して最新版にする」にチェックを入れて実行します

**元に戻したいとき**：Cloudflare の画面でそのアプリ（Worker）を開き、「Deployments（デプロイ）」から1つ前の版を選んで戻せます。
https://dash.cloudflare.com/?to=/:account/workers-and-pages

## ライセンス・無保証

個人で使うのは自由、アプリの中身を売るのは禁止です（PolyForm Noncommercial License 1.0.0）。**このアプリで作ったマンガやキャラは、あなたのものです。売るなど商用で使うのも自由です。**
アプリは現状のまま提供し、使ったことで起きた損害について作者は責任を負いません。大切な作品は、各アプリの「設定」でバックアップ（ZIP）を保存してください。
くわしくは [LICENSE.ja.md](LICENSE.ja.md)（日本語の説明）と [LICENSE](LICENSE)（英語の原文）を見てください。

---

このリポジトリは、MANGA MASTER BASE の配布版です。
