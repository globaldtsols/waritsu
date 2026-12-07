# Runbook: ローカル Docker Compose デプロイ（認証有効構成）

対象: ローカル Docker Compose 環境に管理者認証（break-glass＋TOTP MFA）を有効化した構成でアプリを反映する運用手順。2026-12-07 の PO 決定（週末デプロイ対象環境＝ローカル Docker Compose・#85 決定コメント 7468952055）に基づき、本 runbook を正本とする。

スコープ外: ステージング／本番など実環境へのデプロイ。デプロイパイプライン（Dockerfile・IaC・Key Vault 注入）は [#126](https://github.com/globaldtsols/agentstack/issues/126) で別追跡。ローカル構成では Azure Key Vault は使用しない（`AGENTSTACK_SECRET_BACKEND` は既定 `db` のまま）。

## 前提

- Docker（`docker compose` v2 が使えること）。PostgreSQL のローカルインストールは不要（compose コンテナを正本とする）
- Node.js（README クイックスタート同様）
- 認証アプリ: Microsoft Authenticator（PO 決定）
- 秘密の取扱: 生成される平文パスワード・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET`・`otpauth://` URI を、リポジトリ・Issue・コメント・チャット・ログに残さない

## 手順

1. **最新 main を取得して起動する**（初回のみ `cp .env.example .env.local` と `npm install`）

   ```bash
   git checkout main && git pull
   cp .env.example .env.local   # 初回のみ
   npm install
   ```

2. **PostgreSQL を起動する**

   ```bash
   docker compose up -d postgres
   ```

3. **管理者認証情報と TOTP シークレットを生成する**（1 回限り。出力を安全な場所に保管）

   ```bash
   npm run auth:generate -- <username>
   ```

   出力: `AGENTSTACK_ADMIN_USERNAME`・`AGENTSTACK_ADMIN_PASSWORD_HASH`・一時平文パスワード（この画面で一度だけ表示）・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET`・認証アプリ登録用 `otpauth://` URI。

4. **`.env.local`（gitignore 済み）に設定する**

   ```
   AGENTSTACK_ADMIN_USERNAME=<生成値>
   AGENTSTACK_ADMIN_PASSWORD_HASH=<生成値>
   AGENTSTACK_SESSION_SECRET=<生成値>
   AGENTSTACK_ADMIN_TOTP_SECRET=<生成値>
   AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true
   ```

   `AGENTSTACK_ADMIN_TOTP_SECRET` 未設定だと管理者ログインは 503（fail-closed）。`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` 未設定でも同様。

5. **アプリを本番モードで起動する**（認証有効構成の検証では production ビルドを使う）

   ```bash
   npm run build
   npm start        # ダッシュボード/API（:3000）
   npm run worker   # 別のターミナルで起動
   ```

   `npm run dev`（開発モード）では `MOCK_AUTH_ENABLED=true` 既定のためモック Approver としてダッシュボードが表示され、認証フローを検証できない。production ビルドではモック認証は無視され、ログインが必須になる。スキーマと migration（`auth_sessions` を含む 001〜017）は最初の DB 接続時に自動適用される。

6. **認証アプリに登録する**: `otpauth://` URI を QR 変換してスキャン、または手入力で base32 シークレットを入力（Microsoft Authenticator）

7. **検証項目**（結果は #85 に記録。秘密を含めない）

   - <http://localhost:3000> でユーザー名＋パスワード＋6 桁 TOTP コードでログインできる（TOTP は 30 秒ステップ・許容窓 ±1 ステップ）
   - `auth_sessions` テーブルに登録行が作られる
   - ダッシュボードの「管理」タブ（approver ロール）にセッション一覧（SessionsPanel）が表示される
   - SessionsPanel から失効 → 当該セッションの API が 401 になる（中央失効）
   - セッション期限切れ後、60 秒ポーリングで自動ログアウトする
   - `audit_events` に `auth.login` / `auth.login_failed` が記録される
   - 認証系チェックスクリプト: `npm run test:sessions`（セッション失効チェック）

8. **作業後の後始末**: 緊急ログインは不要になったら `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` を外す。DB を消去して環境を破棄する場合は `docker compose down -v`（明示的にデモデータを破棄すると決めた場合のみ）

## 関連

- 認証の概要・環境変数: README「認証とアクセス制御」「構成（環境変数）」
- IdP 設定・break-glass 手順の正本: [runbook-idp-setup.md](runbook-idp-setup.md) §3・§4（TOTP シークレット喪失時の復旧は §4 運用 notes）
- ロールバック／kill switch: [runbook-rollback.md](runbook-rollback.md)（`docker-compose.yml` は postgres のみで、app/worker の再起動は担当しない点に留意）
- デプロイ準備の判断記録: [#85](https://github.com/globaldtsols/agentstack/issues/85) の決定コメント
