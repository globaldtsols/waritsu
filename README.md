# Waritsu（和律）

[![CI](https://github.com/globaldtsols/waritsu/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/globaldtsols/waritsu/actions/workflows/ci.yml?query=branch%3Amain)
![Node.js](https://img.shields.io/badge/Node.js-24-green)
![Next.js](https://img.shields.io/badge/Next.js-16-blue)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791)

AI セッションを最大 5 つの固定枠（slot）で運用する「汎用 AI エージェントハーネス」の実装です。枠の排他割当、承認・回答のやり取り（InteractionRequest）、`Command` / `Outbox` パターンによる非同期処理、SSE による更新通知、利用量台帳と監査イベントを、PostgreSQL の制約とアプリ側トランザクションで担保します。

> [!IMPORTANT]
> 本リポジトリは**ローカル検証用のモック実装**です。実サービス API への接続、公開ネットワークへの配置、複数組織対応、本番デプロイは実施していません（未決事項 Q04）。記載している技術構成・内部 API は[基本設計書](docs/design.md)の提案仕様であり、提供元の公式仕様ではありません。

## 目次

- [このプロジェクトでできること](#このプロジェクトでできること)
- [開発の現状](#開発の現状)
- [アーキテクチャ](#アーキテクチャ)
- [前提条件](#前提条件)
- [クイックスタート](#クイックスタート)
- [構成（環境変数）](#構成環境変数)
- [認証とアクセス制御](#認証とアクセス制御)
- [ビルドとテスト](#ビルドとテスト)
- [CI による検証](#ci-による検証)
- [リポジトリの構造](#リポジトリの構造)
- [制約と既知の問題](#制約と既知の問題)
- [開発への参加](#開発への参加)
- [ドキュメント](#ドキュメント)
- [ライセンス](#ライセンス)

## このプロジェクトでできること

| 機能 | 実装箇所 | 検証 |
|---|---|---|
| 5 枠の排他割当（未解放予約は DB 制約で 1 件） | `db/schema.sql` | `npm run test:integration` |
| タスク着手 → 成果物提出 → 承認・差し戻しのワークフロー | `src/server/workflow.ts` | `npm run test:workflow` |
| 質問・判断の InteractionRequest（期限切れ・冪等性・二重回答防止） | `src/app/api/v1/interactions` | `npm run test:interaction` |
| SessionEvent の SSE 通知と再接続時の補完 | `src/app/api/v1/events` | `npm run test:events` |
| 利用量台帳・上限警告・自動進行停止 | `db/migrations/006_usage_ledger.sql` | `npm run test:usage` |
| 子エージェント検知と隔離（能力ゲート） | `db/migrations/007_child_agent_isolation.sql` | `src/contracts/agent-adapter.test.ts` |
| ワーカー強制停止の障害注入と `outcome_unknown` | `src/server/api.ts` | `npm run test:fault` |
| kill switch（ランタイム停止）とロールバック手順 | `src/server/kill-switch.ts` | `npm run test:kill` |
| モックアダプター契約と Strata（OpenAI 互換）契約プローブ | `src/contracts` | `npm run test:contract` / `test:contract:strata` |

## 開発の現状

- PH1〜PH7 完了（PH3 は仮実装扱い）。PH8・PH9 は実装・検証完了だが**完了扱い保留**（PH8＝承認値の実装 #68 は実装部反映済み・残は 2026-12-11 稼働条件実測、PH9＝選定 runtime 契約試験 #40 は 2026-12-05 にクローズ済み〔PO 決定〕で実測は PO 側で継続）。
- PH10 は**進行中**（準備作業先行：kill switch・ロールバック手順書・G3 証拠台帳はマージ済み）。実環境ゲート #40 は 2026-12-03 に PO が方針承認・同日午後に実環境実施を承認した上で、2026-12-05 に PO 決定によりクローズ済み（決定記録は Issue [#40](https://github.com/globaldtsols/waritsu/issues/40) のコメント 7433204674 に原文転記）。PO 決定内容: エンドポイント／Cloudflare Access サービス トークン設定は開発中の管理画面から設定する形（追跡は Issue [#94](https://github.com/globaldtsols/waritsu/issues/94)・2026-12-05 に PO が開発を指示済み。当面は環境変数設定）、実環境実施は PO 側が自ら担当するため人間立会いの要件は不要。g3-evidence 記録と実施後の残存リスク承認は PO 側実施として継続し、PH10 の完了扱いは記録が揃うまで保留です。
- Release Gate: **G0・G1 合格（G0 の但し書き #63 は 2026-12-03 解消）**、**G2 通過判定合格（PO 承認 2026-12-03。旧保留項 #61／#62 は解除済み。AT30〜AT32 は通過判定合格と別に継続条件として保持）**、G3 進行中、G4 未着手。ゲート状態語の正本は[フェーズ計画・ゲート管理書](docs/development-phase-gates.md)（旧開発指示書）の「フェーズ一覧」「Release Gate 対応」表で、[開発進捗書（引き継ぎ文書）](docs/development-progress.md)冒頭の現在地がそれを追随します。
- M2/M2-H のモック実装で置いた仮の判断は[基本設計書「仮実装・判断待ち（P01〜P20）」](docs/design.md)に記録し、Q02/Q04 などの人間判断を待ちます。

## アーキテクチャ

技術構成の**正本は[基本設計書](docs/design.md)**です。ここにある UML（UML 配置図）はその要約であり、設計書の改訂と同期して更新します。図のソースは PlantUML（`docs/images/*.puml`）で、Java 11 以上（例: `brew install --cask temurin`）と PlantUML を用意すれば再生成できます。リポジトリルートで `curl -LO https://github.com/plantuml/plantuml/releases/download/v1.2025.8/plantuml-1.2025.8.jar` を実行後、`java -jar plantuml-1.2025.8.jar -tpng docs/images/architecture-*.puml` とするとコミット済みの PNG が puml と同じ `docs/images/` に出力されます（コミット対象は PNG と puml のみです）。puml 冒頭でフォント（`defaultFontName`・`architecture-local.puml` は Meiryo、`architecture-production.puml` は Hiragino Sans）を指定しているため、再生成環境には解決可能な CJK フォントが必要です。フォント未解決だと日本語が豆腐（□）描画になるため、再生成マシンに実在するフォント（macOS 等では「Hiragino Sans」等）へ差し替えて再生成してください（`docs/images/architecture-local.puml` 冒頭の注記参照）。

### 現行構成（ローカル検証・モック実装）

![ローカル開発環境のアーキテクチャ](docs/images/architecture-local.png)

- Web（Next.js の UI と内部 API）とバックグラウンドワーカーは、Docker Compose 上の**コンテナ**（app / worker サービス）として同一マシン上で分離し、同一イメージ（`Dockerfile`）を共有します。
- データ・状態の永続化は Docker Compose の PostgreSQL 16.6 **コンテナ**（ボリューム）に集約し、オブジェクトストレージ・キュー・キャッシュは使いません。
- LLM は Strata（OpenAI 互換）テストエンドポイントまたはモックのみを向き、実サービス API には接続しません（未決事項 Q04）。

### 対象構成（DR-DEPLOY-01 提案・**未実装**）

![本番・ステージングのターゲットアーキテクチャ](docs/images/architecture-production.png)

- Web/API とワーカーは**コンテナ**として機能提供します（Azure Container Apps 上のコンテナイメージ）。ワーカーはサーバーレスではなく常駐コンテナです。
- 永続化 DB は **PaaS**（Azure Database for PostgreSQL Flexible Server）を想定します。オブジェクトストレージは図示対象外で、必要性・候補とも未決です。
- シークレットは Key Vault から環境変数へ注入し、DB・Key Vault とアプリケーションの疎通は VNet 内の Private Endpoint を経由します（設計 Q04）。
- この図は**参考案**です。具体的な PaaS の選択・リージョン・サイジングは未決で、実装は別途承認を要します。AWS 等価構成（Amazon ECS/Fargate + RDS for PostgreSQL + Secrets Manager）は[設計書 §5](docs/design.md) を参照してください。

## 前提条件

| 条件 | バージョン | 備考 |
|---|---|---|
| Node.js | 24 | `node -v` で確認。ネイティブ開発（`npm run dev`）と検証スクリプト実行のみ必要。コンテナ実行では不要 |
| npm | 11 | `package-lock.json` の lockfileVersion に合わせる。同上（ネイティブ開発・検証スクリプトのみ） |
| Docker Compose | v2.24 以上 | app / worker / PostgreSQL 16.6 コンテナの起動に使用（`docker-compose.yml` が env_file ロング構文を使う） |
| PostgreSQL クライアント権限 | 16 | E2E 実行時にテスト DB の作成・削除が必要 |
| Chromium / Chrome | any | E2E 実行時のみ。CI では Playwright 版 Chromium を自動インストール |

## クイックスタート

実行環境は **Docker Compose**（`docker-compose.yml`）です。app（Web/API）・worker（モックワーカー）・PostgreSQL をまとめて起動します。同じイメージ（`Dockerfile`）がクラウド展開時の実行形態でもあります（本番パイプラインは [#126](https://github.com/globaldtsols/waritsu/issues/126) で別途追跡）。

1. リポジトリをクローンし、設定ファイルを作成します。

   ```bash
   git clone https://github.com/globaldtsols/waritsu.git
   cd waritsu
   cp .env.example .env.local
   ```

2. イメージをビルドして全サービスを起動します。スキーマ（`db/schema.sql` と `db/migrations/`）は最初の DB 接続時に自動で適用されます。

   ```bash
   docker compose up -d --build
   ```

3. 管理者認証情報を設定します（production ビルドではモック認証が無視され、ログインが必須になるため）。

   ```bash
   docker compose run --rm app node --import tsx scripts/generate-admin-credentials.ts <username>
   ```

   出力される `AGENTSTACK_ADMIN_PASSWORD_HASH`・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET` を `.env.local` に設定し、`AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true` も併せて設定してから `docker compose up -d --force-recreate app worker` で作り直します。詳細は [docs/runbook-local-deploy.md](docs/runbook-local-deploy.md) を正本とします。

4. `otpauth://` URI を認証アプリ（PO 決定: Microsoft Authenticator）に登録し、<http://localhost:3000> を開いてユーザー名＋パスワード＋6 桁 TOTP コードでサインインします。

### ネイティブ開発（ホットリロード。コンテナ実行の代替）

コード変更をホットリロードで確認する場合はネイティブ構成を使います（Node.js 24 と `npm install` が必要）。

```bash
docker compose up -d postgres
npm install
npm run dev      # Web/API。ダッシュボードはモック Approver としてそのまま表示されます（NODE_ENV=development）
npm run worker   # モックワーカー（Command / Outbox 処理・セッション終了）
```

## 構成（環境変数）

設定は `.env.local` に置きます。このファイルは gitignore 済みで、リポジトリにコミットしません。

| 環境変数 | 既定値 | 説明 |
|---|---|---|
| `DATABASE_URL` | `postgresql://workstack:workstack_local_only@localhost:5432/workstack` | PostgreSQL 接続文字列（ネイティブスクリプトは localhost。app/worker コンテナは `docker-compose.yml` の `environment` で `…@postgres:5432/…` に上書き） |
| `DATABASE_URL_DDL` | なし（`DATABASE_URL` にフォールバック） | migration 専用（DDL）の接続文字列（Issue #159(c)）。本番では DDL 権限を持つ role を指定し、runtime プールは `DATABASE_URL`（DML 権限のみ）に留める。検証は `npm run test:ddl` |
| `MOCK_AUTH_ENABLED` | `true` | 開発・テスト専用のモック認証。**production では設定していても常に無視されます** |
| `AGENTSTACK_ADMIN_USERNAME` | `admin` | 緊急ログイン（break-glass）のユーザー名（1 名のみ） |
| `AGENTSTACK_ADMIN_PASSWORD_HASH` | なし | 管理者パスワードの scrypt ハッシュ。未設定時はログイン不可（503）で全 API が 401 |
| `AGENTSTACK_SESSION_SECRET` | なし | セッション Cookie 署名用シークレット（32 文字以上）。未設定時は同上 |
| `AGENTSTACK_ADMIN_TOTP_SECRET` | なし | 管理者 MFA（TOTP・RFC 6238）の base32 シークレット（#85）。未設定時は管理者ログイン不可（503・fail-closed）。`npm run auth:generate` が生成し、出力される `otpauth://` URI を認証アプリに登録する |
| `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` | なし | `true` の場合のみ緊急ログインを有効化。未設定時は管理者ログイン 503（fail-closed） |
| `AGENTSTACK_KILL_SWITCH` | なし | `1` / `true` でランタイム側の処理を停止（PH10/G3） |
| `AGENTSTACK_TRUSTED_CLIENT_IP_HEADER` | なし | 信頼できるリバースプロキシのヘッダー名（例: `X-Forwarded-For`）。設定時のみ、このヘッダーの右端値を client IP としてログイン失敗制限に使う（Issue #159(d)）。未設定時は直接接続 IP を使う |
| `WORKER_HEALTH_PORT` | `3101` | ワーカーのヘルスチェックがリッスンするポート（待ち受けアドレスは `AGENTSTACK_HEALTH_BIND_ADDRESS`・既定 127.0.0.1） |
| `STRATA_HEALTH_PORT` | `3102` | Strata driver のヘルスチェックがリッスンするポート |
| `AGENTSTACK_HEALTH_BIND_ADDRESS` | `127.0.0.1` | worker／driver の health が待ち受けするアドレス（Issue #159(f)）。Container Apps の probe は exec 非対応のため `0.0.0.0` が必要。liveness 判定は `/health/live`（停止状態の評価を伴わない・常時 200）を使い、Web 側は `/api/health` |
| `AGENTSTACK_STRATA_BASE_URL` | なし | Strata（OpenAI 互換）エンドポイント。未設定時、契約プローブは SKIPPED |
| `AGENTSTACK_STRATA_API_KEY` | なし | 同上の API キー。ログには出力しません |
| `AGENTSTACK_STRATA_MODEL` | `default` | 同上のモデル名 |
| `AGENTSTACK_STRATA_TIMEOUT_MS` | `30000` | 同上のタイムアウト |
| `AGENTSTACK_STRATA_ACCESS_CLIENT_ID` | なし | Cloudflare Access サービス トークンのクライアント ID（Azure エンドポイント経由時）。`AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET` と両方必須（片方のみは拒否） |
| `AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET` | なし | 同上のクライアント シークレット。ログには出力しません |
| `AGENTSTACK_SECRET_BACKEND` | `db` | API キーなど秘密値の保管先（Issue #94）。`db`=admin_settings 平文（ローカル開発向け）／`azure-keyvault`=秘密値は Key Vault 管理・DB にはシークレット名のみ。未知の値はワーカー起動拒否・設定操作時に fail-fast |
| `AGENTSTACK_KEY_VAULT_URL` | なし | `AGENTSTACK_SECRET_BACKEND=azure-keyvault` 時に必須の Key Vault URL（認証は DefaultAzureCredential = マネージド ID 優先） |
| `AGENTSTACK_STRATA_API_KEY_SECRET_REF` | なし | API キーの Key Vault シークレット名（`azure-keyvault` モードでは管理画面の `strata.api_key_secret_ref` または本 env が必須） |

> [!WARNING]
> パスワードの平文・API キー・セッションシークレットをリポジトリ、Issue、コメント、ログに置かないでください。本番相当の運用では Azure Key Vault / AWS Secrets Manager などから環境変数へ注入します。

## 認証とアクセス制御

IdP が使用できない状況での単独ログインを想定した**緊急ログイン（break-glass・Issue #106）**です。`AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true` を明示設定した場合のみ有効で、平常時は未設定（fail-closed・ログイン 503）にします。手順の正本は [docs/runbook-idp-setup.md](docs/runbook-idp-setup.md) §3 です。

ネイティブ構成の場合:

```bash
npm run auth:generate -- <username>
```

コンテナ構成の場合（ローカルに Node.js 不要）:

```bash
docker compose run --rm app node --import tsx scripts/generate-admin-credentials.ts <username>
```

出力される `AGENTSTACK_ADMIN_PASSWORD_HASH`・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET` を `.env.local` に設定し、`AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true` を併せて設定すると、<http://localhost:3000> のログインフォームからサインインできます。管理者ログインには 6 桁の TOTP コードが必須です。`otpauth://` URI を認証アプリ（PO 決定: Microsoft Authenticator）に登録してから使用します。

- パスワードは scrypt（N=16384、r=8、p=1）ハッシュのみを保存し、平文はどこにも残しません。
- TOTP は 30 秒ステップ・6 桁・許容窓 ±1 ステップ（RFC 6238 標準動作・#85）。失効済み・未登録セッションは [Next 16 Proxy](src/proxy.ts) が中央で拒否し、ダッシュボードの「管理」タブ（approver ロール）のセッション一覧（SessionsPanel）から個別に即時失効できます。
- セッションは HMAC-SHA256 署名付きの opaque token を HttpOnly / SameSite=Lax Cookie に格納します（既定 12 時間）。改変された Cookie は復号前に拒否します。
- 同じ IP・ユーザー名で 15 分以内に 5 回失敗すると、15 分間ログインできません（429）。
- ログインの成否は `audit_events` に `auth.login` / `auth.login_failed`（`emergency: true` 付き）として記録されます。
- 認証系の設定が不十分な場合は Fail Closed です（ログイン 503、全 API 401）。

> [!NOTE]
> 通常経路は Entra ID OIDC ログイン（Issue #48・実装済み）です。この緊急ログインは平常時無効で、IdP 障害時などの緊急時にのみ有効化します（作業後は無効化）。発行済みセッションの個別即時失効は #85 で実装済みです（ダッシュボードの SessionsPanel）。全失効が必要なら `AGENTSTACK_SESSION_SECRET` のローテーション＋再起動を行います。

週末デプロイ（ローカル Docker Compose・認証有効構成）の手順は [docs/runbook-local-deploy.md](docs/runbook-local-deploy.md) を正本とします。

## ビルドとテスト

| コマンド | 内容 |
|---|---|
| `npm run typecheck` | TypeScript の型チェック（`tsc --noEmit`） |
| `npm test` | Vitest 単体テスト（ドメイン条件・認証・契約） |
| `npm run test:integration` | PostgreSQL の制約・スキーマ検証 |
| `npm run test:workflow` | ワークフロー条件（タスク／成果物／承認） |
| `npm run test:acceptance` | AT29 正式受け入れ（Standard UI 非依存・API 直呼びの負例込み） |
| `npm run test:interaction` | InteractionRequest 条件（期限・冪等性） |
| `npm run test:events` | SSE と再取得の補完条件 |
| `npm run test:usage` | 利用量台帳・上限警告・AT33 条件 |
| `npm run test:contract` | モックアダプターの契約確認 |
| `npm run test:contract:strata` | Strata 契約プローブ（未設定時は SKIPPED） |
| `npm run test:fault` | 障害注入（ワーカー強制停止）確認 |
| `npm run test:kill` | kill switch 確認 |
| `npm run test:ddl` | DDL／runtime 接続の分離確認（Issue #159(c)。DB role に CREATEDB+CREATEROLE 権限が必要） |
| `npm run test:lease` | 実行 lease／fencing 確認（Tier0・フォールト注入） |
| `npm run test:e2e` | Playwright E2E（専用 DB を作成・削除します） |
| `npm run test:skills` | `.github/skills` の frontmatter・必須セクション・共通契約参照・リンク・UI metadata の構造検査 |
| `npm run build` | 本番ビルド |
| `npm audit` | 依存関係の脆弱性確認 |

E2E は PostgreSQL でテスト専用 DB を作成・削除できる権限と、Chromium の OS ライブラリが必要です。Chromium をダウンロードできない環境では `E2E_BROWSER_CHANNEL=chrome`（ローカル Chrome）で実行できます。実行時に使う DB は `workstack_e2e_<pid>` で、テスト後に削除されます。開発用 DB を自動削除することはありません。

## CI による検証

main 向けのすべての PR において、[GitHub Actions の CI](https://github.com/globaldtsols/waritsu/actions/workflows/ci.yml) がまず `gate` ジョブで実行要否を判定し、その後 `verify` ジョブが typecheck → unit → integration → workflow → skills → IaC static check → AT29 acceptance → interaction → events → fault → Strata runtime drill → usage → contract → Strata probe → kill switch → lease fencing → DDL separation → Playwright E2E（Chromium）を順に実行します。IaC static check（`npm run test:iac`）は `infra/` 配下の Bicep を静的検証します（Azure への接続は行いません。What-If・staging／production 適用などの実行手順は [docs/runbook-iac-execution.md](docs/runbook-iac-execution.md) を正本とします）。DDL separation（`npm run test:ddl`）は CI の PostgreSQL サービスの superuser（`POSTGRES_USER=workstack`）で使い捨ての role／データベースを作成して権限分離を検証します。E2E の失敗時は Playwright のトレースを artifact で確認できます。あわせて `image-build` ジョブがローカル実行環境のイメージ（`Dockerfile`・`docker-compose.yml`）のビルドを検証します（GHA レイヤーキャッシュ利用）。

run の結論が success でも検証が走ったとは限りません。GitHub Actions は skipped のジョブを required status check として通過させ得るため、docs のみ変更の PR では `verify` / `image-build` がスキップされたまま run が success になります。これを塞ぐため `run-audit` ジョブ（`CI run audit (skip inspection)`・`scripts/ci-run-audit.ts`・単体テストあり）が常に実行され、対象 run の必須ジョブ（`typecheck / unit / integration / build / e2e (Chromium)`・`Docker image build (Dockerfile)`）の各結論を照合し、skipped／cancelled／未実行／失敗を検出したら失敗します。意図的にスキップする場合のみ、`workflow_dispatch` の `allow_skipped=true`（`allow_skip_reason` で理由）により合格へ倒し、許容した旨をログとジョブサマリーへ残します（`cancelled`・未実行・失敗は許容しません）。この監査ジョブは必須ステータスチェックに設定済み（#170・#154 Q1=A）のため、失敗するとマージが機械的に阻塞されます。なお `workflow_dispatch` で生成したチェックは branch protection の評価対象にならないため（PR にひも付いたチェックのみが有効）、この opt-in は docs-only PR の阻塞を解除しません（2026-12-19 実測・#170）。docs-only PR の阻塞は `push` トリガー（main 反映後の PR 系チェック生成）で恒久対策済みです。判定はワークフロー定義を含まない API 照合のみで完結し、未信頼の PR にも機密や Azure 資格情報を渡しません。AI レビュワー指名によりゲートが CI を延期したランでも必須ジョブはスキップされるため、この監査は不合格になります（レビュー解決後に dispatch されたランで合格します）。

イメージリリースとデプロイのワークフロー（#163）は CI とは別に配置しています。`image-release.yml`（`workflow_dispatch` 専用・main のみ）が main HEAD のフル CI が actually green であることを `scripts/cd-preflight.ts` で照合してからイメージを GHCR へ build & push し、digest を記録します。`deploy.yml` はその digest を Azure へ適用します（tag 指定は不可。staging への自動適用はリポジトリ変数 `STAGING_AUTO_DEPLOY=true` がいるまで発火せず、production は GitHub Environment の required reviewers による人間承認が必須）。未信頼 PR からこれらのワークフローへ経路を作らないため `pull_request` トリガーは意図的に置いていません。設計・未設定項目（Azure OIDC・Environment・有効化変数）は [docs/design-cd-pipeline.md](docs/design-cd-pipeline.md) を参照。実環境未設定のうちは Azure 接続段階で明示的に停止します（fail-closed）。

### AI レビュワーゲート

AI レビュワー（GitHub Copilot、Devin など）が指名された PR は、全レビュースレッドが resolved かつ未処理の `CHANGES_REQUESTED` が無いようになるまで CI を実行しません。GitHub に「レビュースレッド解決」イベントが無いため、`ci-review-poll.yml` が 30 分ごとにポーリングして解決を検知し CI を実行します。AI 指名から長時間レビューが来ない場合（既定 24h・`CI_GATE_STALL_HOURS` で変更）はフォールバックとして一度 CI を実行します（ただし未解決のレビュースレッドまたは未処理の `CHANGES_REQUESTED` がある場合は延期します）。AI レビュワー未指名の PR は従来どおり即時実行、docs のみ変更の PR はスキップされます。判定ロジックは `scripts/ci-gate.ts`（単体テストあり）にあり、リポジトリ変数 `AI_REVIEWER_LOGINS` で対象 AI レビュワーの login を上書きできます（既定: `copilot-pull-request-reviewer[bot]`、`devin-ai-integration[bot]`。区切り文字のみなど空になる設定はエラー終了します）。両変数（`AI_REVIEWER_LOGINS` の既定値は上記 2 login、`CI_GATE_STALL_HOURS` の既定値は 24）の実効値と出所（`environment`／`command-line`／`default`）は `check`・`poll` 両モードのログとジョブサマリーに出力されます。AI レビュワーが `CHANGES_REQUESTED` を出した後、作者が push してもこの判断は自動では解除されないため、再レビューの依頼・レビューの dismiss・`force=true` による強制実行のいずれかで解除するまで CI は延期され続けます（この場合は停滞フォールバックも適用されません）。

`gate` ジョブの判定スクリプトはデフォルトブランチ側から実行されます。初回導入期のようにデフォルトブランチに判定スクリプトが存在しない期間は、ゲートは評価せずフル CI 実行にフォールバックします（PR head のコードは実行しません）。ポーリングの dispatch も PR head のワークフロー定義で実行されるため、このゲートは**延期の仕組み**であり改ざん耐性のある強制ではありません。マージ側の機械的な強制は必須ステータスチェック（`required_status_checks`）で実施済み（`CI gate (AI review gate)` を含む 4 context を必須化済み）。ゲートを実質無効化するには `AI_REVIEWER_LOGINS` に存在しない login を設定します（どの PR も AI 未指名扱いで即時実行になります）。

main への push トリガー（`push: branches: [main]`）は docs-only PR の阻塞恒久対策として 2026-12-20 に追加しています（#170。fast-forward マージ後に PR head SHA 系チェックを生成し、required checks を充足させます。squash マージでは head SHA が残らないため通常 CI は pull_request トリガーが正本です）。本 README 冒頭のバッジは main の毎夜スケジュール実行（18:30 UTC）を反映します。強制実行は Actions タブの `workflow_dispatch`（`pr_number` で PR 再判定、`force=true` でゲート無視）を使います。CLI（`gh workflow run`）で実行する場合、指定しない場合はリポジトリのデフォルトブランチ（main）に対して実行されるため、main 以外のブランチのワークフロー定義・コードで実行するには `--ref <branch>` の指定が必須です。

> [!TIP]
> Strata 契約プローブは開発マシンで実行する場合と同じ環境変数を CI のシークレットとして与えると実行され、未設定の場合は SKIPPED になります。

## リポジトリの構造

| パス | 内容 |
|---|---|
| `src/app` | Next.js App Router。画面と `/api/v1/*` の Route Handler |
| `src/components` | ダッシュボード、ログインフォーム、AuthGate |
| `src/server` | 認証、DB アクセス、ワークフロー、監査、kill switch |
| `src/domain` | ドメイン条件・状態遷移 |
| `src/contracts` | アダプター契約（モック／Strata） |
| `worker` | Outbox 命令を処理するモックワーカー |
| `db` | `schema.sql` と追加マイグレーション（002〜008） |
| `scripts` | 統合チェック、契約プローブ、E2E 起動、認証情報生成 |
| `tests/e2e` | Playwright E2E 仕様 |
| `docs` | 要件定義書・基本設計書・フェーズ計画・ゲート管理書・開発ガイドライン・開発進捗書ほか |
| `infra` | IaC 基盤（Azure＋Bicep）。配置と不変条件は [infra/README.md](infra/README.md)、実行手順（What-If・staging／production 適用・実環境検証）は [docs/runbook-iac-execution.md](docs/runbook-iac-execution.md) が正本 |
| `.github` | CI ワークフロー（`workflows`）、Copilot スキル（`skills`）、Issue テンプレート（`ISSUE_TEMPLATE`） |

## 制約と既知の問題

- 認証は IdP 連携前のもの中心です。セッションの個別即時失効・有効期限切れ自動ログアウト・TOTP MFA は #85 で実装済み（PR #125 マージ）で、ダッシュボードの SessionsPanel から運用します。パスワードローテーションは PO 決定で不採用（#85）。残る運用確認項目は Issue #85 でトラッキング（IdP グループ→ロール→LLM 利用許可マッピング（#48）は PR #105 で実装済み・クローズ済み）。
- 利用量の token・費用は未取得の場合 `null` のまま表示します。
- ワーカーはネイティブ構成（`npm run worker`）ではクラッシュ時の自動再起動がありません。コンテナ構成（本書クイックスタート）では `restart: unless-stopped` によりプロセス終了時に自動再起動しますが、素の Docker Compose は unhealthy 検知時も再起動しないため、health の悪化と再起動ループはログ・`docker compose ps` で人が確認します（Podman＋外部 compose プロバイダ経路では STATUS 列に health が出ないため、[docs/runbook-rollback.md](docs/runbook-rollback.md) §1 の `podman inspect` 手法を使う。監視運用は同 runbook §6「driver / ワーカーの停止と監視」参照）。
- 5 枠以外の同時実行制御、マルチテナント分離、暗文保存、バックアップ手順は未実装です。

未決事項・残課題は GitHub Issue が正本です。タスク・進捗管理は 2026-12-06 より GitHub Issues 正本（PO 指示）で、リリース工程（G3 → G4 → 本番リリース）は [#119](https://github.com/globaldtsols/waritsu/issues/119) でトラッキングします。

| Issue | 内容 |
|---|---|
| [#40](https://github.com/globaldtsols/waritsu/issues/40) | ~~PH10/M3 実ランタイムゲート（G3 出口項目の実環境実施）~~ 2026-12-05T06:14:25Z に PO 決定でクローズ済み（エンドポイント設定は管理画面方式＝#94・実環境実施は PO 側担当・立会い不要。g3-evidence 記録は PO 側実施後に補記） |
| [#48](https://github.com/globaldtsols/waritsu/issues/48) | ~~IdP グループ → ロール → LLM（provider）利用許可マッピングの設計~~ 2026-12-06 クローズ済み（v0 PO 承認・Phase 1 実装マージ PR #105・ロール×provider 許可マトリクス PO 承認済み。設定手順は [docs/runbook-idp-setup.md](docs/runbook-idp-setup.md)） |
| [#54](https://github.com/globaldtsols/waritsu/issues/54) | E2E flake: resilience.spec.ts の決策ダイアログ試験が CI で不定期に失敗（タイムアウト緩和済み・未完全解消） |
| [#68](https://github.com/globaldtsols/waritsu/issues/68) | P13 承認値の実装（稼働上限の環境×作業種別条件化・Tool 呼出し 5 は 2026-11-30 実装部反映済み。残は 2026-12-11 稼働条件実測） |
| [#69](https://github.com/globaldtsols/waritsu/issues/69) | ~~クラウド LLM 月次予算（既定 10 万円/ワークスペース・集計窓 UTC 暦月・管理者設定画面）~~ クローズ済み（PR #101 で実装マージ） |
| [#81](https://github.com/globaldtsols/waritsu/issues/81) | ~~P12 承認期限の実装（approval_ttl_minutes 既定 240・DB 時計判定・FI-L09d。#36 設計書 B6 に基づく）~~ クローズ済み（PR #100 で実装マージ）。管理画面の TTL 設定 UI は [#116](https://github.com/globaldtsols/waritsu/issues/116) で別追跡 |
| [#85](https://github.com/globaldtsols/waritsu/issues/85) | 認証ハードニング（セッション即時失効・自動ログアウト・TOTP MFA は PR #125 で実装マージ済み。OPEN 維持＝運用確認項目とデプロイ準備の記録。実環境デプロイパイプラインは [#126](https://github.com/globaldtsols/waritsu/issues/126) に分離。記録は Issue の決定コメント） |
| [#94](https://github.com/globaldtsols/waritsu/issues/94) | ~~管理画面からの Strata エンドポイント・Cloudflare Access サービス トークン設定~~ 2026-12-18 クローズ済み（#40 クローズ決定の PO 方針に基づく 2026-12-05 起票。実装は PR #97・秘密値の Azure Key Vault 対応は PR #109 でマージ済み・実環境検証完了。実運用設定は #113・依頼人 TODO で追跡） |
| [#111](https://github.com/globaldtsols/waritsu/issues/111) | M2-H ゲート充足確認（R0 承認状況の最終確認・PH10 入口条件） |
| [#112](https://github.com/globaldtsols/waritsu/issues/112) | Limited preview の範囲・対象ユーザー定義と公開計画の策定（G3 実施の前提） |
| [#113](https://github.com/globaldtsols/waritsu/issues/113) | G3 出口項目の実環境実施と g3-evidence 記録補記（PO 作業） |
| [#114](https://github.com/globaldtsols/waritsu/issues/114) | G3 残存リスク承認と G3 完了判定（PH10 完了扱い） |
| [#115](https://github.com/globaldtsols/waritsu/issues/115) | P16/P19 判断提案の承認待ち（判断欄記入）と承認後反映 |
| [#116](https://github.com/globaldtsols/waritsu/issues/116) | 承認 TTL（approval_ttl_minutes）の管理画面設定 UI（実装済み・PR #124 マージ済み: 管理画面上のワークスペース単位オーバーライド `admin_settings['approval.ttl_minutes']`・行なし時のみピン中定義版 TTL にフォールバック・破損行 fail-fast・既定 240 分は変更なし。PO 決定は Issue #116 の決定コメントに記録済み。OPEN 維持＝クローズ判断は PO） |
| [#117](https://github.com/globaldtsols/waritsu/issues/117) | G4（M4 運用採用）準備：先行フェーズ追加の CTO 承認と運用採用判断 |
| [#118](https://github.com/globaldtsols/waritsu/issues/118) | レビューゲート繰り越し minor 事項的一括対応（rc-checklist-g4 §3） |
| [#119](https://github.com/globaldtsols/waritsu/issues/119) | リリース工程トラッキング（G3 → G4 → 本番リリース） |

## 開発への参加

1. `main` からトピックブランチを切り、機能ごとに PR を作成します。
2. CI の全チェックが green になることを確認します（E2E を除外してマージしません）。
3. レビュー承認後に squash merge します。
4. 文書は[書き分けルール](#ドキュメント)に従い、該当する正本だけへ反映します。
5. Issue の起票時は [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE) のテンプレート（バグ報告・機能依頼・ドキュメント・判断依頼・タスク・質問）を使用します。

```bash
git switch -c <topic> origin/main
# 実装
npm run typecheck && npm test && npm run test:e2e
git push -u origin <topic>
```

## ドキュメント

| 文書 | 役割 |
|---|---|
| [要件定義書](docs/requirements.md) | 要件・受入条件・受入テスト（AT）・未決事項 Q01〜Q07 の**唯一の正本** |
| [基本設計書](docs/design.md) | 現行構成（ローカル環境・Azure展開のアーキテクチャ図を含む）・内部 API 案・ローカル運用・Provider Readiness・技術判断記録・仮実装/判断待ち（P01〜P20） |
| [フェーズ計画・ゲート管理書](docs/development-phase-gates.md) | CTO 承認済み PH1〜PH10 のフェーズ計画・入口/出口ゲート・Release Gate（G0〜G4）対応・フェーズ／ゲート状態の正本（旧称「開発指示書（フェーズごと）」） |
| [開発ガイドライン](docs/development-guidelines.md) | 恒常ガイダンス：作業ルール（不変条件 MUST を含む）・継続用プロンプト・完了報告の書式・開発中に整備するファイル（2026-12-07 旧開発指示書から切り出し） |
| [開発指示書アーカイブ（凍結）](docs/development-instructions-history.md) | 旧開発指示書から移設した日付付き改版履歴・承認／実施記録の詳細・PH5〜PH9 フェーズ詳細・旧§13仕様チェックリストの逐語保存 |
| [開発進捗書（引き継ぎ文書）](docs/development-progress.md) | 依頼人の TODO・現在地・次セッション引き継ぎ（フェーズ・Gate 状態、残課題の Issue 対応表、主要決定指針） |
| [開発進捗記録アーカイブ（凍結）](docs/development-progress-history.md) | 旧進捗書の追記専用記録（第1〜29弾とフェーズ別アーカイブ）の逐語保存 |
| [AIエージェント共通スキル仕様書](docs/common-skill-specification.md) | 10専門スキル共通の起動契約・入力規則・標準ワークフロー・品質基準・禁止事項・引継ぎの正本 |
| [10専門スキル役割分担表](docs/role-responsibility-matrix.md) | 専門スキル間の主責任・レビュー・協議関係と略称の対応 |
| [責任重複・矛盾レビュー](docs/overlap-and-conflict-review.md) | 近接ロール間の境界判断と衝突解決ルール |
| [専門スキル共通成果物テンプレート](docs/skill-output-template-common.md) | 各専門スキル成果物へ共通挿入する最小メタデータ・根拠ラベル・引継ぎブロック |

**書き分けルール**: 要件・受入条件の変更は要件定義書のみ／技術構成・公式技術判断は基本設計書／ゲート条件の変更はフェーズ計画・ゲート管理書（CTO 承認なしに不可）・恒常作業ルールと不変条件（MUST）の変更は開発ガイドライン（CTO・PO 承認なしに不可）／日付入りの作業・検証明細は PR 本文と Issue コメントへ記録し、過去分は development-progress-history.md に凍結（過去条目は改変しない）、旧開発指示書の履歴記録（改版履歴・承認／実施記録の詳細・旧§13チェックリスト）は development-instructions-history.md に凍結／残課題・バグは GitHub Issue のみ（二重管理しない）。詳細は[開発進捗書](docs/development-progress.md)の「文書体系と記録の書き分けルール」節が正本です。

## ライセンス

社内検証用の非公開プロトタイプとして開発しており、公開ライセンスは設定していません。第三者への再配布・商用利用は前提としていません。
