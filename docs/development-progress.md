# 開発進捗

更新日：2026-11-26（追記は「Issue #5/#4 対応（2026-11-26）」）。過去の検証記録（2026-10-19以前）はそのまま保持。要件の正本は[要件・開発指示書](copilot-dashboard-development.md)。

## M0: 基盤・安全条件・データ

- [x] Next.js/TypeScript、PostgreSQL、独立Nodeワーカーを構成。
- [x] version管理された初期schema、固定デモseed、Docker volume永続化。
- [x] 5枠CHECK制約、1枠1未解放予約の部分ユニーク制約、transaction、CAS要求version、Idempotency-Key、Outbox。
- [x] MockAdapter相当の処理をワーカーに実装。独立した共通AgentAdapter契約/実Provider実装は未実装。productionでローカルmock認証を拒否。
- [x] 5枠・予約排他・要求CAS・冪等キー・OutboxのVitest/PostgreSQLテスト。

## M1: 操作可能なモック

- [x] 5枠、要対応キュー、セッションイベント、Task、監査履歴。
- [x] 質問回答、権限判断、予算判断、Task開始、モック終了確認をAPI/DB/ワーカー/SSEに接続。
- [x] Genspark手動枠で返信案保存・コピー・反映自己申告を版/監査付きで記録。配信成功へ偽装しない。
- [x] DB再起動・画面再読込後に状態を復元。未取得費用を0として表示しない。
- [x] Playwright E2Eの専用DBランナーと、stale回答・権限分離・手動handoff・枠待機/解放・永続化シナリオを追加。
- [x] Playwrightブラウザー実行（2026-10-19、Ubuntu/Node 24/PostgreSQL 16.6/Chromium）。dev serverを`--hostname 127.0.0.1`で起動し、PM枠の特定方法を修正して合格。
- [x] HTTPスモーク: 質問受付、5枠目開始、満枠時のTask待機、終了確認後の予約解放と次Task開始。

## 既存実装の検証結果（履歴）

実行済み: `npm run typecheck`、`npm test` (5件)、`npm run test:integration` (枠/予約/CAS/冪等性/Outbox)、`npm run build` (Next.js 16.3.8)、`npm audit`。production dependencyは0件、全依存監査も0件。

実行できなかった確認（過去のDev Container）: `npm run test:e2e`はChromium起動時に共有ライブラリ不足で停止。当時はroot操作による依存追加を行っていない。画面/API/SSE/手動handoffはHTTPスモーク済みだが、実ブラウザーでのレイアウト・アクセシビリティ確認は未完了。結果不明POSTの切断注入と同時利用者のブラウザー競合も未検証。これらの結果を現在の環境での合否と解釈しない。

## R0: 汎用ハーネスの要件再整理（2026-10-19）

- [x] 汎用ハーネスをagentstack自体に持たせる方向、開発支援/承認付き業務フロー、Studio環境・ライセンス利用可能の申告を確認。
- [x] 正本を1.1の要件案に改訂。現状差分、用語、UC01/02、HR01〜12/NFR01〜03、AT23〜27、未決事項Q01〜06、R0とM2-Hを追加。
- [x] アーキテクチャ、接続準備状況、判断記録、運用境界を同期。実装/目標/履歴/未検証を分離。
- [ ] R0担当者名・レビュー日、UC02の具体的操作と副作用を確定（Q01）。
- [ ] 初期runtime/方式を比較し、根拠と契約試験計画を承認（Q02）。
- [ ] Session/Runと版の関係、完全な状態遷移、認証/隔離/保持の境界を確定（Q03/04）。
- [ ] 性能・費用・復旧・保持の数値、評価ケース、MVP/backlog/概算を確定（Q05）。
- [ ] Must全件の受入条件・検証方法・追跡をレビューし、人間が要件ベースラインを承認。

文書草案の作成はR0全工程の完了を意味しない。実装、DB schema/migration、runtime導入、実接続・課金・本番公開は今回変更していない。

