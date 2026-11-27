# AgentStack — 汎用AIエージェントハーネス

AIセッションを最大5つの固定枠で運用する「汎用AIエージェントハーネス」のローカル実装です。現段階は**認証情報不要のローカル専用モック**で、実サービスAPIへは接続しません。技術構成・内部APIは[基本設計書](docs/design.md)の提案仕様であり、提供元の公式仕様ではありません。

## ドキュメント（4文書体系）

| 文書 | 内容（役割） |
|---|---|
| [要件定義書](docs/requirements.md) | 要件・受入条件・受入テスト（AT）・未決事項Q01〜Q07の**唯一の正本** |
| [基本設計書](docs/design.md) | 現行構成・実装構成提案・内部API案・目標構成・ローカル運用・Provider Readiness・技術判断記録・仮実装/判断待ち（P01〜P20） |
| [開発指示書（フェーズごと）](docs/development-instructions.md) | 共通の使い方とプロンプト・作業ルール・PH1〜PH10の入口/出口ゲート（CTO承認制）・各段階の仕様チェックリスト |
| [開発進捗書（フェーズごと）](docs/development-progress.md) | 現在地サマリ・残課題のIssue対応表・フェーズ別の作業・検証記録（逐語アーカイブ） |

**書き分けルール**（更新が必要なとき）: 要件・受入条件の変更は要件定義書のみ／技術構成・公式技術判断は基本設計書／ゲート条件の変更は開発指示書（CTO承認なしに不可）／日付入りの作業・検証記録は開発進捗書の該当PH節へ追記（過去条目は改変しない）／残課題・バグはGitHub Issueのみ（二重管理しない）。詳細は[開発進捗書](docs/development-progress.md)冒頭のルール表が正本。

## 現状サマリ（詳細は開発進捗書が正本）

- フェーズ: **PH1〜PH4完了**（Issue #5 の人間検収は 2026-11-27 合格・クローズ済み）。**PH5/G0 通過**（Q01〜Q07・Issue #4・G1 設計レビュー・検収・正式署名〔Takashi Inaba／PO・CEO〕完了、RAI v1.0 承認）、**PH6 完了**（CI・#7・#9・#10・#13〜#16、PR #23）、**PH7 完了**（ワーカー強制停止障害注入、Issue #11・PR #35）、**PH8 完了**（利用量台帳・上限警告・AT33、Issue #12・PR #38）、**PH9 完了**（子エージェント検知・隔離 AT13・モック契約レベル、Issue #8・PR #39）。**PH10 はモックレベルの準備のみ完了**（kill switch・ロールバック手順書・G3 証拠台帳・#25 クローズ）。実環境ゲートは **Issue #40 に人間承認待ちで保留**。
- 残課題は GitHub Issue 正本。現状 OPEN: **#36**（実 runtime 向け lease/fencing 設計）、**#40**（PH10/M3 実環境ゲート・人間承認待ち）。#25（changes_requested 統一）・#8・#11・#12 は close（2026-11-27）。Must 全件レビューは未決事項（r0 資料 §13）。
- M2/M2-Hのモック実装で置いた仮の判断は[基本設計書「仮実装・判断待ち（P01–P20）」](docs/design.md)に記録し、Q02/Q04等の人間判断を待ちます。

## 起動

必要環境: Node.js 24、npm 11、Docker Compose。

```bash
cp .env.example .env.local
npm install
docker compose up -d postgres
npm run dev
```

別のターミナルでモックワーカーを起動します。

```bash
npm run worker
```

画面は http://localhost:3000 で開きます。PostgreSQLのDocker volumeに操作結果が保存され、回答・承認はDBのoutboxをワーカーが処理します。デモユーザーはローカル開発専用のApproverです。本番環境ではモック認証を拒否します。

### 管理者のみでログインする（IdP 連携までの過渡措置）

Entra ID / SAML 連携（Issue #48）が完了するまで、ログインは**管理者アカウント 1 名のみ**を許可します。認証情報生成:

```bash
npm run auth:generate -- <username>
```

出力される `AGENTSTACK_ADMIN_PASSWORD_HASH` と `AGENTSTACK_SESSION_SECRET` を `.env.local` に設定します（本番は Azure Key Vault / AWS Secrets Manager）。パスワードの平文は保存しません。`MOCK_AUTH_ENABLED=true` は development/test 専用で、production では設定しても常に拒否します。

## 検証

```bash
npm run typecheck
npm test
npm run test:integration
npm run test:workflow
npm run test:interaction
npm run test:events
npm run test:e2e
npm run build
npm audit
```

Playwright E2EはPostgreSQLに専用DBを作成/削除する権限とChromiumのOSライブラリが必要です。Chromiumがダウンロードできない環境では `E2E_BROWSER_CHANNEL=chrome`（ローカルChrome）で実行できます。CI（GitHub Actions／Issue #7、`.github/workflows/ci.yml`）では CI 側 Chromium ダウンロード（`npx playwright install --with-deps chromium`）で実行し、`E2E_BROWSER_CHANNEL` は設定しません。CI側Chromiumでの合格記録は最初のGREENランまで未了です。操作手順と制約は[基本設計書「ローカル運用」](docs/design.md)を参照してください。

## 現在の境界

- 5つの固定枠と、未解放予約をDB制約で管理します。
- Session終了・枠解放は、モックワーカーが終了根拠を記録した後に限ります。
- 利用量は「未取得」と表示し、外部接続はすべて無効です。
- ローカルDBはDocker volumeに残ります。テスト専用E2E DB以外を自動削除しません。
