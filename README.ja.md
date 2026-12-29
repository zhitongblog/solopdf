# SoloPDF

> 無料・広告なし・完全ローカル動作のクロスプラットフォーム PDF リーダー＆オフライン文書ツールキット —— **ハイライトがそのままプレーンな Markdown ノート（`.annotations.md`）になります。**

[![Latest release](https://img.shields.io/github/v/release/zhitongblog/solopdf)](https://github.com/zhitongblog/solopdf/releases/latest)
[![License: MIT](https://img.shields.io/github/license/zhitongblog/solopdf?color=orange)](LICENSE)
[![Downloads](https://img.shields.io/github/downloads/zhitongblog/solopdf/total)](https://github.com/zhitongblog/solopdf/releases)
[![GitHub stars](https://img.shields.io/github/stars/zhitongblog/solopdf?style=flat&logo=github&color=yellow)](https://github.com/zhitongblog/solopdf/stargazers)
[![App Store](https://img.shields.io/badge/App_Store-iOS_%26_macOS-0D96F6?logo=apple&logoColor=white)](https://apps.apple.com/app/id6787712953)
[![Google Play Beta](https://img.shields.io/badge/Google_Play-Android_Beta-34A853?logo=googleplay&logoColor=white)](https://groups.google.com/g/solomd-android-testers)
[![Website](https://img.shields.io/badge/website-solopdf.doaipm.com-2563eb.svg)](https://solopdf.doaipm.com)

🌐 **[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md)**

[**最新版をダウンロード**](https://github.com/zhitongblog/solopdf/releases/latest) · [**App Store (macOS & iOS)**](https://apps.apple.com/app/id6787712953) · [**Android Beta (Google Play)**](https://groups.google.com/g/solomd-android-testers) · [**v1.4 更新履歴**](CHANGELOG.md) · [**公式サイト**](https://solopdf.doaipm.com) · [**連携アプリ：SoloMD**](https://solomd.app)

> [!TIP]
> **🤖 Android テスター募集中（Google Play クローズドテスト・2ステップ）：**
> 1. [**① Google テストグループに参加**](https://groups.google.com/g/solomd-android-testers)（Google Play と同じアカウントで「グループに参加」をクリック）
> 2. [**② テスターとして参加して Google Play からインストール**](https://play.google.com/apps/testing/app.solopdf) *（※先に①を完了しないと「利用できません」と表示されます）*

⭐ **SoloPDF を気に入っていただけたら、ぜひ GitHub で [Star](https://github.com/zhitongblog/solopdf) をお願いします！**（完全無料・広告ゼロ・MIT ライセンスのオープンソースプロジェクトです）

<p align="center">
  <img src="appstore-assets/mac-1.png" alt="SoloPDF — ハイライトがそのまま Markdown ノートに" width="88%" />
</p>

---

## SoloPDF の特徴

1. **ハイライト ＝ Markdown ファイル（`.annotations.md`）**
   PDF に引いたハイライト・下線・付箋・手書き・範囲スクリーンショットは、同じフォルダ内の `.annotations.md` に自動保存されます。[SoloMD](https://solomd.app) や Obsidian、VS Code、Git でそのまま編集・検索・バージョン管理でき、`solopdf://` リンクから元のページ位置へ一瞬でジャンプできます。
2. **Docker 不要・約 24 MB のネイティブ Stirling-PDF 級オフラインツール群（Copy-out 原則）**
   **Tauri 2 + Vue 3 + Rust** 製。スキャン傾き自動補正（Auto-Deskew）、Sauvola 適応二値化（スマホ撮影の影除去）、見開きスキャン中央分割（右綴じ漫画・古書対応）、17 ステップの一括パイプライン、完全墨消し（Redact）、小冊子・N-up 面付け、X.509 電子署名検証など 20 以上の機能を完全オフラインで実行。**元の PDF ファイルは一切変更しません。**
3. **学術研究ワークベンチ＆ Fill & Sign（v1.2–v1.4）**
   ローカル手書き署名ライブラリ・カメラ／画像からの PDF 生成・Ctrl+ホイール拡大縮小・Kindle 風タップページ送り＆下部進捗バーに対応。学術テーブル表示・コレクション分類・BibTeX 一括入出力・クイック引用（`⌘⇧K`）・複数論文横断の **ローカル BM25 RAG 質問（`[CiteKey, p.N]` クリックで該当論文へジャンプ）**＆**オフライン論文比較マトリクス（Markdown）** を搭載。さらにコマンドパレット（`⌘K`）、正規表現検索＆一括ハイライト、ホワイトアウト＆チェックマーク（`✓`/`✗`）記入、右クリック Google / Google Scholar 検索、数式 LaTeX 変換、表抽出、赤青ピクセル＆ A↔B 点滅比較（Blink Diff）に対応。
4. **CLI ＆ 59 ツールの MCP サーバー内蔵**
   Claude Code、Claude Desktop、Cursor からローカル PDF の単一／複数文書検索（BM25）、比較マトリクス生成、OCR、比較、墨消し、分割・結合を直接操作できます。

---

## インストール

```bash
# macOS (Homebrew)
brew install --cask zhitongblog/tap/solopdf

# Windows (Scoop)
scoop bucket add zhitongblog https://github.com/zhitongblog/scoop-bucket
scoop install solopdf
```

- **macOS (Apple Silicon & Intel Universal)**：[**GitHub Releases**](https://github.com/zhitongblog/solopdf/releases/latest)（`SoloPDF_*_universal.dmg`）または [**Mac App Store**](https://apps.apple.com/app/id6787712953)
- **Windows (x64 & ARM64)**：[**GitHub Releases**](https://github.com/zhitongblog/solopdf/releases/latest)（オフライン PP-OCRv4 モデル同梱）
- **Linux (x64 & ARM64)**：[**GitHub Releases**](https://github.com/zhitongblog/solopdf/releases/latest)（`.AppImage` / `.deb`）
- **iOS / iPadOS**：[**App Store**](https://apps.apple.com/app/id6787712953)
- **Android**：[**GitHub Releases**](https://github.com/zhitongblog/solopdf/releases/latest)（`app-universal-release.apk`）

---

## MCP サーバー接続例

```bash
# 読み取り専用（28 ツール）：
claude mcp add solopdf -- node /path/to/solopdf/dev-mcp/src/index.mjs

# Copy-out 文書編集・注釈追加も有効化（計 59 ツール）：
claude mcp add solopdf -- node /path/to/solopdf/dev-mcp/src/index.mjs --allow-write
```

## ライセンス

[MIT](LICENSE) · サードパーティライセンス表記は [NOTICE.md](NOTICE.md) をご覧ください。
