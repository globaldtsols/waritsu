# AgentStack AI Control Room

要件は[要件定義書](docs/requirements.md)、構成と安全境界は[基本設計書](docs/design.md)、開発ゲートは[開発指示書（フェーズごと）](docs/development-instructions.md)を参照してください。現段階は認証情報不要のローカル専用モックです。実サービスAPIへは接続しません。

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

## 検証

```bash
npm run typecheck
npm test
npm run test:integration
npm run test:workflow
npm run test:e2e
npm run build
npm audit
```

Playwright E2EはPostgreSQLに専用DBを作成/削除する権限とChromiumのOSライブラリが必要です。Chromiumがダウンロードできない環境では `E2E_BROWSER_CHANNEL=chrome`（ローカルChrome）で実行できます（CI側Chromiumでの検証は未了、Issue #7）。操作手順と制約は[基本設計書「ローカル運用」](docs/design.md)を参照してください。

## 現在の境界

- 5つの固定枠と、未解放予約をDB制約で管理します。
- Session終了・枠解放は、モックワーカーが終了根拠を記録した後に限ります。
- 利用量は「未取得」と表示し、外部接続はすべて無効です。
- ローカルDBはDocker volumeに残ります。テスト専用E2E DB以外を自動削除しません。
- 現在地・残課題（Issue対応表）・フェーズ別の作業・検証記録（逐語アーカイブ）は[開発進捗書（フェーズごと）](docs/development-progress.md)、フェーズゲートは [開発指示書（フェーズごと）](docs/development-instructions.md) を参照してください。
- M2/M2-Hのモック実装で置いた仮の判断は[基本設計書「仮実装・判断待ち（P01–P20）」](docs/design.md)にあります。