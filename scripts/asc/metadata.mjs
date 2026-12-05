// All App Store metadata for SoloPDF, in one editable place.
// release.mjs applies this every run (both platforms), so new versions inherit it.
// Subtitle ≤ 30 chars; keywords ≤ 100 chars; no price references outside the description
// (guideline 2.3.7).

export const appInfoLocalizations = {
  'zh-Hans': { name: 'SoloPDF', subtitle: '无广告的本地 PDF 阅读器', privacyPolicyUrl: 'https://solopdf.doaipm.com/privacy/' },
  'zh-Hant': { name: 'SoloPDF', subtitle: '無廣告的本地 PDF 閱讀器', privacyPolicyUrl: 'https://solopdf.doaipm.com/privacy/' },
  'en-US':   { name: 'SoloPDF', subtitle: 'Clean local-first PDF reader', privacyPolicyUrl: 'https://solopdf.doaipm.com/privacy/' },
  'ja':      { name: 'SoloPDF', subtitle: '広告なしのローカルPDFリーダー', privacyPolicyUrl: 'https://solopdf.doaipm.com/privacy/' },
};

const zhHans = {
  description: `SoloPDF 是一款干净、快速、完全本地运行的 PDF 阅读器与全离线文档工具箱 —— 没有广告、没有账号、不上传任何数据。

• 阅读与对比:多标签、目录大纲、页面缩略图、全文搜索、单页/双页对开/分屏并排;支持两版合同词级差异对比,以及针对扫描件/图纸的红青像素叠印与 A↔B 闪烁切换对比(Blink Diff),超大文件秒开。
• 高亮即笔记:选中文字高亮后,批注自动保存为 PDF 旁边的 Markdown 笔记文件(.annotations.md),可以用任何编辑器(包括我们的 SoloMD 与 Obsidian)直接打开、编辑、进版本管理;笔记里的 solopdf:// 链接可一键跳回原文位置。
• 学术与知识管理:框选页面区域一键将数学公式转为 LaTeX 或将表格提取为 Markdown / CSV;聚合多篇论文的 #标签 批注自动导出跨文档专题文献综述;一键导出 Anki / Obsidian 复习闪卡。
• 扫描件精修与全离线文档工具(严格遵循 Copy-out 原则,原文件永不修改):内置 17 步内存流水线与多文件批量处理、扫描件自动纠偏去黑边(Auto-Deskew)、Sauvola 自适应黑白二值化(彻底消除拍照阴影)、双页扫描中缝切分、空白页智能剔除、目录大纲智能生成、N-up 与小册子骑马钉拼版、水印与 Bates 编号、自动裁白边、真涂黑脱敏(Redact)、元数据清理、表单填写与扁平化、X.509/PKCS#7 数字证书验签与签名。
• 审阅与测量:内置 8 款多语言矢量标准图章与动态署名公章;支持标定比例尺测量图纸距离、周长与多边形面积。
• 支持独立开发(可选内购):所有功能 100% 永久免费;提供三档一次性自愿打赏内购(请喝杯咖啡 / 请吃顿工作餐 / 强力支持,非自动续费订阅),支持任意一档即可永久点亮专属「支持者」徽章。

所有处理都在你的设备上完成,不收集任何数据。`,
  keywords: 'pdf,阅读器,无广告,批注,笔记,markdown,扫描去阴影,文档对比,公式latex,脱敏,拼版,闪卡',
  promotionalText: '干净、快速、全本地的 PDF 阅读器与全离线工具箱 —— 高亮自动变成 Markdown 笔记。',
  supportUrl: 'https://solopdf.doaipm.com', marketingUrl: 'https://solopdf.doaipm.com',
  whatsNew: `更新内容:
• 修复 iOS 15.8 / iPad mini 4 打开白屏:降级构建目标兼容 Safari 15 并补齐旧版 WebKit 运行时支持
• 千页大 PDF 性能与内存大幅优化:改为按需分段加载、消除打开时的千页后台扫页与 O(N²) 渲染瓶颈、大目录懒解析并及时回收离屏页内存
• 学术工作台升级:新增书架合集与多选批量操作、跨论文局部 BM25 RAG 问答(可点击跳页引用)及离线多论文对比矩阵导出
• Fill & Sign 与效率提升:新增白框遮盖与快捷勾选/叉号标记、全局命令面板(Cmd+K)、正则搜索一键全部高亮及桌面端右键搜索菜单`,
};