## M2/M2-H: モックでの最小実装（2026-10-19、R0未承認のため仮実装）

判断待ちの仮定は[仮実装・判断待ち一覧](provisional-decisions.md)に記録した。R0承認の代替ではない。

- [x] 執行役入力から企画・業務要求の草案（定型モック）を保存。PdMモックで開発要件、PMモックで依存付きTaskを生成。
- [x] 成果物の版追加（追記のみ）、最新draft版だけの承認/差戻し、上流未承認時の下流承認拒否。
- [x] 上流版変更で旧版superseded、下流版upstream_changed、参照Taskをblocked。旧版の承認・旧要件からの開始を拒否。
- [x] Task依存の循環検知、未完了依存のTask開始拒否、role指定Taskの同role枠割当。
- [x] Session終了とTask検証を分離（review_pending→合格/差戻し、`task_reviews`）。
- [x] Agent定義版（instructions/model/許可Tool/Tool上限）を起動時にSessionへ固定。新版有効化で稼働中Sessionを上書きしない。
- [x] 承認付き模擬Tool `mock_ticket_update`：未登録/未許可Tool・不正引数を拒否、actionDigestで承認を束縛、引数変更・再利用で実行しない、回数上限、結果不明時の予約維持・自動再送なし・照合。
- [x] Provider能力表（mock以外unverified）で未確認Providerの起動・Tool実行を拒否。
- [x] 検証: `npm run typecheck`、`npm test`（9件）、`npm run test:integration`、`npm run test:workflow`、`npm run test:e2e`（2件）、`npm run build`、`npm audit`（0件）。
- [ ] 子エージェント検知・隔離、Knowledge/Memory、時間・費用上限、SSE再接続差分、同時利用者競合、ワーカー強制停止の障害注入。

## Issue #5/#4 後続対応（2026-11-26）

実行環境: macOS 26.6.2 / Node v26.13.0 / PostgreSQL 16.6（Docker・aarch64）/ Playwright 1.56.1。

### 修正

- 企画・業務要求の草案作成で、送信失敗（503・接続断・タイムアウト相当）時に执行役の入力草稿を保持し、同じ内容の再試行は同じIdempotency-Keyでサーバー側冪等再送（200・`replayed:true`）となる。再送時は成功文言ではなく「同じ操作はすでに受け付け済みです。」を優先表示した（従来は成功文言が優先され再送が隠れていた）。
- SSE（`/api/v1/events`）は `Last-Event-ID` 未添付の初回接続を最新以降から開始し、全履歴を再再生しない。有効なカーソルのみ差分追っかけ、空・不正値は最新開始にフォールバック。
- 質問回答・権限/予算判断・Task開始ルートは楽観的CAS競合を409（ApiError）で返し、回答kind不一致も409で分離。例外→HTTP変換は `src/server/api.ts` の `errorResponse` に統一し、Postgres一意制約衝突（23505）はPG生メッセージを返さず409 `Conflicting concurrent request` にマップする。
- Task開始は有効なAgent定義版が無いTaskを409で拒否。キュー保持理由を `role_slot_busy_or_locked` と `no_free_slot` に分離し監査イベントへ記録。P09フォールバック（reviewer役割枠が無いため他mock枠で実行）は監査へ割当枠・役職・`roleMatched=false` を記録し、UIへ仮方針チップを表示。

### 検証の追加・拡張

