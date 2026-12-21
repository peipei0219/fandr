# ファンDR

模擬国連のファンDR（趣味で書いた決議案）を集めて公開するサイトです。

- **読む**: 投稿されたDRが、文書番号（`FDR/2026/4` など）つきの決議案の体裁で並びます。キーワード・委員会・言語・タグで絞り込めます。
- **書く**: 投稿ページのエディタで書くと、決議案の紙面がその場で組み上がります。前文・主文・サブ条項（(a)(b)…、(i)(ii)…）の番号や書式はサイトが整えます。日本語と英語に対応しています。
- **集める**: 「GitHub で投稿する」を押すと、内容が入った GitHub Issue のフォームが開きます。自動で形式チェックが走り、運営が `approved` ラベルを付けると番号がついて掲載されます。

サーバーやデータベースは使わず、GitHub Pages と GitHub Actions だけで動きます。

## 手元で動かす

Node.js 20 以上が必要です。

```sh
npm install
npm run dev     # http://localhost:4321/ で確認（ファイルを変えると自動で再ビルド）
npm test        # データと処理のテスト
npm run build   # dist/ に静的サイトを書き出す
```

## 公開の準備（最初の1回）

1. **リポジトリを公開（public）にする。** 投稿者が Issue を作れるようにするためです。非公開のままだと、リポジトリに招待した人しか投稿できません（また、非公開リポジトリの GitHub Pages は有料プランが必要です）。
2. **GitHub Pages を有効にする。** Settings → Pages → Build and deployment の Source を「GitHub Actions」にします。`main` に push すると `.github/workflows/deploy.yml` が公開します。
3. **ラベルを2つ作る。** Issues → Labels で `dr-submission`（投稿フォームが自動で付けます）と `approved`（運営が掲載を決めたときに付けます）を作ります。
4. **サイトの URL を確認する。** `site.config.json` の `repo` と、`.github/ISSUE_TEMPLATE/submit-dr.yml` 内の投稿ページへのリンクを、実際のリポジトリ名・URL に合わせます。

## 投稿から掲載まで

```
投稿者                       GitHub Actions                     運営
──────                       ──────────────                     ────
エディタで書く
「GitHub で投稿する」
  → Issue を送信 ──────────▶ 形式チェック（ingest.yml の check）
                             結果を Issue にコメント
                                                                内容を確認
                                                                approved ラベルを付ける
                             content/drs/NNNN.yaml を作成 ◀──────┘
                             main にコミット → サイトを再公開
                             番号をコメントして Issue を閉じる
```

- 形式に問題がある投稿は、投稿者が Issue を編集すると再チェックされます。
- `approved` を付けたのに形式エラーだった場合は、ラベルが外れてエラー内容がコメントされます。
- 掲載したDRを直したり取り下げたりするときは、`content/drs/` のファイルを直接編集・削除してください。

## DRのデータ形式

1本のDRが `content/drs/` の YAML ファイル1つです。

```yaml
no: 4                     # 文書番号（取り込み時に自動で付く）
date: 2026-12-14          # 掲載日（同上）
issue: 12                 # 投稿された Issue の番号（同上）
title: 決議案のタイトル
committee: 経済社会理事会（ECOSOC）
agenda: 議題
language: ja              # ja か en
author: 投稿者名
sponsors: [日本, 大韓民国]
signatories: [フランス]
tags: [ネタ, 食べ物]
note: 投稿者のひとこと
opening: 総会は、          # 省略すると言語に合わせて自動
preambular:               # 前文
  - text: …ことを
    phrase: 認識し、       # 日本語は本文のあと、英語は本文の前に置かれる
operative:                # 主文（番号は自動）
  - text: 次の措置を
    phrase: 要請する。
    sub:                  # (a)(b)… さらに sub で (i)(ii)…（2段階まで）
      - text: サブ条項
```

本文中の `*アスタリスク*` は斜体になります。

## ファイル構成

| パス | 役割 |
| --- | --- |
| `content/drs/` | 掲載中のDR（1本1ファイル） |
| `src/lib/render.js` | DRを紙面のHTMLにする処理。ビルドとエディタのプレビューで共用 |
| `src/lib/validate.js` | DRデータの検証。エディタ・取り込み・ビルドで共用 |
| `src/lib/phrases.js` | エディタで候補に出す決まり文句 |
| `src/client/` | ブラウザで動く処理（一覧の絞り込み、DRページ、投稿エディタ） |
| `src/styles.css` | 見た目 |
| `scripts/build.mjs` | 静的サイトの書き出し |
| `scripts/ingest.mjs` | Issue からDRを検証・取り込み |
| `.github/ISSUE_TEMPLATE/submit-dr.yml` | 投稿フォーム |
| `.github/workflows/` | 公開（deploy）・取り込み（ingest）・PRのチェック（ci） |
