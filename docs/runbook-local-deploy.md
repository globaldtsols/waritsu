# Runbook: ローカル Docker Compose デプロイ（認証有効構成）

対象: ローカル Docker Compose 環境に管理者認証（break-glass＋TOTP MFA）を有効化した構成でアプリを反映する運用手順。2026-12-07 の PO 決定（週末デプロイ対象環境＝ローカル Docker Compose・#85 決定コメント 7468952055）に基づき、本 runbook を正本とする。

スコープ外: ステージング／本番など実環境へのデプロイ。デプロイパイプライン（Dockerfile・IaC・Key Vault 注入）は [#126](https://github.com/globaldtsols/waritsu/issues/126) で別追跡。ローカル構成では Azure Key Vault は使用しない（`AGENTSTACK_SECRET_BACKEND` は既定 `db` のまま）。

## 前提

- Docker（`docker compose` v2.24 以上が使えること。Podman＋compose プロバイダも可。`docker-compose.yml` が env_file ロング構文を使う）。PostgreSQL のローカルインストールは不要（compose コンテナを正本とする）
- Node.js 24 / npm: 手順 7 の検証スクリプト（`npm run test:sessions`）実行のみが必要。app/worker の実行自体は不要
- 認証アプリ: Microsoft Authenticator（PO 決定）
- 秘密の取扱: 生成される平文パスワード・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET`・`otpauth://` URI を、リポジトリ・Issue・コメント・チャット・ログに残さない

## 手順

1. **最新 main を取得する**（初回のみ `cp .env.example .env.local`）

   ```bash
   git checkout main && git pull
   cp .env.example .env.local   # 初回のみ
   ```

   `npm install` は手順 7 の検証スクリプト（`npm run test:sessions`）をネイティブで実行する場合のみ必要。

2. **PostgreSQL を起動する**

   ```bash
   docker compose up -d postgres
   ```

3. **イメージをビルドし、管理者認証情報と TOTP シークレットを生成する**（認証情報の生成は 1 回限り。出力を安全な場所に保管。`worker` は同じイメージを使う）

   ```bash
   docker compose build app
   docker compose run --rm app node --import tsx scripts/generate-admin-credentials.ts <username>
   ```

   出力: `AGENTSTACK_ADMIN_USERNAME`・`AGENTSTACK_ADMIN_PASSWORD_HASH`・一時平文パスワード（この画面で一度だけ表示）・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET`・認証アプリ登録用 `otpauth://` URI（issuer ラベルは「Waritsu」。旧 issuer「AgentStack」で登録済みの既存エントリは引き続き有効。再登録の扱いは [runbook-idp-setup.md](runbook-idp-setup.md) §4 手順1・#137 参照）。

4. **`.env.local`（gitignore 済み）に設定する**

   ```
   AGENTSTACK_ADMIN_USERNAME=<生成値>
   AGENTSTACK_ADMIN_PASSWORD_HASH=<生成値>
   AGENTSTACK_SESSION_SECRET=<生成値>
   AGENTSTACK_ADMIN_TOTP_SECRET=<生成値>
   AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true
   ```

   `AGENTSTACK_ADMIN_TOTP_SECRET` 未設定だと管理者ログインは 503（fail-closed）。`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` 未設定でも同様。

   `.env.local` の `DATABASE_URL` は `localhost` 値のままにする（ネイティブの検証スクリプトがこう接続する）。app/worker コンテナは `docker-compose.yml` の `environment` で compose 内ホスト名（`@postgres:5432`）に上書きされる。

5. **アプリを本番モードで起動する**（認証有効構成の検証では production ビルドを使う）

   ```bash
   docker compose up -d --build   # app（:3000）＋ worker。postgres は手順 2 で起動済みで healthy を待つ
   ```

   ネイティブの `npm run dev`（開発モード）では `MOCK_AUTH_ENABLED=true` 既定のためモック Approver としてダッシュボードが表示され、認証フローを検証できない。コンテナ実行（production ビルド）ではモック認証は無視され、ログインが必須になる。スキーマと migration（`auth_sessions` を含む 001〜017）は最初の DB 接続時に自動適用される。

   `.env.local` を変更した後は `docker compose up -d --force-recreate app worker` で作り直す（env_file はコンテナ作成時に読み込まれる）。

6. **認証アプリに登録する**: `otpauth://` URI を QR 変換してスキャン、または手入力で base32 シークレットを入力（Microsoft Authenticator）

7. **検証項目**（結果は #85 に記録。秘密を含めない）

   - <http://localhost:3000> でユーザー名＋パスワード＋6 桁 TOTP コードでログインできる（TOTP は 30 秒ステップ・許容窓 ±1 ステップ）
   - `auth_sessions` テーブルに登録行が作られる
   - ダッシュボードの「管理」タブ（approver ロール）にセッション一覧（SessionsPanel）が表示される
   - SessionsPanel から失効 → 当該セッションの API が 401 になる（中央失効）
   - セッション期限切れ後、60 秒ポーリングで自動ログアウトする
   - `audit_events` に `auth.login` / `auth.login_failed` が記録される
   - 認証系チェックスクリプト: `npm run test:sessions`（セッション失効チェック。Node.js＋`npm install` が必要。compose が公開する localhost:5432 へ接続する）

8. **作業後の後始末**: 緊急ログインは不要になったら `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` を外す。DB を消去して環境を破棄する場合は `docker compose down -v`（明示的にデモデータを破棄すると決めた場合のみ）

## 関連

- 認証の概要・環境変数: README「認証とアクセス制御」「構成（環境変数）」
- IdP 設定・break-glass 手順の正本: [runbook-idp-setup.md](runbook-idp-setup.md) §3・§4（TOTP シークレット喪失時の復旧は §4 運用 notes）
- ロールバック／kill switch: [runbook-rollback.md](runbook-rollback.md)（`docker-compose.yml` の app/worker は `restart: unless-stopped`・healthcheck 済み）
- デプロイ準備の判断記録: [#85](https://github.com/globaldtsols/waritsu/issues/85) の決定コメント