- `tests/e2e/workflow.spec.ts`: 3件追加（同ファイル計4件）。503応答で入力を保持→同一内容リトライ成功・502応答（サーバー到達済み）で再試行しても草案が重複しない・接続断で入力を保持。
- `tests/e2e/manual-handoff.spec.ts`（新規）: 2ウィンドウ競合で、未保存稿を保持したまま相手の稿が「取り込む」対象として提示され、破棄（「自分の稿を保持」）したままの保存はCASが409で止めて上書きせずpreviewが再出現すること、取り込み後は同じ画面で保存し直せること（409が恒久化しないこと）を検証。E2E全体は `dashboard.spec.ts` 1件＋`manual-handoff.spec.ts` 1件＋`workflow.spec.ts` 4件で計6件。
- `src/domain/manual-handoff-sync.ts`／`src/domain/manual-handoff-sync.test.ts`（新規）: 手動ハンドオフの稿と`expectedVersion`の同期規則を純関数化し、未保存編集時に版を進めない／取り込みで稿と版が同時に前進する／クリーン時は稿と版を揃える／後着した旧スナップショットは無視／破棄（dismissal）は記録された状態として同一版のみ沈黙、を8ケースで固定。
- `scripts/workflow-check.ts` 拡張: キュー保持理由の分離、有効定義なしTaskの開始拒否（409）、全枠占用時の `no_free_slot`、P09フォールバックの監査内容。
- `scripts/interaction-check.ts`（新規）: 同一要求への同時回答/判断は単一書き手で202×1と409×1のみ、同一キー再送の冪等、キー使い回し（別payload）409、kind不一致409。
- `scripts/events-check.ts`（新規）: ヘッダー無しは最新以降、有効カーソルは差分、カーソル0は全追っかけ、空・不正値は最新開始。

### 検証結果（2026-11-26・当環境・専用DB・QA-3再指摘対応後に再実行）

- `npm run typecheck`: 合格
- `npm test`: 17件合格（6ファイル）
- `npm run test:integration`: 合格
- `npm run test:workflow`: 合格
- `npm run test:interaction`: 合格（新規）
- `npm run test:events`: 合格（新規）
- `npm run test:e2e`（`E2E_BROWSER_CHANNEL=chrome`）: 6件合格
- `npm run build`: 合格

### PR #6 QA指摘対応

- QA-1: 質問回答／権限・予算判断／Task開始の3ルートのcatchを `errorResponse` に統一し、Postgres `23505`（一意制約衝突）をPG生メッセージではなく409 `Conflicting concurrent request` として返す。advisory lockのキーが `session_id` のため、同一Idempotency-Keyを別interactionへ同時送信すると従来503経路に到達し得た。
- QA-2: `scripts/interaction-check.ts` に同一キー異対象の同時送信レースと、ブロック中の `commands` INSERT を別clientでcommitして `23505` を決定的に発生させるケースを追加（败者は409、`commands` は1行のみ、PG生メッセージを返さないことを検証）。
- QA-3: `ManualHandoffPanel` のversion syncで、未保存編集がある場合はサーバー版を取り込まず通知を立てる。版が**前進**した場合のみ採用するため、取得順の入れ替えで後着した古いスナップショットが `expectedVersion` を巻き戻さない（初版は未保存編集時に版だけ前進させ、後述の再指摘で作り直し）。
- QA-4: `/api/v1/events` のtickを `stop()`／`safeEnqueue()` に集約し、cancel後に再開したawaitが復帰してもenqueueしない。enqueue失敗はクローズ処理と共通化し、unhandled rejection をなくした。
- 保留: `manual-handoffs`, `sessions/[id]/complete`, `audit-events`, `events` の各ルートが独自に `instanceof AuthenticationError` で401/503を分けている点は Issue #14 のスコープとして残す。

### PR #6 QA-3再指摘対応（新P1）

初版では「未保存編集があれば版を取り込まず通知だけ立てる」ため、(1) `syncedVersion` だけ前進して `expectedVersion` が置き去りになり、以後のpollが前進ガードで両分岐をスキップして409 `Handoff changed; reload before continuing` が再読込まで恒久化、(2) クリーン時パスも `draftText` を採用しないため、他ウィンドウが保存した稿を正しい `expectedVersion` で静かに上書きし得た。そこで **「見えている稿」と「書き込める版」を1つの値として扱う** 形へ作り直した。