const zhHant = {
  description: `SoloPDF 是一款乾淨、快速、完全本地執行的 PDF 閱讀器與全離線文件工具箱 —— 沒有廣告、沒有帳號、不上傳任何資料。

• 閱讀與對比:多分頁、目錄大綱、頁面縮圖、全文搜尋、單頁/雙頁對開/分割畫面並排;支援兩版合約字詞差異對比,以及針對掃描檔/圖紙的紅青像素疊印與 A↔B 閃爍切換對比(Blink Diff),超大檔案秒開。
• 螢光筆即筆記:選取文字加上螢光標記後,批註會自動儲存為 PDF 旁邊的 Markdown 筆記檔(.annotations.md),可以用任何編輯器(包括我們的 SoloMD 與 Obsidian)直接開啟、編輯、納入版本管理;筆記中的 solopdf:// 連結可一鍵跳回原文位置。
• 學術與知識管理:框選頁面區域一鍵將數學公式轉為 LaTeX 或將表格提取為 Markdown / CSV;聚合多篇論文的 #標籤 批註自動匯出跨文件專題文獻綜述;一鍵匯出 Anki / Obsidian 複習閃卡。
• 掃描精修與全離線文件工具(嚴格遵循 Copy-out 原則,原檔案永不修改):內建 17 步記憶體流水線與多檔案批次處理、掃描自動糾偏去黑邊(Auto-Deskew)、Sauvola 自適應黑白二值化(徹底消除拍照陰影)、雙頁掃描中縫切分、空白頁智慧剔除、目錄大綱智慧生成、N-up 與小冊子騎馬釘拼版、浮水印與 Bates 編號、自動裁白邊、真塗黑脫敏(Redact)、中繼資料清理、表單填寫與平面化、X.509/PKCS#7 數位憑證驗簽與簽章。
• 審閱與測量:內建 8 款多語言向量標準圖章與動態署名公章;支援標定比例尺測量圖紙距離、周長與多邊形面積。
• 支持獨立開發(可選內購):所有功能 100% 永久免費;提供三檔一次性自願打賞內購(請喝杯咖啡 / 請吃頓工作餐 / 強力支持,非自動續費訂閱),支持任意一檔即可永久點亮專屬「支持者」徽章。

所有處理都在你的裝置上完成,不收集任何資料。`,
  keywords: 'pdf,閱讀器,無廣告,批註,筆記,markdown,掃描去陰影,文件對比,公式latex,脫敏,拼版,閃卡',
  promotionalText: '乾淨、快速、全本地的 PDF 閱讀器與全離線工具箱 —— 螢光標記自動變成 Markdown 筆記。',
  supportUrl: 'https://solopdf.doaipm.com', marketingUrl: 'https://solopdf.doaipm.com',
  whatsNew: `更新內容:
• 修復 iOS 15.8 / iPad mini 4 開啟白屏:降級建置目標相容 Safari 15 並補齊舊版 WebKit 執行期支援
• 千頁大 PDF 效能與記憶體大幅優化:改為按需分段載入、消除開啟時的千頁背景掃頁與 O(N²) 渲染瓶頸、大目錄延遲解析並即時回收離屏頁記憶體
• 學術工作台升級:新增書架合集與多選批次操作、跨論文局部 BM25 RAG 問答(可點擊跳頁引用)及離線多論文對比矩陣匯出
• Fill & Sign 與效率提升:新增白框遮蓋與快捷勾選/叉號標記、全域命令面板(Cmd+K)、正則搜尋一鍵全部標記及桌面端右鍵搜尋選單`,
};

