# ローカル運用

## 起動

1. `.env.example`を`.env.local`へ複写。値はローカル開発用のみ。
2. `docker compose up -d postgres`でPostgreSQLを起動。
3. `npm run dev`でWeb/APIを起動。
4. 別ターミナルで`npm run worker`を起動。
5. `http://localhost:3000`を開く。初期DB schemaとデモseedは初回API/worker接続時に作成される。

Docker volume `workstack-postgres`は再起動しても残る。`docker compose down -v`はDBを削除するため、明示的にデモデータを破棄すると決めた場合以外は実行しない。

## 状態の扱い

- 「受付」は内部DB登録。「処理確認」はworkerがモック結果を観測した状態。
- `cancel_requested`だけでは予約を解放しない。MockAdapterの終了根拠と`released_at`を確認する。
- 手動ハンドオフの保存・コピー・反映自己申告は外部送信ではない。手動Sessionは終了根拠を確認するまで枠を保持する。
- workerが止まった場合は同じコマンドを外部に再送しない。モックoutboxはworker再起動後にDBから再処理される。
- DB接続切れ・同期遅延は状態不明/エラーとして扱い、完了や0利用量に置換しない。
- 監査履歴は`GET /api/v1/audit-events`と「アクティビティ」で確認する。監査/SessionEventは初期段階では保持期限による自動削除を行わない。

## E2E

`npm run test:e2e`はPostgreSQLの`DATABASE_URL`に接続し、`workstack_e2e_<process id>`という専用DBを作成し、実行後にそのDBだけを削除する。接続ユーザーにはCREATE/DROP DATABASE権限が必要。

Playwright ChromiumのOSライブラリも必要。Dev Containerで不足が出る場合は、開発イメージへ公式Playwright依存を追加して再ビルドする。root権限を得るためにアプリを本番環境へ公開しない。

## セキュリティ

ローカルApproverは開発用固定identityであり、本番認証ではない。`NODE_ENV=production`ではmock authを拒否する。秘密情報を`.env.local`以外へ置かず、実サービス接続や外部操作を行わない。