- `src/domain/manual-handoff-sync.ts` に同期規則を抽出：版が前進した時だけ同期し、未保存編集（`draft !== savedText`）があれば版を進めずサーバー稿を `incoming` として提示、未保存編集がなければ稿・版・コピー/申告状態をサーバー稿へ同時に揃える。`adoptManualHandoff` で「取り込む」＝稿と版を同時に前進、`commitManualHandoff` で書き込み成功時は表示中の稿に対する版を必ず最新へ揃える。
- `src/components/dashboard.tsx` の `ManualHandoffPanel`: 上記を配線し、競合時はサーバー稿を read-only の「サーバー上の最新の稿」として表示、「取り込む」と「自分の稿を保持」を提示（通知文だけでは復旧できないためpreview必須）。`src/app/globals.css` に `.manual-conflict` を追加。
- 3次指摘（「自分の稿を保持」が恒久409の再発）: 破棄を `dismissedVersion`（**記録された状態**）として扱い、同一サーバー版の間だけ沈黙させる。破棄したまま保存すれば 409 なので、`submit()` の 409 catch で破棄を解いて保持済み快照から preview を即再表面化（リマウント不要）。同期判定は `syncedVersion` ではなく**表示中の稿に紐づく版 vs サーバー版**で行い、破棄後も競合が再表面化するのを保証。破棄後に編集を元へ戻した場合（未保存編集なし）は安全にサーバー稿を採用する。notice は「取り込む」が存在する時だけその操作を指示し、快照が競合を説明できない場合のみ「自動更新まで保存を再試行しない」旨へ切り替える。
- 追加検証: 単体8件（`src/domain/manual-handoff-sync.test.ts`：破棄中は沈黙／破棄解除・下位版の破棄記録で再表面化／既知より古い快照では再表面化しない／破棄後にクリーンなら採用）＋E2E 1件（保持→保存→409→preview再出現→上書きされない→取り込む→保存成功）。`tests/e2e/manual-handoff.spec.ts` の当該ステップは、409時の再表面化を外すと `サーバー上の最新の稿` 不出現で失敗することを確認済み。全suite再実行で `npm test` 17件合格（6ファイル）、`npm run test:e2e` 計6件合格。

### 環境上の注記

Playwright 1.56.1 同梱のChromium/Headless Shell はこの環境ではCDNダウンロードが停滞して入手できなかった。`playwright.config.ts` に `E2E_BROWSER_CHANNEL` を追加し、ローカルインストールのGoogle Chrome（headless）でE2Eを実行した。CI（Playwright管理のChromium）での実行は未検証で、CI構築は別途Issue化済み。

### この日の残課題（Issue登録済み）

CIワークフロー（#7）、AT13子エージェント検知・隔離（#8）、モーダルクローズ時の草稿保持（#9）、SSEクライアント側の差分復元（AT10、#10）、ワーカー強制停止の障害注入（#11）、使用量台帳と時間・費用上限（#12）、`src/domain/slot-policy.ts` の統合または削除（#13）、残りのルートの例外→HTTP変換の統一（#14）。

## 実装着手前のゲート

M2前にM1のE2E合格とレビューを記録する（Q06）。M2-H前にR0承認とM2基盤、M3前にM2-Hと実認証/隔離の準備を完了する。M3では選定runtime1つの承認済み範囲だけを検証し、未確認能力はdisabledを維持する。目標仕様のチェックリストを実装実績へ転記しない。

## 次の作業

1. R0の担当者・レビュー日とUC02の具体的操作を決め、Q01〜05を順に解消する。初期runtimeを推測で決めない。
2. 並行して現在のOS/Node/PostgreSQL/Playwrightの前提を確認し、専用DBでM1 E2Eを実行する。過去のDev Container対処をmacOSへ機械的に適用しない。
3. 予算判断、競合回答、結果不明POST、再起動復旧、監査表示の未検証項目を確認し、必要な試験を追加する。
4. R0の承認とM1合格後、M2→M2-H→M3の依存付き実装計画へ進む。