const enUS = {
  description: `SoloPDF is a clean, fast, fully local PDF reader and offline document toolkit — no ads, no account, nothing ever uploaded.

• Reading & Visual Diff: multiple tabs, outline, page thumbnails, full-text search, two-page spread, split view, word-level text comparison, plus pixel Red/Cyan overlay and A/B Blink Compare for scanned contracts and CAD drawings. Huge files open instantly.
• Highlights become notes: highlight any text and the annotation is saved as a companion Markdown file (.annotations.md) right next to the PDF — open, edit, and version it with SoloMD, Obsidian, VS Code, or Git. solopdf:// deep links jump straight back to the exact passage.
• Academic & Study Superpowers: box-select formulas into LaTeX or tables into Markdown / CSV; aggregate #tags across multiple papers into a Cross-PDF Topic Digest; export flashcards to Anki (.tsv) or Obsidian Spaced Repetition.
• Scan Mastery & Offline Toolkit (strictly copy-out, original files are never modified): 17-step in-memory batch pipeline, scan Auto-Deskew & border cleanup, Sauvola adaptive B&W binarization (removes camera shadows), 2-up scan split, blank page removal, smart outline generator, N-up & saddle-stitch booklet imposition, watermarks & Bates numbering, auto-crop margins, lossless image extraction, true content-stream redaction, metadata sanitization, form filling & flattening, and X.509 / PKCS#7 digital signature verification & signing.
• Review & Measurement: 8 localized vector stamps + dynamic author/date stamps; calibrated scale ruler for measuring distance, perimeter, and polygon area.
• Optional Tip Jar: 100% of SoloPDF features are free forever. Three optional one-time tip tiers (Buy a Coffee / Buy a Lunch / Generous Support, non-renewing) unlock the "Supporter" badge.

Everything runs on your device. No data collection.`,
  keywords: 'pdf,reader,markdown,annotate,ocr,deskew,redact,compare,latex,booklet,flashcards,obsidian',
  promotionalText: 'A clean, fast, local-first PDF reader & toolkit — highlights become Markdown notes.',
  supportUrl: 'https://solopdf.doaipm.com', marketingUrl: 'https://solopdf.doaipm.com',
  whatsNew: `What's New:
• Fixed iOS 15.8 / iPad mini 4 white screen on launch by lowering the build target for Safari 15 and adding missing WebKit shims
• Major performance & memory overhaul for 1000+ page PDFs: true on-demand range loading, skipped eager full-doc background sweeps, O(1)/O(log N) scroll & page-turn hot paths, lazy large-outline resolution, and offscreen page memory cleanup
• Academic Workbench: Collections & multi-select, cross-paper local BM25 RAG Q&A with clickable page citations, and offline Comparison Matrix export
• Fill & Sign & Productivity: Whiteout & one-tap check/cross stamps, Global Command Palette (Cmd+K), regex Highlight All, and desktop right-click search menu`,
};

const ja = {
  description: `SoloPDF は、広告なし・アカウント不要・完全ローカル動作の高速な PDF リーダー＆オフライン文書ツールキットです。データが外部へ送信されることは一切ありません。

• 閲覧＆高精度な差分比較:マルチタブ、目次アウトライン、ページサムネイル、全文検索、見開き・分割表示に対応。テキスト比較に加え、スキャン契約書や図面の微細な変更を見抜く赤青ピクセル重ね合わせ＆ A/B 点滅比較(Blink Diff)を搭載。
• ハイライトがそのままノートに:テキストをハイライトすると、注釈が PDF と同じ場所に Markdown ノートファイル(.annotations.md)として保存されます。SoloMD や Obsidian などのエディタで編集でき、solopdf:// リンクから元の箇所へワンタップで戻れます。
• 学術研究・学習支援:範囲選択で数式を LaTeX に変換、表を Markdown / CSV として抽出。複数論文の #タグ 注釈をまとめるトピック総説出力や、Anki (.tsv)・Obsidian 暗記カード書き出しに対応。
• スキャン補正＆完全オフライン文書ツール(元ファイルを変更しない Copy-out 方式):17ステップの一括バッチパイプライン、スキャン傾き自動補正(Auto-Deskew)、Sauvola 適応二値化(スマホ撮影の影除去)、見開きスキャン分割、空白ページ削除、目次の自動生成、N-up・小冊子(中綴じ)面付け、透かし・ベイツ番号、余白自動トリミング、完全墨消し(Redact)、メタデータ消去、フォーム入力・フラット化、X.509/PKCS#7 電子署名の検証・署名。
• スタンプと計測:8種類の多言語ベクタースタンプと日付・署名入り動的スタンプ、縮尺校正対応の距離・周囲長・面積計測ツールを搭載。
• 開発者へのサポート(任意):すべての機能は永久に 100% 無料です。3段階の買い切り型チップ(自動更新なし)で「サポーター」バッジを点灯できます。`,
  keywords: 'pdf,リーダー,注釈,markdown,ノート,スキャン補正,影除去,差分比較,数式latex,墨消し,面付け,暗記',
  promotionalText: '広告なし・完全ローカルの PDF リーダー＆ツール。ハイライトが Markdown ノートになります。',
  supportUrl: 'https://solopdf.doaipm.com', marketingUrl: 'https://solopdf.doaipm.com',
  whatsNew: `アップデート内容:
• iOS 15.8 / iPad mini 4 での起動時白画面を修正(Safari 15 互換ビルドと WebKit ポリフィル追加)
• 1000ページ超の大容量 PDF を大幅高速化:オンデマンド分割読込、起動時の全ページ背景スキャン廃止、スクロール/ページ送り最適化、巨大目次の遅延解決、オフスクリーンページのメモリ解放
• 学術ワークベンチ強化:コレクション分類、複数論文横断ローカル BM25 RAG 質問応答、オフライン比較マトリクス出力
• Fill & Sign ＆操作性改善:白塗り(Whiteout)とチェック/バツ記号、コマンドパレット(Cmd+K)、正規表現一括ハイライト、右クリック検索メニュー`,
};

