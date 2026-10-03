# 開発進捗

## M0: 基盤・安全条件・データ

- [x] Next.js/TypeScript、PostgreSQL、独立Nodeワーカーを構成。
- [x] version管理された初期schema、固定デモseed、Docker volume永続化。
- [x] 5枠CHECK制約、1枠1未解放予約の部分ユニーク制約、transaction、CAS要求version、Idempotency-Key、Outbox。
- [x] MockAdapterだけを実装。productionでローカルmock認証を拒否。
- [x] 5枠・予約排他・要求CAS・冪等キー・OutboxのVitest/PostgreSQLテスト。

## M1: 操作可能なモック

- [x] 5枠、要対応キュー、セッションイベント、Task、監査履歴。
- [x] 質問回答、権限判断、予算判断、Task開始、モック終了確認をAPI/DB/ワーカー/SSEに接続。
- [x] Genspark手動枠で返信案保存・コピー・反映自己申告を版/監査付きで記録。配信成功へ偽装しない。
- [x] DB再起動・画面再読込後に状態を復元。未取得費用を0として表示しない。
- [x] Playwright E2Eの専用DBランナーと、stale回答・権限分離・手動handoff・枠待機/解放・永続化シナリオを追加。
- [ ] Playwrightブラウザー実行。Chromium共有ライブラリがDev Containerにないため未実行。
- [x] HTTPスモーク: 質問受付、5枠目開始、満枠時のTask待機、終了確認後の予約解放と次Task開始。

## 検証結果

実行済み: `npm run typecheck`、`npm test` (5件)、`npm run test:integration` (枠/予約/CAS/冪等性/Outbox)、`npm run build` (Next.js 16.3.8)、`npm audit`。production dependencyは0件、全依存監査も0件。

実行できなかった確認: `npm run test:e2e`はChromium起動時に共有ライブラリ不足で停止。`sudo npx playwright install-deps chromium`等のroot操作はこの環境で行っていない。画面/API/SSE/手動handoffはHTTPスモーク済みだが、実ブラウザーでのレイアウト・アクセシビリティ確認は未完了。結果不明POSTの切断注入と同時利用者のブラウザー競合も未検証。

## 次の作業

1. Dev ContainerにPlaywright Chromium依存を追加し、M1 E2Eを実行。
2. E2Eで予算判断、競合回答、結果不明POST、再起動復旧、監査表示を拡張。
3. M2へ進む前にM1のE2E合格とレビューを完了。
