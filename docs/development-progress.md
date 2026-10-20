# 開発進捗

更新日：2026-10-19。要件の正本は[要件・開発指示書](copilot-dashboard-development.md)。チェック済みは既存の実装/検証記録であり、今回の文書改訂でコードテストを再実行したものではない。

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

## 実装着手前のゲート

M2前にM1のE2E合格とレビューを記録する（Q06）。M2-H前にR0承認とM2基盤、M3前にM2-Hと実認証/隔離の準備を完了する。M3では選定runtime1つの承認済み範囲だけを検証し、未確認能力はdisabledを維持する。目標仕様のチェックリストを実装実績へ転記しない。

## 次の作業

1. R0の担当者・レビュー日とUC02の具体的操作を決め、Q01〜05を順に解消する。初期runtimeを推測で決めない。
2. 並行して現在のOS/Node/PostgreSQL/Playwrightの前提を確認し、専用DBでM1 E2Eを実行する。過去のDev Container対処をmacOSへ機械的に適用しない。
3. 予算判断、競合回答、結果不明POST、再起動復旧、監査表示の未検証項目を確認し、必要な試験を追加する。
4. R0の承認とM1合格後、M2→M2-H→M3の依存付き実装計画へ進む。