export const versionLocalizations = { 'zh-Hans': zhHans, 'zh-Hant': zhHant, 'en-US': enUS, 'ja': ja };

export const appFields = {
  primaryCategory: 'PRODUCTIVITY',
  contentRightsDeclaration: 'DOES_NOT_USE_THIRD_PARTY_CONTENT',
  copyright: '2026 doaipm',
  releaseType: 'AFTER_APPROVAL',
};

export const reviewContact = {
  contactFirstName: 'Xiangdong',
  contactLastName:  'Li',
  contactPhone:     process.env.ASC_CONTACT_PHONE || '+86 17326068045',
  contactEmail:     process.env.ASC_CONTACT_EMAIL || 'lixd220@gmail.com',
  demoAccountRequired: false,
  notes: `SoloPDF is a fully local PDF reader and offline document toolkit. No account needed, no server component.

IN-APP PURCHASES (VOLUNTARY TIP JAR): This version includes three optional one-time tip tiers (app.solopdf.tip.coffee, app.solopdf.tip.meal, app.solopdf.tip.feast) via StoreKit. 100% of SoloPDF's PDF reading, annotation, and document processing features are completely free without any purchase. Tipping any tier simply unlocks a cosmetic "Supporter" badge in Settings/Library.

OPTIONAL "ASK AI" FEATURE: it is OFF by default and SoloPDF ships no AI service of its own. A user can turn it on in Settings and enter their own OpenAI-compatible endpoint (for example a local Ollama / LM Studio server on their own computer). Before any text is sent, the app shows a consent sheet naming the exact endpoint and stating whether it is on the local machine or online. All other features work 100% offline.

SAMPLE PDF: https://solopdf.doaipm.com/sample.pdf — download in Safari, then in SoloPDF tap "Open PDF" and pick it from Files > Downloads (or use any of your own PDFs).

Support page: https://solopdf.doaipm.com/#support (email lixd220@gmail.com).`,
};

// Age rating → 4+ (everything none/false). Apple's schema requires ALL these keys.
export const ageRating = {
  alcoholTobaccoOrDrugUseOrReferences: 'NONE', contests: 'NONE', gamblingSimulated: 'NONE',
  horrorOrFearThemes: 'NONE', matureOrSuggestiveThemes: 'NONE', medicalOrTreatmentInformation: 'NONE',
  profanityOrCrudeHumor: 'NONE', sexualContentGraphicAndNudity: 'NONE', sexualContentOrNudity: 'NONE',
  violenceCartoonOrFantasy: 'NONE', violenceRealistic: 'NONE', violenceRealisticProlongedGraphicOrSadistic: 'NONE',
  gunsOrOtherWeapons: 'NONE',
  gambling: false, unrestrictedWebAccess: false, advertising: false, lootBox: false,
  userGeneratedContent: false, ageAssurance: false, healthOrWellnessTopics: false,
  messagingAndChat: false, parentalControls: false,
};

const dir = new URL('../../appstore-assets/', import.meta.url).pathname;
export const screenshots = {
  IOS: { dir, sets: [
    { displayType: 'APP_IPHONE_67',        files: ['ios-1.png', 'ios-2.png', 'ios-3.png', 'ios-4.png'] },
    { displayType: 'APP_IPAD_PRO_3GEN_129', files: ['ipad-1.png', 'ipad-2.png', 'ipad-3.png'] },
  ] },
  MAC_OS: { dir, sets: [
    { displayType: 'APP_DESKTOP', files: ['mac-1.png', 'mac-2.png', 'mac-3.png'] },
  ] },
};

// Per-platform release plan: store version string must match the attached build's train.
export const platforms = {
  IOS:    { versionString: '1.3.1', buildVersion: '1.3.1' },
  MAC_OS: { versionString: '1.12.0', buildVersion: '1.12.0' },
};
