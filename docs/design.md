# Waritsu（和律）汎用AIエージェントハーネス 基本設計書

- 更新日：2026-12-20（IaC 基盤の実装反映（PR #176・Issue #157）と、依頼者による本项の一時凍結解除（IaC 関連内容のみ・2026-12-20・#154/#170）への追随: §5「IaC による環境構築」に「実装状況の追随」段落を追加——`infra/`（contracts／layers／environments）・`npm run test:iac`・CI 静的検証は main 反映済み、Azure 実環境での What-If・staging 適用・DR-IAC-08 の段階導入は未実施。§5 の入口構成の人間判断は Q3=C で解消済み（DR-IAC-03 参照）ことを注記。§7 の DR-IAC-04〜08 の Status 列を実装状況へ追随（判断内容列は変更しない）。**要件・ゲート条件・ゲート状態は変更していない。DR-IAC-01〜08 の判断内容も変更していない**。前改版 2026-12-18（§5「デプロイ方針」の未決定事項から IaC を除外し「要件化済み・実装方式は CTO 承認待ち」へ更新（DR-IAC-01 の配置は 2026-12-18 に依頼者承認済み・#154 承認記録コメント 7831966788。ただし v1.4 全体の承認は未受領）。§5 に「IaC による環境構築（提案・未承認）」を新設——`infra/` 配置案・環境分離・シークレット注入・イメージ digest 昇格・検証ゲート、入口構成の Azure Front Door 案と Q04「公開配置不可」の不整合と安全側代替案（#156・人間判断）、本番前アプリ改修 (a)〜(f) を IaC 導入の前提として列挙。Azure 展開構成図の Front Door ノードに不整合の注記を追加。§7 に 2026-12-18 の技術選定提案項（DR-IAC-01〜08・集約 Issue #154）を追加。要件定義書 v1.4 の IaC 要件（NFRxx-IaC-*・AT35〜AT38）への追随。**技術選定・クラウド採用・実環境構築・入口構成の決定は含まない（いずれも別途人間の承認必須）**。追跡は集約 Issue #154・マイルストーン「2. G4 前提: 本番環境構築（IaC）」）。同日：マイルストーン整理（2026-12-18・依頼者承認済み・案A）への追随。milestone を統合せず、タイトルと description を改訂してゲート語彙を G3／G4 の 2 系統に整理した（G3 出口のみ旧 entity を削除し所属 Issue を新規 entity へ移行・空 milestone は 0 件確認のうえ削除）。§7 の DR-IAC-06 判断内容列は承認記録のため当時の名前の逐語のまま残し、Status 列に改名を注記した。milestone の記述規約は `.github/skills/pr-workflow/SKILL.md` の「注意点」に追加。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。同日その後ろ: §5 の本番前アプリ改修 (a)〜(f) の実装状況を「main 反映済み」へ追随（Issue #159・PR #165。旧記述は PR #165 が draft 段階で書いた「未マージ」のまま残っていた事実追随）。**実環境での検証と DR-IAC-08 の段階導入はいずれも未実施のため本番前ゲートの再評価は成立していない旨を明記し、`npm run test:ddl` が CI に組み込まれていない事実も併記。要件・ゲート条件・ゲート状態・承認状態は変更していない**。前改版 2026-12-08（§1 のローカル開発環境アーキテクチャ図・§2 技術構成表の実行環境行・§5「起動」を Docker Compose 実態〔app／worker／postgres・同一コンテナイメージ・ループバック限定公開〕へ追随。architecture-local の puml／PNG を再生成——puml の defaultFontName を再生成環境で解決可能な Meiryo へ変更。デプロイ方針の判断（DR-DEPLOY-01）・要件・判断記録の内容は変更しない。追跡は Issue #141）。前改版 2026-12-07（名称改称：システム名称「AgentStack」→「Waritsu（和律）」（PO 指示）。タイトルと本文の名称表示を更新。技術構成・要件・判断記録の**内容は変更しない**。識別子（リポジトリ名・環境変数・コンテナ名）は旧名を維持）。前改版 2026-12-07（§7 の 2026-12-06 認証ハードニング項で #85 を実装反映へ追随——サーバー側セッションレジストリ（`auth_sessions`・migration 017）＋ `src/proxy.ts` による失効の集中検証（DB 障害時 fail-closed）、ログインは sid 付きトークン発行＋レジストリ登録（失敗時 503）、カスタム認証の TOTP MFA 必須化（`AGENTSTACK_ADMIN_TOTP_SECRET`）、セッション失効 UI/API（approver のみ・監査付き）、AuthGate 自動ログアウトを実装（PR 待ち・レビューゲート実施中）。§「スキーマと認証」と runbook §3 を追随。前改版 2026-12-06（§7 に「秘密値バックエンド Azure Key Vault 対応 実装（#94 フェーズ2）」項を新設——PO 実装指示（「Azure Key Vault 対応の実装を計画し、着手してください」）→ 実装完了・レビューゲート 6 担当 APPROVE・PR #109 作成。PO 判断の記録は Issue #94 のコメント 7458263201・7458451238。進捗書はマージ記録時に追随予定）。前改版 2026-12-06（#48 Phase 1 の実装を main へ反映——PR #105 squash `dd291c0`・2026-12-06T09:22:15Z マージ。ロール×provider 許可マトリクスは PO 承認済み（承認記録は Issue #48 のクローズ前コメント 7455405312）、Issue #48 クローズ。同日その後ろ: ローカル管理者ログインを「暫定管理者ログイン（過渡措置）」から**正式な緊急ログイン（break-glass・Issue #106）**へ位置付け直し——`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` フラグ（既定 off・fail-closed）でのみ有効、監査に `emergency: true` を付与。スキーマと認証の該当段落・§5 デプロイ構成・§7・runbook を追随）。前改版 2026-12-06（§7 の 2026-12-06 #48 項の状態を実装反映へ追随——Phase 1 実装は完了・PR 作成中（migration 016 の台帳・許可リスト・スナップショット、OIDC コールバック `/api/v1/auth/oidc/*`、管理者向けマッピング／許可リスト API、Task 起動時の fail-closed 検証と `llm_permission_denied` 監査、E2E（テスト用 fake IdP）と契約試験セル）。runbook §2 の環境変数を確定（`AGENTSTACK_OIDC_ISSUER` ほか）。過渡措置は「置き換え・削除」から「当面併存し、マトリクスの PO 人間承認時に撤去判断」へ変更）。前改版 2026-12-06（§7 に 2026-12-06 の認証ハードニング方針・秘密値保管先の統合項を新設——Issue #85 の PO 方針決定（ローテーション不採用・セッション失効 UI・自動ログアウト・カスタム認証 MFA 必須）と Issue #94 の秘密値シークレット PaaS 保管への変更判断を反映（記録は各 Issue の決定コメント 7453916312・7453917451。実装は未着手））。前改版 2026-12-06（§7 に 2026-12-06 項を新設——Issue #48 設計提案 v0 の PO 承認を反映（Phase 1・単一最上位ロール・Entra ID ゲートウェイ・provider 許可リスト fail-closed。承認記録は Issue #48 の承認記録コメント 7453051866）。Entra ID 設定手順を docs/runbook-idp-setup.md として新規作成（依頼人指示）。スキーマと認証の過渡措置段落に #48 承認済み設計への参照を追記。前改版 2026-12-05（§7 に 2026-12-05 の決定①項を新設——#40・Strata Azure エンドポイント認証方式＝Cloudflare Access サービス トークン対応（PO 決定・実装は PR #89 squash `e6bcd62`・2026-12-05T04:13:16Z マージで main 反映済み）。前改版 2026-12-03（§3 内部API案 revocations 行を実装実態へ追随（第22弾 #61・PR #79 マージ済み）。同日その後ろ: §7 の 2026-12-01 実行レベル lease／fencing 項を意思決定者承認へ追随（DR-LEASE-01 付与・U1〜U3 暫定追随適用・Issue #36 クローズ済み・Tier0 実装は PR #82 マージで反映）。同日その後ろ: U1〜U3 のユーザー確認完了（PO が B/A/A を確定。§7 の 2026-12-01 項末尾の確認未了注記を追随）。改版 2026-11-30（§7 に P13 承認判断の項を新設し §8 P13 行を追随（2026-11-30 PO 承認・Issue #68・#69）。同日その後ろ: #68 の承認値実装を反映（稼働時間上限マトリクス表 `usage_limit_policies`・engineer 定義版 v2 の Tool 呼出し 5・§7 同日項末尾の実装反映段落）。2026-11-28 の履歴：§1 にローカル開発環境のアーキテクチャ図、§5「デプロイ方針」に Azure 展開構成図〔DR-DEPLOY-01 目標提案・未実装〕を追加。2026-11-27 の履歴：§8 の P01〜P20 判断を PO・CEO が全項目推奨案どおり承認・反映。デプロイ方針 DR-DEPLOY-01〔コンテナ基本・ステージング/本番は Azure・AWS PaaS 活用〕を §5・§7 に追加。要件定義書 v1.3 の統合を受け、Product Brief・HR13/HR14・Release Gate G0〜G4・DR-CMR-01・AT28〜AT34・Q07 を基本設計側へ反映。2026-11-26 に旧 architecture.md / operations.md / provider-readiness.md / decisions.md / provisional-decisions.md と旧「要件・開発指示書」§4・§10 を統合済み））））
- 対応要件：[要件定義書](requirements.md) 文書版1.4（2026-12-18）
- 位置付け：技術構成・内部API案・ローカル運用・Provider Readiness・技術判断記録・仮判断の所在。要件の正本文は[要件定義書](requirements.md)。進捗は[開発進捗書（フェーズごと）](development-progress.md)、フェーズゲートは[フェーズ計画・ゲート管理書](development-phase-gates.md)（旧開発指示書）。
- 注意：本書の構成・API・型は本プロジェクトの提案仕様であり、提供元の公式仕様ではない。未実装の目標構成には「未実装」注記を残す。

## 1. 現在の構成（ローカルモック）

### 現在の構成

- Next.js App Router: ダッシュボード、ローカル開発認証（production は管理者ログインのみ）、内部API。
- PostgreSQL 16: スロット、セッション、予約、InteractionRequest、Command、Outbox、公開イベント、監査イベントを永続化。
- Node.jsワーカー: モックセッション用outbox命令を処理。slot 5の手動ハンドオフは外部送信せず別APIで記録する。
- SSE: DBに保存されたSessionEventを通知。切断時は15秒ごとのAPI再取得で補完。
- Vitest: ドメイン条件。PostgreSQL統合チェックとPlaywright E2Eも用意。

#### ローカル開発環境アーキテクチャ図（現行構成・実装済み）

> UML 配置図版は [README「アーキテクチャ」](../README.md#アーキテクチャ) に掲載（ソース: `docs/images/architecture-local.puml`）。

```mermaid
flowchart LR
    BR["ブラウザ<br/>http://localhost:3000"]
    subgraph DEV["開発者マシン（ローカル開発環境）"]
        ENV[".env.local<br/>DATABASE_URL・認証設定・Strata設定<br/>（gitignore済み・コミットしない）"]
        subgraph DC["Docker Compose"]
            WEB["app コンテナ: Next.js 本番サーバー（Node.js 24）<br/>next start・ポート3000（ループバック限定公開）<br/>ダッシュボードUI・REST /api/v1/*・SSE"]
            WRK["worker コンテナ: モックワーカー<br/>node --import tsx worker/index.ts<br/>Command/Outbox処理・kill switch<br/>health: 127.0.0.1:3101/health（コンテナ内）"]
            PG[("PostgreSQL 16.6-alpine<br/>ポート5432・DB workstack<br/>volume workstack-postgres")]
        end
    end
    STR["Strata（OpenAI互換・ホスト型）<br/>契約プローブのみ・未設定時SKIPPED"]
    EXT["実Provider API<br/>Copilot SDK / Devin / Foundry<br/>Microsoft 365 Copilot / Copilot Studio"]

    ENV -.->|"読み込み"| WEB
    ENV -.->|"読み込み"| WRK
    BR -->|"HTTP（UI・/api/v1）"| WEB
    BR -->|"SSE /api/v1/events<br/>再接続時は再取得で補完"| WEB
    WEB -->|"pg（DATABASE_URL）<br/>初回接続時にschema.sql(001)・<br/>migration 002-017を自動適用"| PG
    WRK -->|"pg<br/>outbox claim（SKIP LOCKED）<br/>セッション別advisory lock"| PG
    WRK -.->|"契約プローブ<br/>npm run test:contract:strata"| STR
    WRK -.->|"無効（未実装・外部送信なし。<br/>GensparkはDB内の手動枠）"| EXT
```

- ブラウザ・app コンテナ・worker コンテナ・PostgreSQL コンテナはすべて Docker Compose 上で開発者マシン内に完結し、外部ネットワークへはポートを開放しない（app の 3000・postgres の 5432 はともにループバック限定公開）。ブラウザはDBやProvider APIへ直接アクセスしない（判断の強制点はサーバー側）。
- `MOCK_AUTH_ENABLED` は非production環境でのみ有効。production想定では管理者1名のみログイン可（`npm run auth:generate`）。
- E2E（`npm run test:e2e`）は同一PostgreSQL上に専用DB `workstack_e2e_<pid>` を追加作成し、実行後にそのDBのみ削除する。
- CI（GitHub Actions）では同一の `postgres:16.6-alpine` サービスコンテナに対し typecheck → 単体 → 統合 → E2E を実行する。

### 5枠と予約

`agent_slots.slot_number`は1〜5のCHECK制約を持つ。`slot_reservations`には枠単位の部分ユニークインデックスを置き、`released_at IS NULL`の予約は1件だけに制限する。状態が`waiting_input`、`waiting_approval`、`unknown`、`cancel_requested`でも、予約の終了根拠が記録されるまでは占有を維持する。

Task開始はトランザクション内で空き枠をロックし、Session・予約・Command・Outbox・監査を保存する。満枠の場合はTaskをqueuedのままにする。セッション終了要求だけでは枠を解放せず、モックワーカーが`termination_evidence`、`released_at`、予約解放を記録してから再利用可能にする。

### Interactionと配信

質問回答と権限/予算判断は別API・別Command種別。要求レコードを行ロックし、要求version/state/期限を確認してからCommand、Outbox、監査を同一トランザクションで作成する。Idempotency-Keyは操作者単位でpayload hashと一意にする。モックワーカーは同一sessionの処理にPostgreSQL advisory lockを使い、処理観測を`delivered_observed`として記録する。

これはモック内部の処理保証であり、未知の外部POSTに対するexactly-once保証ではない。外部サービス送信や課金操作は実装していない。

手動ハンドオフは版付きの返信案と保存・コピー・反映自己申告を別操作としてDB/監査へ追記する。clipboard操作の記録や利用者の申告は外部反映の証拠ではなく、APIのdelivery stateは常に`not_sent`。manual sessionの終了をアプリから確定せず、予約を解放しない。

### スキーマと認証

`db/schema.sql`を`001_initial_schema`、手動ハンドオフを`002_manual_handoffs`として追跡し、PostgreSQL advisory lock下で適用する。将来の変更はversionを増やしたmigrationとして追加する。初期データは固定デモIDへのINSERTで、既存データを上書きしない。

`MOCK_AUTH_ENABLED=true`は非production環境でのみ受け付ける。ローカル開発ユーザーはApprover権限を持ち、Entra ID/実RBACの代替ではない。productionでは全ローカル認証APIを拒否する。
ローカル管理者ログインは、IdP が使用できない状況（IdP 障害時など）での単独ログインを想定した**正式な緊急ログイン（break-glass・Issue #106・2026-12-06 PO 決定）**である。production では `AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true` を明示設定した場合のみ有効（**既定は無効・fail-closed**。フラグ off 時は管理者ログイン API が 503）。認証情報は環境変数で注入し（`AGENTSTACK_ADMIN_USERNAME`、`AGENTSTACK_ADMIN_PASSWORD_HASH`、`AGENTSTACK_SESSION_SECRET`、#85 以降は `AGENTSTACK_ADMIN_TOTP_SECRET` も必須）、リポジトリ・DB には置かない。パスワードは scrypt（N=16384, r=8, p=1）ハッシュのみを保存し、平文は残さない。セッションは HMAC-SHA256 署名付きの HttpOnly / SameSite=Lax Cookie（既定12時間、改変は復号前に拒否）で、同じ IP・ユーザー名では 15 分以内の失敗 5 回まで試行を許可する。緊急ログインの成败は監査に `emergency: true` を付して記録し、ダッシュボードと`GET /api/v1/audit-events`で閲覧できる。手順は [runbook-idp-setup.md](runbook-idp-setup.md) の緊急ログイン手順が正本。**認証ハードニング（#85・2026-12-07 実装・PR 待ち）**: 全ログイン（OIDC・カスタム）は sid 付きセッショントークンを発行し、サーバー側レジストリ `auth_sessions`（migration 017）に登録する。失効検証は `src/proxy.ts`（matcher: `/api/v1/*` とトップページ）で集中実施（DB 障害時は fail-closed＝503 拒否。Cookie は消去しないため DB 復旧で自動復帰）、レジストリ登録に失敗したログインは 503。カスタム認証は TOTP MFA 必須（`AGENTSTACK_ADMIN_TOTP_SECRET` 未設定時 503・RFC 6238・`src/server/totp.ts`）。TOTP 検証は ±1 ステップ（±30 秒）の許容窓を持ち、使用済みコードのキャッシュを持たない（窓内での再実行が可能。失敗 5 回／15 分のスロットルと併用し、ローカル管理者ログインとしては許容リスクと判断）。失効操作は approver のみ（セッション一覧／個別・全失効 API＋管理画面 SessionsPanel・監査 `auth.session_revoked` / `auth.sessions_revoked_all`）。AuthGate は 60 秒ポーリングで失効・期限切れを自動検知してログアウト。**デプロイ注意**: sid 無しの旧トークンは全失効（全員再ログイン）、`AGENTSTACK_ADMIN_TOTP_SECRET` の事前投入必須。設計詳細は Issue #85 アーティファクト「Auth Hardening Design 85」。
IdP 連携本体（Issue #48・Phase 1＝単一最上位ロール）の設計は 2026-12-06 に PO 承認済みで、Phase 1 実装は main 反映済み（§7 の 2026-12-06 項・migration 016・PR #105 マージ）。Entra ID 側の設定手順と和律側環境変数は [runbook-idp-setup.md](runbook-idp-setup.md) が正本。OIDC 利用者（actorId は `idp:<UPN>`。UPN claim がない場合は email→sub の順にフォールバック）が通常経路で、上記の緊急ログインは平常時無効・緊急時のみ有効化する併存構成とする。旧「当面併存・撤去判断をマトリクス承認とあわせて判断」の扱いは 2026-12-06 の PO 決定（マトリクス承認＋緊急ログインへの正式化）により解消済み。

### 運用境界

単一組織・ローカル利用を対象とする。DBテーブルにマルチテナント分離はない。公開ネットワークへの配置、実接続、有料API、Entra認証、本番デプロイには使用しない。

現行のローカルWeb UIは要件 v1.3 が定義する Standard UI の実装の端緒にあたる。Human Approval、Risk／Tool Policy、5枠、Task、Run／Session、ArtifactVersion、Budget、Audit の正本と最終判断は常にサーバー側（API・DB・ワーカー）に置き、画面の表示制御はSecurity強制点にしない（HR14）。

## 2. 実装構成の提案（旧要件書 §4）

### 4. 実装構成の提案

既存リポジトリに構成がある場合はそれを尊重し、変更理由を記録する。未作成なら以下を初期案とする。バージョン番号は実装時に互換性を確認して固定し、根拠なく「最新版」を追従しない。

| 領域 | 初期案 |
|---|---|
| Web | Next.js + React + TypeScript strict |
| UI | 既存CSSとアクセシブルな共通コンポーネント。Tailwindは未採用 |
| 内部API | Next.jsのサーバー側API。ドメインロジックを画面から分離 |
| 入力検証 | Zod。API境界と外部応答境界で必須 |
| DB | PostgreSQL + pg + 明示SQL。競合制御はDB制約とトランザクションで実装 |
| バックグラウンド処理 | 同一リポジトリのNode.js常駐ワーカー。外部SDK・ポーリング・outboxを担当 |
| 画面通知 | SSE。再接続時はイベントIDとDBスナップショットで復元 |
| 認証 | 初期モック認証はローカル開発限定。production は IdP 連携までの間、環境変数で注入した管理者アカウントのみ許可。実認証は接続先/配置からQ04で選定し、Microsoft環境ではEntra IDを候補にする（開発環境では Entra ID は使用しない＝モック認証のみ・2026-12-27 変更） |
| テスト | Vitest、PostgreSQLを使用する統合テスト、Playwright |
| 実行環境 | ローカルは Docker Compose（app／worker／postgres・同一コンテナイメージ・ループバック限定公開）。クラウドは DR-DEPLOY-01（本番パイプラインは #126 で追跡） |

- 5枠のために多数のマイクロサービスを作らない。
- サーバーレスの短いHTTPリクエスト内だけで長時間SDK購読を維持しない。
- 初期キューはPostgreSQLのoutboxでよい。Redis等は必要性を確認してから追加する。
- ブラウザーから提供元APIや秘密情報へ直接アクセスさせない。
- デモの保存もDBを使う。localStorageだけでセッション・承認・監査を管理しない。
- モック画面でも操作は実際にAPIとDBを通す。固定配列の見た目だけで完成にしない。

#### 4.1 リポジトリ構成例（提案）

```text
src/app/                  画面・サーバーAPI
src/components/           共通UI
src/domain/               状態遷移・5枠制御・承認ポリシー
src/application/          ユースケース・入力検証
src/adapters/             mock / copilot-sdk / devin / foundry / m365 / manual
src/server/               認証・DB・監査・秘密情報参照
src/contracts/            DTO・イベント・共通型
worker/                   常駐処理・outbox・照合・ポーリング
db/                       SQL schema・版付きマイグレーション
tests/                    単体・統合・E2Eテスト
docs/                     設計判断・接続条件・進捗・運用
```


## 3. 内部API案（旧要件書 §10）

### 10. 内部API案

以下は目標とするアプリ側のAPIであり、提供元APIや現状の実装一覧ではない。現在の権限/予算判断は共通の`POST /api/v1/interactions/{id}/decisions`、モック終了要求は`POST /api/v1/sessions/{id}/complete`として実装されている。質問/判断は種別で区別する。既存APIの分割や破壊的変更を本改訂だけで実施しない。全件共通で認証、組織・対象オブジェクトの認可、入力検証を目標とする。

| メソッド・パス | 用途 |
|---|---|
| GET /api/v1/dashboard | 5枠・要対応・接続状況のスナップショット |
| GET /api/v1/slots | 有効・無効枠と能力 |
| PATCH /api/v1/slots/{id} | 役割・提供元設定。活動中の交換は拒否 |
| POST /api/v1/tasks | Task作成。要求版・承認・依存関係を検証 |
| POST /api/v1/tasks/{id}/assign | PdM責任の割当確定。対象枠・入力版を固定 |
| POST /api/v1/tasks/{id}/start | 空き枠予約またはTaskをキューへ。command/task IDを返す（#48 Phase 1 実装済み: 対象 provider に role×provider 許可がない場合は 403 で拒否し `llm_permission_denied` を監査） |
| GET /api/v1/sessions/{id} | セッション・観測根拠・配信状態 |
| GET /api/v1/interactions | 未回答要求。カーソル式ページング |
| POST /api/v1/interactions/{id}/answers | 質問回答。expectedVersion必須 |
| POST /api/v1/interactions/{id}/permission-decisions | 人間による許可・拒否。操作digestを固定 |
| POST /api/v1/interactions/{id}/budget-decisions | 人間による予算変更。単位・範囲・有効期限を固定 |
| POST /api/v1/approvals/{id}/revocations | 承認取り消し。未消費の承認を実行不能にし監査へ記録（HR13 revoked。第22弾 #61 で実装・マージ済み（PR #79・2026-12-02・保留項からの解除可否は G2 総合判定（PO・CEO 承認待ち）に含まれる）。実行済み／拒否済み／既に取り消し済みは 409。有効期限切れの承認はそもそも実行能力を持たず、取り消しは revoked として台帳化される） |
| POST /api/v1/sessions/{id}/instructions | 通常の追加指示 |
| POST /api/v1/sessions/{id}/cancel | 停止要求。対応能力と対象実行を検証 |
| POST /api/v1/manual-handoffs | 手動用返信案・反映申告。外部送信しない |
| GET /api/v1/commands/{id} | 受付・受理・処理確認・結果不明の追跡 |
| POST /api/v1/executive/messages | 執行役への入力。枠1の排他・予算も適用 |
| GET/POST /api/v1/artifacts/{id}/versions | 版の取得・追加。更新は追記 |
| POST /api/v1/artifact-versions/{id}/decisions | 人間による版の承認・差戻し |
| GET /api/v1/audit-events | 権限付き監査閲覧 |
| GET /api/v1/events | 認証済みSSE |

- 副作用のあるPOSTにはIdempotency-Key、更新にはexpectedVersionまたはIf-Matchを要求する。
- 応答にはcorrelationId、対象version、非同期の場合はcommandIdを含める。
- 403：権限不足。409：版・回答・枠・冪等キーの競合。410：期限切れ要求。422：入力不正。429：レート制限。
- 認証切れや未対応能力は型付きエラーにし、ブラウザーへ内部エラーや秘密情報を返さない。
- 操作者のidentityは認証セッションから決定する。リクエスト本文のactorIdを信用しない。Channel Adapterから受け取ったactorId・Role・承認状態だけで権限付き操作を許可せず、Channel identityと和律 identityの対応付けが不能なら権限付き操作はFail Closedとする（HR14-04／AT31）。
- Standard UI、Channel Adapter（Optional Integration）、API直接呼び出しのいずれからも同一エンドポイント・同一Policyを通す（HR14-03）。UIのボタン非表示・無効化はUX補助であり、Security／Authorizationの強制点ではない。
- 承認系エンドポイント（permission-decisions／budget-decisions／artifact-versions/{id}/decisions／revocations）はHR13の実装対象とする。requestId・requestVersion・actionDigest・ArtifactVersionへの紐付け、Lifecycle（open/approved/rejected/expired/revoked/consumed/stale）、副作用Tool実行直前の再検証、Fail Closedをサーバー側で強制する（AT28）。


## 4. 目標構成：汎用ハーネス＋概念データ＋状態境界＋段階導入（未実装）

### 責任境界と基本経路（要件 v1.3：HR13／HR14）

```text
User → Standard UI → 和律 API → Governance Plane → Runtime Adapter → Agent Runtime
External Channel → Channel Adapter → 和律 API → Governance Plane → Runtime Adapter → Agent Runtime
```

- Standard UIはMVPの正規フロントエンドであり、Optional Integrationをすべて無効化してもUC01／UC02が完結する（HR14-01／AT29）。
- Channel AdapterとRuntime Adapterは別の責任境界で、標準構成では同一Adapterに両方の責任を持たせない。Optional IntegrationからRuntime Adapter／Agent Runtime／承認対象Toolへ直接接続する経路を設けない（HR14-02／AT30）。
- Governance PlaneがHuman Approval、Tool Policy、5枠、Budget、Task／Run／Session、ArtifactVersion、Auditの正本を持つ。UI・Channelは入力と表示のみを担当する。
- 同一の業務操作にはChannelの違いに関係なく、同じRisk分類・Approval・Tool Policy・5枠・Budget・Version・actionDigest・Auditを適用する。Channel側の「approved／authenticated／safe」だけで組織判断を成立させない（HR14-03／AT31）。
- Optional Integrationはenabled／disabled単位で管理する。disabled中は新規Channel Requestを受け付けないが、既存Task／Run／Approval／ArtifactVersion／Auditを削除しない。再有効化時は古いRequestを無条件に再処理せず、Version・Expiration・Idempotencyを再検証する（HR14-06／AT32）。
- コストはStandard UI／Hosting、Control Plane、Optional Integration、Runtime、Model推論、Tool／外部API、Storage／DBで区別し、未取得を0としない。Integration固有の従量課金・Subscription・LicenseをStandard UI／API／Local Runtime利用の必須条件にしない（HR14-05／AT32）。
- Copilot Managed Runtime（CMR）はStandard UI・必須Hosting Runtimeとして不採用。将来Optional Integration候補としてのみ再評価する（DR-CMR-01）。

### 目標構成：汎用ハーネス（未実装）

開発支援と承認付き業務フローを共通の実行制御で扱う。StudioのGitHub Copilot harnessを直接取り込むと決めたものではない。既存SDK/runtimeの再利用とホスト型エージェント接続を比較し、最初は1つのruntimeを選定する（正本Q02）。推論ループ・sandbox・コネクタ群の全面自作は前提にしない。

| 境界 | 和律（Governance Plane中心）の責任 | SDK/runtime・接続先の責任と確認事項 |
|---|---|---|
| 定義とコンテキスト | Agent定義版、入力成果物版、知識ACL、許可Tool/Skill、使用モデルを固定 | 対応形式・コンテキスト制限・出典の返却 |
| 実行ループ | 起動前の枠/承認/予算検査、反復/時間上限の方針、待機と復旧 | モデル呼出し・ツール反復の実行主体は方式選定。中断・再開・終了根拠の契約が必要 |
| ツール操作 | 入出力schema、副作用分類、許可と人間承認、引数digest、資格情報参照 | ツール実行、権限とsandboxの強制。ホスト型でも強制点を特定できなければ対応能力を有効化しない |
| 状態と配信 | Command/Outbox、観測の正規化、相関、結果不明時の照合方針 | 外部ID・受理証跡・イベント順序・履歴・再送契約。架空のAPIで補完しない |
| 成果物と評価 | 版・依存・人間承認、要件との追跡、検証証跡と採否 | 出力とTool結果の返却。実行終了は成果物合格を意味しない |
| Memoryと運用 | 保存範囲・ACL・保持/削除方針、監査、モデル/利用量の観測 | 実際の保存場所、削除能力、データ送出先、利用量の単位と遅延を確認 |

承認を迂回する外部Tool実行経路を残したまま「和律で制御済み」と扱わない。上限や承認を実runtime側で強制できない場合は、対応機能を無効にするか、制約を明記して採用判断を差し戻す。

### 概念データの関係（要件案）

- AgentSlotは最大5枠。Taskは承認済みArtifactVersionと受入条件を参照し、空き枠の予約後に実行へ進む。
- AgentDefinitionVersionはInstructions、モデル設定、許可Tool定義、採用するSkill版、Knowledge参照を持つ。実行はその版と入力版を固定する。
- Sessionは現実装の実行管理単位。別のRunを導入するかはQ03で決定する。複数会話やRunを内部に作って5枠・未解放予約の上限を回避しない。
- InteractionRequestに対するCommandは要求ID/版を参照する。Approvalは人間identity、対象操作digest、要求版、入力成果物版、期限と紐付け、Lifecycle（open/approved/rejected/expired/revoked/consumed/stale）を区別して保持する。期限切れ・取消・消費済みの承認は再利用しない（HR13）。
- ArtifactVersionは親版と要件IDを追跡し、検証結果は対象版と実行済み試験の証跡を参照する。
- SessionEvent、AuditEvent、UsageObservationはTask/実行/Command/Toolの相関と観測元・時刻を持つ。秘密値と不要な機密情報は記録しない。利用量はコスト境界（Standard UI／Hosting、Control Plane、Optional Integration、Runtime、Model推論、Tool／外部API、Storage／DB）で区別し、単位・取得元・観測時刻を持つ（未取得はnull）。要件§0.5の成果指標（Time to Intervention、Cost per accepted outcome等）はこれらの相関情報から算出できることを求める（AT33）。

これはテーブル追加済みの説明ではない。詳細カーディナリティ、外部IDの一意性、Memory保存方式、組織/プロジェクト分離、migrationはQ03/04の解消後に設計する。

### 状態・障害と復旧の境界（目標）

| 契機 | 状態・制御 | 予約/採否・復旧条件 |
|---|---|---|
| 起動前 | Task queued、承認/能力/予算/枠を検査 | 予約とSession/Command/Outboxを原子的に作成してから起動 |
| 質問/承認要求 | waiting_input / waiting_approval | 枠保持。要求版・期限・本人権限を検証し、配信観測後に状態を照合 |
| 承認拒否/期限切れ | 許可対象の操作を実行しない | 外部実行が停止したと決めつけない。runtime契約に従って停止/介入 |
| 承認取消（revoked） | 未消費の承認を実行不能にする | 取消を監査へ記録。消費済み・既成立の副作用を勝手に戻さず、同一操作の再実行は再承認 |
| POST応答喪失 | Command outcome_unknown、実行状態も必要に応じunknown | 枠保持。履歴・受理証跡で照合。安全な根拠なしに再送しない |
| 停止要求/接続断 | cancel_requested / unknown、最後の観測は保持 | 要求/切断だけで解放せず、終了根拠を確認 |
| 上流成果物変更 | 下流Taskをblocked、旧承認を無効化 | 可能なら停止要求。停止不能なら隔離し成果物採用を禁止 |
| 終了観測 | 終了根拠を記録して実行を終了 | 予約解放は根拠付き。Taskはreview_pending、検証・人間判断は別 |
| ワーカー再起動/古いイベント | DBと接続先を照合し、重複排除・逆転防止 | ロック切れで再起動せず、不明な外部POSTを新workerが繰返さない |

完全な状態遷移表・許可操作・API別対応はQ03で確定し、上表をそのまま全runtimeへ適用可能とは扱わない。

### 段階導入

R0で要件と未決事項を整理し、人間承認を得る。M1回帰/E2E合格後、M2で成果物・承認基盤、M2-HでモックToolと共通ハーネス契約を検証する。実認証・隔離を準備したうえでM3の承認済み契約試験を行い、証拠のある能力だけを有効化する。M4で運用採用を判断する。段階の追加を既存の安全ゲート省略に使わない。

要件 v1.3 のRelease Gate（§0.8）とマイルストーンの対応は下表とする。運用上のゲート体系は[フェーズ計画・ゲート管理書](development-phase-gates.md)（旧開発指示書）のPH番号が正本。Gate通過は成果物と証跡に紐付け、文書改訂・モック合格・AIレビューのみで次Gateへ進まない。

| Release Gate | 目的 | 和律側の対応 |
|---|---|---|
| G0 Problem/PRD | 顧客課題と成果の合意 | R0（PH5）要件ベースライン承認。Responsible AI Impact Assessment（Q07）初版レビューを含む |
| G1 Architecture/Threat | 境界と失敗モードの合意 | M2/M2-H着手前の設計レビュー：trust boundary、データフロー、Human Approval、5枠、結果不明、Cost boundary |
| G2 Mock/Integration | Safetyの決定論的検証 | M1回帰＋M2/M2-HのMock・DB統合・E2E（Must要件）。未実行項目と理由を可視化 |
| G3 Contract/Preview | 実Provider能力の検証 | M3の承認済み契約試験・障害注入・Limited preview・rollback／kill switch |
| G4 Production | 本番運用可否の判断 | M4運用採用判断：SLO・Security・Privacy・RAI・Runbook・監視・人間のRelease Authority承認 |

## 5. ローカル運用

### 起動

ローカル実行環境は Docker Compose（`docker-compose.yml`: app / worker / postgres）である。同じイメージ（`Dockerfile`）がクラウド展開時の実行形態でもある（本番パイプラインは #126 で別途追跡）。

1. `.env.example`を`.env.local`へ複写。値はローカル開発用のみ。
2. `docker compose up -d --build`でapp（Web/API・:3000）・worker・PostgreSQLをまとめて起動する。
3. `http://localhost:3000`を開く。初期DB schemaとデモseedは初回API/worker接続時に作成される。

コンテナ実行はproductionビルドでありモック認証は無視されるためログインが必須。管理者認証情報（break-glass＋TOTP）の設定手順は[runbook-local-deploy.md](runbook-local-deploy.md)を正本とする。コード変更をホットリロードで確認する開発では、ネイティブ構成（`npm run dev`／`npm run worker`＋`docker compose up -d postgres`）が代替となる。

Docker volume `workstack-postgres`は再起動しても残る。`docker compose down -v`はDBを削除するため、明示的にデモデータを破棄すると決めた場合以外は実行しない。

### 状態の扱い

- 「受付」は内部DB登録。「処理確認」はworkerがモック結果を観測した状態。
- `cancel_requested`だけでは予約を解放しない。MockAdapterの終了根拠と`released_at`を確認する。
- 手動ハンドオフの保存・コピー・反映自己申告は外部送信ではない。手動Sessionは終了根拠を確認するまで枠を保持する。
- workerが止まった場合は同じコマンドを外部に再送しない。モックoutboxはworker再起動後にDBから再処理される。
- DB接続切れ・同期遅延は状態不明/エラーとして扱い、完了や0利用量に置換しない。
- 監査履歴は`GET /api/v1/audit-events`と「アクティビティ」で確認する。監査/SessionEventは初期段階では保持期限による自動削除を行わない。

### E2E

`npm run test:e2e`はPostgreSQLの`DATABASE_URL`に接続し、`workstack_e2e_<process id>`という専用DBを作成し、実行後にそのDBだけを削除する。接続ユーザーにはCREATE/DROP DATABASE権限が必要。

Playwright ChromiumとOSごとの依存が必要。過去のDev Containerの共有ライブラリ不足は現在のmacOSでも発生するとは限らないため、現在のOS・Node・ブラウザー・DB権限を確認する。Dev Containerで不足が再現する場合は、開発イメージへ公式Playwright依存を追加して再ビルドする。root権限を得るためにアプリを本番環境へ公開しない。

### セキュリティ

ローカルApproverは開発用固定identityであり、本番認証ではない。`NODE_ENV=production`ではmock authを拒否し、`npm run auth:generate`で生成した管理者アカウントのみ受け付ける（コンテナ構成での生成手順は runbook-idp-setup.md §3）。生成したパスワードとシークレットは`.env.local`（本番はKey Vault/Secrets Manager）にのみ置き、リポジトリへコミットしない。実サービス接続や外部操作を行わない。

### デプロイ方針（2026-11-27・意思決定者決定 DR-DEPLOY-01）

ユーザー（Takashi Inaba／PO・CEO）より以下の方針が決定された（チャット受領）。

- **開発・動作確認**: コンテナ環境（Docker Compose）を基本とし、ローカル環境で動作確認する。**本番環境構築のフェーズまではこの方針を維持**する。
- **ステージング・本番運用**: 実行基盤をコンテナ化して特定クラウドに依存しないアーキテクチャとし、**Azure・AWS の PaaS も活用する**。
- **境界**: 本決定はデプロイ方針のみを扱う。認証、公開配置、複数組織対応、本番公開は従来どおり別途承認（下表の運用手順と G4 判断）を要する。Q04 方針（社内単一組織に限定・ゼロトラスト意識）は不変。
- **未決定事項（本番環境構築フェーズ前に個別決定）**: 利用する PaaS の具体的選択（例: Azure Container Apps／AWS ECS 等）、シークレット管理、監視、ドメイン・TLS、ステージング構成の詳細。
  - **2026-12-18: IaC を本行から除いた（要件化済み）。**「本番／ステージング環境を IaC で構築する」要件は[要件定義書](requirements.md) §1.6「NFR-IaC による環境構築の要件」（NFR01-IaC-01／02・NFR03-IaC-01・NFR05-IaC-01・NFR06-IaC-01〜03・AT35〜AT38）で定義した。実装方式とクラウド採用は 2026-12-19 に **Q2=A（Azure＋Bicep）として承認済み**（DR-IAC-02・#154 承認記録・§5「IaC による環境構築」参照）。IaC 基盤（`infra/`＋静的検証）は 2026-12-20 時点の main で実装済み、Azure 実適用は未実施。

#### Azure 展開構成図（DR-DEPLOY-01 目標提案・未実装）

> UML 配置図版は [README「アーキテクチャ」](../README.md#アーキテクチャ) に掲載（ソース: `docs/images/architecture-production.puml`）。

```mermaid
flowchart LR
    OPS["運用者・承認者<br/>（Entra IDユーザー。ID連携は Issue 48 で計画中）"]
    CI["GitHub Actions CI/CD<br/>CI green ゲート→イメージビルド→デプロイ"]
    ACR[("Azure Container Registry<br/>web・worker イメージ")]
    subgraph AZ["Azure（ステージング／本番で環境1組ずつ）"]
        FD["Azure Front Door（+ WAF）<br/>TLS終端・入口一元化<br/>※Q04『公開配置不可』と不整合・Issue 156 で判断待ち"]
        subgraph VNET["VNet（プライベートアドレス空間・PaaSはPrivate Endpoint）"]
            subgraph CAA["Azure Container Apps Environment"]
                WEB2["agentstack-web コンテナ<br/>Next.js 本番イメージ<br/>リクエスト駆動でスケールアウト"]
                WRK2["agentstack-worker コンテナ<br/>常駐・単一インスタンス<br/>health probe・kill switch"]
            end
            PGX[("Azure Database for PostgreSQL<br/>Flexible Server<br/>schema・migration はローカルと同様")]
            KV[("Azure Key Vault<br/>セッションシークレット・DB接続文字列<br/>管理者パスワードハッシュ・Providerキー")]
        end
        MON["Azure Monitor + Application Insights<br/>ログ・メトリック・アラート"]
    end
    STR2["Strata（OpenAI互換・ホスト型）<br/>egress 制限下の outbound"]

    OPS -->|"HTTPS"| FD
    CI -->|"イメージ build・push"| ACR
    CI -->|"デプロイ（staging→人間ゲート→production）"| CAA
    ACR -.->|"イメージ取得"| CAA
    FD -->|"内部トラフィック"| WEB2
    WEB2 -->|"pg"| PGX
    WRK2 -->|"pg"| PGX
    KV -.->|"環境変数として注入"| CAA
    WRK2 -.->|"Provider接続"| STR2
    WEB2 -.-> MON
    WRK2 -.-> MON
```

- **本書は目標構成の参考案であり未実装**。PaaS の具体的選択・シークレット管理・監視・ドメイン/TLS・ステージング詳細は DR-DEPLOY-01 のとおり未決定で、上図はその方針に沿った参考パターン。**IaC は 2026-12-18 に要件化済み**（実装方式は CTO 承認待ち・後述の項参照）。AWS PaaS（例: ECS/Fargate＋RDS＋Secrets Manager）も等価な選択肢であり、本書の責任境界は変わらない。
- Web とワーカーは**別コンテナ**として常駐させる（ワーカーは長時間処理のため、短いHTTPリクエスト単位のサーバレス実行には置かない）。5枠排他・予約・Human Approval・監査・kill switch の正本は現状どおり API・ワーカー・PostgreSQL 側に置き、画面の表示制御は強制点にしない（HR14）。
- ステージングと本番は環境を分ける（Container Apps Environment・DB・Key Vault を環境別に）。デプロイ順は CIビルド→ACR push→staging→人間検証（G4 本番運用可否判断・[runbook-rollback.md](runbook-rollback.md)）→production。
- 公開境界（Q04・ゼロトラスト意識）: ブラウザの到達先は Front Door のみ（**後述の注記どおり本図は Q04 を満たさない。解消構成は #156 で決定**）。PostgreSQL は Private Endpoint のみで公開しない。外部 Provider（Strata 等）への outbound は egress 制御下とし、ブラウザから DB・Provider API への直接接続は発生しない。
- 認証: 通常経路は Entra ID OIDC（Issue #48・実装済み）。ローカル管理者ログインは IdP 障害時の**緊急ログイン（break-glass・Issue #106）**で、`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` 明示設定時のみ有効（既定 off）。ハッシュ・シークレットは Key Vault から環境変数へ注入し、リポジトリ・イメージ内に置かない。
- 監視: ワーカー health（`/health`。liveness は `/health/live` に分離・Issue #159(f)）、kill switch 状態、枠占有・結果不明セッション、使用量台帳の異常をアラート対象とする（具体値は G4 前の人間承認で確定）。
- **【注記 2026-12-18・入口の不整合】** 上図の Front Door は利用者→Front Door 間が公開となる。Q04「公開配置不可」と整合するのは Front Door→origin 間のみであり、**この図のままでは Q04 を満たさない**。入口構成は後述の「入口構成」の項および #156 で人間が決定する。公開配置の別承認なしに Front Door 案を実装しない。

#### IaC による環境構築（2026-12-18 提案・2026-12-20 実装反映追随。Azure 実適用は未実施）

要件の正本は[要件定義書](requirements.md) §1.6「NFR-IaC による環境構築の要件」。クラウド採用と IaC ツールは **2026-12-19 に Q2=A（Azure＋Bicep）として承認済み**（DR-IAC-02・#154 承認記録）、入口構成は **Q3=C で安全側代替案（private-only Application Gateway WAF_v2＋内部ロードバランサ＋内部 ACA environment・案2）に差し替え承認済み**（DR-IAC-03・#154 承認記録。Front Door 案は不採用）。**Azure 実環境へのアクセス・リソース作成・What-If・デプロイはいずれも未実施**。

**実装状況の追随（2026-12-20・PR #176・Issue #157）**: 提案B の配置（`infra/contracts`／`layers`／`environments/{staging,production}`・Q3=C 準拠の private-only 構成）と提案C のローカル静的検証（`npm run test:iac`・Bicep 構文／型・命名規約・契約整合・平文シークレット検出・公開エンドポイント検出・Azure 非接続）は main 反映済みで、CI（`ci.yml` の verify ジョブ）に組み込み済み。シークレットは Key Vault 参照のみ（平文なし）。What-If（提案C 3.）・人間承認済み適用（提案C 4.）・DR-IAC-08 の段階導入は未実施。実行手順の正本は `docs/runbook-iac-execution.md`。**ドメイン（2026-12-20 依頼者決定）**: 開発・ステージング = waritsu.dev、本番 = waritsu.ai。Q04「公開配置不可」の制約は維持し、公開 DNS レコードは切らず private DNS 解決専用とする（詳細は [docs/design-monitoring-dns.md](design-monitoring-dns.md) §4）。

**前提事実（確認済み）**

- コンテナ化は既存資産として整備済み。リポジトリ直下の multi-stage `Dockerfile` と CI の image build ジョブがあり、app と worker は同一イメージを使う。旧「アプリ側 Dockerfile 未整備」の記述は事実と相違するため #126 本文で訂正した。
- 秘密情報のクラウド保管は **Azure Key Vault バックエンド（LLM API キーのみ・#94）まで**が実装済み。認証4変数（`AGENTSTACK_ADMIN_USERNAME`／`AGENTSTACK_ADMIN_PASSWORD_HASH`／`AGENTSTACK_SESSION_SECRET`／`AGENTSTACK_ADMIN_TOTP_SECRET`）は現在プロセス環境変数を直接読む。
- Registry・IaC・デプロイワークフロー・Key Vault プロビジョニング手順・監視・TLS・ドメインは未整備。
- 環境構築の再現性要件は要件定義書に記載がなかったため、2026-12-18 に追加した（依頼者指摘のギャップ）。

**提案A: IaC ツール（CTO 判断・PjM 推奨は Bicep）**

次の表は**Azure 実装を前提にした PjM の推奨根拠**であり、両者を同列で評価した結果ではない（Terraform 側は PjM が単独で評価していない観点を含む）。CTO は #155 で独立に判断する。

| 観点 | Bicep（PjM 推奨） | Terraform／OpenTofu |
|---|---|---|
| state 運用 | 不要（ARM の deployment history） | バックエンド構築・ロック・復旧運用が必要 |
| 新 API の指定 | Azure API を直接指定できる | provider のリリース待ち |
| 少人数運用負荷 | 低い | state・module・provider 更新の負荷が高い |
| 複数クラウド | 不可（Azure 専用） | **可**（将来の移転・併用で有利） |
| 差分検出（drift） | 標準の継続的な差分検出はない（再適用 What-If で近似する） | **有利**。`plan` による継続的な drift 検出を標準で得られ、NFR06-IaC-01 の定期検査を実装しやすい |
| エコシステム・既存資産 | Azure 純正の記述・テンプレート | **有利**。モジュール市場が広く、他リポジトリの Terraform 資産を再利用できる |
| ライセンス | 標準サポート | Terraform 1.6+ は BUSL／OpenTofu は MPL 2.0（将来互換を無条件仮定しない） |

- **クラウド非依存性は provider 切替ではなく契約で確保する**: `infra/contracts/` にコンテナ・設定・秘密情報・DB・運用手順の契約を置き、IaC はその実装として扱う。AWS 等への移行時は契約を変えず実装を差し替える。
- **再評価条件**: 複数クラウドの同時運用が具体化した場合、Azure 固有機能に依存せずに移転する要件が発生した場合、**または NFR06-IaC-01 の定期差分検査を Bicep で実装するコストが継続的 drift 検出を備える Terraform を上回った場合**に Terraform／OpenTofu を再評価する。

**提案B: リポジトリ配置と環境分離**

```
infra/
  bicepconfig.json
  contracts/        # クラウド非依存の契約（コンテナ・設定キー・秘密情報の参照名・DB・運用手順）
  modules/          # 再利用するリソース単位の Bicep module
  layers/           # 層（network／data／app／observability）の合成
  environments/
    staging/        # staging 用のパラメータと合成定義
    production/     # production 用のパラメータと合成定義（別subscription等での分離を含む）
```

上記の配置は **`bicepconfig.json` を含む例示**である。ディレクトリ名とツール名は #155 の技術選定で確定する前提の案であり、選定結果に応じて構成要素は変わる（`contracts/` の契約レイヤはツールに依らず維持する想定）。

- staging と production は Container Apps Environment・DB・Key Vault・identity・権限を**環境別**に分離する（既存の運用要件と同一方針）。
- イメージは**一度だけビルド**し、app／worker・staging／production へ**同一の immutable image digest を昇格**する（タグの再ビルドで昇格しない）。`Dockerfile` の build argument（`DATABASE_URL` 等）に実環境の秘密値を渡さない。
- 秘密値は IaC に置かず**参照**のみを置く（NFR01-IaC-02）。Bicep の `@secure()` は deployment history での表示を防ぐだけで、ソース・ログ・出力の秘匿を保証しない。

**提案C: 検証ゲート（NFR06-IaC-02）**

1. ローカル静的検証: Bicep lint／parameter ファイルの検査、秘密値スキャン、`podman build` によるイメージ検証。
2. PR CI: **未信頼の pull request にクラウド資格情報を渡さない**。
3. 信頼済みプレビュー: What-If（Reader 権限＋what-if 権限・検証レベル `ProviderNoRbac`）。検証レベルは Azure CLI `--validation-level`（2.76.0 以降）／Azure PowerShell `-ValidationLevel`（13.4.0 以降）で指定する。`ProviderNoRbac` は各リソースの**読み取り権限のみ**を確認して完全な検証を行うものであり、**実資格情報が実際に何を実行できるかを検証しない**。したがって適用に必要な書き込み権限は検証されず、権限不足による失敗は適用時に初めて判明しうる。リポジトリは公開のため **What-If の詳細を公開 PR コメントや公開ログへ出さない**。
4. 適用直前の What-If と**人間の承認**。
5. 適用（staging→検証→production）。承認なしの本番適用は行わない。

**入口構成（Q04 との矛盾・#156 で人間判断）**

| 案 | 構成 | Q04 整合性 | 未確認事項 |
|---|---|---|---|
| 案1: Azure Front Door(+WAF)（現行図） | 利用者→Front Door→internal origin | **不整合**。Private Link が非公開にするのは Front Door→origin 間のみで、利用者→Front Door は公開入口 | 公開配置の別承認が必要 |
| 案2: 安全側（PjM 推奨・未承認） | 社内 VPN 等→private-only Application Gateway WAF_v2（Network Isolated）→internal Container Apps Environment | 整合（公開入口を持たない） | Application Gateway の Network Isolated と Container Apps の組合せ実動作が**未確認**。証明書発行経路・社内 DNS が未確定 |

**IaC 導入の前提となる本番前アプリ改修（#159・是正実装は main 反映済み・実環境検証は未実施）**

環境を IaC で構築しても、次のアプリ側の欠落が残ると Q04・HR14・NFR03 を満たさないため、**是正を前提条件とする（元は未実施・#159 で是正実装済み）**（詳細と該当コード位置は #159 に記録）。適用時期は DR-IAC-08 の段階導入に従い、**staging 適用前に (a)〜(d) を、本番適用前に (a)〜(f) を全て**完了する前提とする（staging で先行検証する項目の細分化は #159 で確定する）。

**実装状況（2026-12-18・2026-12-19 追随）**: (a)〜(f) の是正は PR #165（Issue #159）で main へマージ済み。検証スクリプトは `npm run test:kill`（(b)）・`npm run test:ddl`（(c)）・`npm run test:throttle`（(d)）・`npm run test:runtime:strata`（(e)(f)）。**ただしマージは前提条件の充足を意味しない**: (a)〜(f) の実環境での検証と DR-IAC-08 の段階導入（staging 適用前に (a)〜(d)／本番適用前に (a)〜(f)）はいずれも未実施であり、**本番前ゲートの再評価は成立していない**。上記検証（`test:kill`・`test:ddl`・`test:throttle`・`test:runtime:strata`）はすべて CI（`ci.yml` の verify ジョブ）に常設組み込み済み（`test:ddl` は PR #173 で追加）。ただし CI の検証は DB サービス付きの自動実行であり、(c) の**実環境における権限分離の検証は未実施**（#159）である。

- (a) Cloudflare `accessClientSecret` が DB に平文保存でき、DB 値が環境変数より優先される（`src/server/admin-settings.ts`・`src/app/api/v1/admin/settings/strata/route.ts`）。（2026-12-27 追随: Cloudflare Access は撤去済み。本項は歴史的記録として残す。）
- (b) kill switch がプロセス環境変数で、revision 重複時に即時反映されず、`min=max=1` も単一実行保証にならない（`src/server/kill-switch.ts`）。
- (c) migration の DDL 権限と runtime 権限が同一 `DATABASE_URL`（`src/server/db.ts`）。
- (d) ログイン失敗回数がプロセス内 `Map` で replica／再起動を跨がず、`X-Forwarded-For` 先頭値の偽装リスク（`src/server/auth.ts`・`src/app/api/v1/auth/login/route.ts`）。
- (e) 実 worker は起動時に provider のモデル一覧へ通信し、kill switch 設定でもこの起動時通信は抑止保証されない（`worker/strata-runtime.ts`）。
- (f) worker health は `127.0.0.1` 待ち受けで kill 中に 503 となり、Container Apps は exec probe 非対応のため、liveness と停止状態の監視を分離する。

**未確認事項（推測で確定しない）**: 閉域接続の実在、Application Gateway Network Isolated と Container Apps の組合せ、private Key Vault 参照の実動作、TLS 証明書の発行経路、Azure リージョン・SKU・費用、社内 DNS、Azure PostgreSQL の minor version（ローカル 16.6 と完全一致できない可能性）。SLO／RTO／RPO／**環境（インフラ）費用の閾値**は本書では定めない（Q05 の記録は Product Manager への一任であり、人間が承認した確定値は現時点で存在しない。§8 P13 に記録されたクラウド作業の月次予算上限は製品側の費用上限であり、本番／ステージング環境のインフラ費用の閾値ではない）。

### 将来の実接続前に確定する運用要件（未実装）

正本Q01〜05の解除と人間承認後に運用手順を具体化する。現状のモックに次の機能があるとは扱わない。

| 項目 | 有効化前の必須条件 |
|---|---|
| 接続と資格情報 | 選定runtime/SDK版、接続先、認証/RBAC、最小権限、秘密情報の参照/更新方法を確定。ローカルApproverを転用しない |
| 課金試験 | 環境・対象操作・使用データ・費用/時間上限・終了確認・後片付けを人間が許可。Studioの構築/試験/評価の消費も確認 |
| Toolとコード実行 | sandbox、ファイル/通信許可リスト、注入対策、承認強制点を確認。不明なら無効 |
| 結果不明・停止 | 対象実行とCommandを特定し、外部履歴/受理/終了証拠で照合。予約を維持し、安全な再送根拠がない場合は担当者へ介入依頼 |
| 上流版変更・拒否 | 下流をblockedにし、旧承認を無効化。停止不能時は隔離して成果物採用を禁止 |
| 予算と使用量 | 単位・取得元・観測遅延・上限の強制点・超過時手順を確定。未取得を0とせず、強制不能な停止を保証しない |
| データと監査 | Knowledge/Memory/成果物/ログ別にACL、保存先、保持期間、削除、redaction、バックアップ/復元後の扱いを確定 |
| 障害・設定復元 | 監視の担当者と介入期限、定義版のrollback、復元試験を用意。設定復元で稼働中実行の版を差し替えない |
| Channel／Optional Integration | Integration単位のenabled／disabled管理。disabled中は新規Requestを受け付けず正本データを消さない。Channel identityと和律 identityの対応付けとサーバー側認可。再有効化時はVersion・期限・冪等性を再検証。Integration費用をCoreの必須条件にしない（HR14） |

実行中・入力待ち・承認待ち・停止確認待ち・unknownの枠を、運用判断だけで空きに戻さない。手動申告やコピーは外部反映/終了の証拠ではない。予期せぬ子AIや制御迂回を検知した場合は新規起動を停止し、隔離・通知・採用判断の差戻しを行う。

保持期間等の具体値は未決であり、初期段階の「監査/SessionEventを自動削除しない」現状を実接続時の正式な保持方針と見なさない。公開配置・複数組織対応・本番利用には別途承認が必要。

## 6. Provider Readiness

更新日：2026-10-19。要件の正本は[要件定義書](requirements.md)。以下は接続の実装状態であり、公式資料の機能説明やライセンス保有を接続成功と同一視しない。初期runtimeはQ02で選定し、全提供元への同時接続はMVPに含めない。

| Provider | Mode | 能力 | 状態 |
|---|---|---|---|
| MockAdapter | mock | seed状態、質問/判断受付、Task開始、状態観測、モック終了根拠 | 実装済み。ローカル専用 |
| GitHub Copilot SDK | disabled | 未確認 | SDK版・セッション範囲・子エージェント抑制をPoCで確認するまで無効 |
| Devin | disabled | 未確認 | 公式API/ライセンス/承認・子セッション制御の契約試験前は無効 |
| Microsoft Foundry | disabled | 未確認 | API世代、承認フロー、長時間処理条件をPoCで確認するまで無効 |
| Microsoft 365 Copilot | disabled | 未確認 | Chat API preview、委任認証、ライセンスの判断前は無効 |
| Copilot Studio | disabled | 接続能力は未確認 | 環境・ライセンス利用可能との利用者申告あり。対象機能/APIの利用権・認証・外部制御・子AI抑制は未検証 |
| Genspark | manual | 手動返信案の保存・コピー記録・反映自己申告 | slot 5のデモ枠。API送信なし。自己申告は外部未確認と表示 |

公式SDKのメソッド名・能力・接続成功を推測していない。実接続、credential、外部課金、ネットワーク副作用は未実施。

Copilot Managed Runtime（CMR）は上表の対象外。DR-CMR-01によりStandard UI・必須Hosting Runtimeとして不採用とし、Identity・費用・DLP／ACP・利用条件・HR13／HR14適合を検証した場合のみOptional Integration候補として再評価する。

### 実行基盤の比較と採用条件

| 方式 | 比較対象 | 確認する責任とリスク | 現在の判断 |
|---|---|---|---|
| SDK/runtime再利用 | GitHub Copilot SDK等。特定SDKの採用は未決 | モデル/Tool反復、永続化、中断、sandbox、承認フックをどこまで再利用できるか。SDK版・認証・子AI抑制が必要 | 要件適合性を比較する候補。実装なし |
| ホスト型runtime接続 | Copilot Studio、Foundry等。能力別に比較 | 和律外で走るTool/子AIにも承認・枠・予算を強制できるか。状態・外部ID・終了証拠・照合APIが必要 | 接続契約未検証。実装なし |

StudioのGitHub Copilot harnessとGitHub Copilotサービス/SDKを同一視しない。Studioの作成UIでTools/Skills/Memoryが使えることは、和律から同じ操作をAPI経由で制御できる証拠ではない。停止不能・承認迂回・子AI抑制不能を通常メッセージ送信で代替しない。

### 能力証拠と契約試験

能力は`read_state`、`detect_question`、`send_instruction`、`answer_question`、`permission_decision`、`budget_limit`、`cancel`、`resume`、`child_suppression`を独立評価する。ハーネス用途では定義版の固定、Tool入出力/承認、コード・通信隔離、使用量、成果物、状態照合も評価する。実接続候補はいずれも現時点では`unverified`である。

- `supported`：採用版・環境で契約試験に合格し、仕様根拠と観測証拠がある。
- `conditional`：合格した能力に明示的な前提があり、前提をサーバー側で判定できる。不成立なら無効。
- `unverified`：資料または対象環境の試験が不足。呼び出しを無効にする。
- `unsupported`：非対応の根拠がある。未確認を非対応と断定しない。

候補を絞った後、能力ごとに次のレコードを作成する。空欄の能力を有効化してはならない。

| 記録項目 | 必要な内容 |
|---|---|
| 対象と責任 | Provider/runtime、接続先識別子（非秘密）、能力、HR/NFR/ATとの対応、調査/試験担当者 |
| 仕様根拠 | 公式URL、参照日、API世代、SDK固定版、GA/previewと許容判断 |
| 利用条件 | 認証方式・必要権限、機能別ライセンス、テナント/DLP条件、sandboxとデータ送出先 |
| 試験計画 | 入力、期待観測、拒否/期限切れ/停止/再起動/結果不明、子AI抑制の仕様根拠と強制設定 |
| 実行許可 | 人間の許可範囲、最大費用・時間、使用データ、実施環境、終了/後片付け条件 |
| 試験結果 | 実施日、実測、外部受理/処理/終了証跡、制約、状態とその条件、再検証契機 |

初期runtimeの採用判断は業務適合、安全制御、費用、運用負荷の比較後に人間が行う。実接続有効化はM3合格後。少数試験で子AIが出なかっただけでは抑制保証とせず、API/SDK更新・権限変更で能力を再検証する。

### 公開情報の確認記録

計画作成時の2026-10-19に次を照合した。2026-10-19の文書改訂では再取得・テナント試験は行っていない。

- [Harnesses in Copilot Studio](https://learn.microsoft.com/en-us/microsoft-copilot-studio/harnesses-overview)：harnessはモデル呼出しとツール実行を調整するruntime。StudioのGitHub Copilot harnessはGitHub Copilotサービスそのものではない。
- [Create a new agent](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/build-new-agent)：Instructions/Knowledge/Tools/Skills/Model/Memory/Connected agentsと試験・公開・監視。構築・試験・評価でもCopilot Creditsが発生しうる。
- [Agent BuilderとCopilot Studioの比較](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/copilot-studio-experience)：用途・公開範囲・ガバナンスの違い。Agent Builderを汎用実行基盤の代替と決めない。

## 7. 技術判断記録

> 注記（2026-11-26 再編）: 本節の判断本文中のファイル名・リンク先のみ四文書体系へ更新した。判断の内容・経緯は原文のままとする。

### 2026-10-03: ローカル専用モックを最初に作る

認証・ライセンス・API契約が未確認の提供元には接続しない。実Provider APIはすべて無効。画面のモック操作はAPI、PostgreSQL、Outbox Workerを経由し、Genspark相当の手動枠は保存/コピー/自己申告だけを扱う。

### 2026-10-03: Next.js App Router + PostgreSQL + pg

既存アプリがないためTypeScriptの単一Webアプリを選択。Prismaではなく`pg`と明示SQLを採用し、CHECK制約、部分ユニークインデックス、行ロック、advisory lockを直接テスト可能にする。DB migrationは小規模なversion表とSQLで管理し、ORMを追加しない。

### 2026-10-03: Next.js 16.3.8へ更新

初回固定版Next.js 15.5.9に監査指摘があり、15系の修正版でもPostCSS指摘が残った。npm auditが修正済みと示したNext.js 16.3.8へ移行。Node 24とReact 19.1の互換性を確認し、本番ビルドを実行した。

### 2026-10-03: Vitest 5.0.3へ更新

Vitest 3.2.4/3.2.7に既知のmockerパストラバーサル指摘が残り、修正版Vitest 5.0.3とNode 24の互換性を確認して更新。`npm audit`で全依存0件を確認。

### 未採用

Tailwind、Prisma、SSEの外部broker、実提供元SDK、Entra IDは初期段階では追加しない。SSEはDBイベントを通知し、スナップショット再取得で復元する。外部接続のライセンスや課金は発生させない。

### 2026-10-19: 汎用ハーネスを製品の方向性とする

状態：利用者確認済みの方向性。実装方式・要件ベースラインの承認は未了。

和律自体に汎用ハーネス機能を持たせる。初期用途は開発支援と承認付き業務フロー。Copilot Studioへ接続するだけの製品には限定しない。従来のMicrosoft 365 Copilot本体のPoC優先方針は見直し、最初のruntimeは業務適合と安全性から選ぶ。

理由：共通の枠・承認・成果物・監査を維持しつつ、実行基盤の差を能力別契約で吸収するため。5枠、1枠1未解放実行、終了根拠、人間承認、結果不明POSTの扱いは変更しない。

Copilot Studio環境とライセンスは利用可能との申告があるが、接続能力の確認とは別である。StudioのGitHub Copilot harnessをGitHub Copilotサービス/SDKと同一視せず、外部組込・全制御可能と仮定しない。

### 2026-10-19: 要件の正本と現状を分離する

状態：文書運用へ反映済み。

[要件定義書](requirements.md)を要件の正本とし、[基本設計書「現在の構成・目標構成」](#1-現在の構成ローカルモック)は現状/目標、[基本設計書「Provider Readiness」](#6-provider-readiness)は能力証拠、[開発進捗](development-progress.md)は実装/検証実績を管理する。要件や試験ケースの追加を実装・試験合格・接続許可として扱わない。

過去の検証結果は履歴として保持する。Chromium共有ライブラリ不足は過去のDev Containerでの記録であり、現在のmacOS環境で再現すると断定しない。

### 2026-10-19: 最小導入とruntime方式の選定方針

状態：提案。正本Q01〜05とR0の人間承認が必要。

- 推奨MVPはruntime1つ、承認付きTool1つ、代表開発フロー1つ。長期Memory、複数実Provider、自動委譲は後続候補。
- SDK/runtime再利用とホスト型接続を比較する。推論ループ、sandbox、コネクタの全面自作を既定にしない。
- 共通制御は和律、実際のモデル/Tool実行と隔離は選定方式で責任を明記する。制御不能な能力は有効化しない。
- Session/Runの分離、具体的業務操作、実認証、性能・費用・保持の値は未決。SQL migrationやSDK導入をこの文書で指示しない。
- M1合格→M2成果物/承認→M2-Hモックハーネス→M3承認済み契約試験→M4運用採用の順とする。実認証・隔離は実接続/実ツールの前に準備する。

選定結果は公式根拠・版・環境条件・検証結果・リスク受容・人間の承認を付けて本書へ追記する。課金PoCや本番公開は別承認とする。

### 2026-11-27: Copilot Managed RuntimeをStandard UIに採用しない（DR-CMR-01）

状態：要件定義書 v1.3 §1.9 のProduct Decision Recordとして承認待ち。判断の正本は要件側。

CMRを和律のStandard UIまたは必須Hosting Runtimeに採用せず、通常の `Standard UI → 和律 API` 経路へ介在させない。Local Runtime利用時にもUI／APIアクセスへ外部従量課金が波及し、高頻度利用・Cost independence・Runtime選択の自由を損なう構成を避けるため。将来Microsoft 365固有Channelの必要が生じ、Identity・費用・DLP／ACP・利用条件・HR13／HR14適合を検証した場合にのみOptional Integration候補として再評価する。再評価契機は料金モデル・Hosting境界・顧客価値・契約条件の変化。

### 2026-11-27: コンテナ運用を基本とし、ステージング／本番はAzure・AWS PaaSを活用（DR-DEPLOY-01）

状態：ユーザー（Takashi Inaba／PO・CEO）決定として受領 2026-11-27。

実行基盤はコンテナ化し、特定クラウドに依存しないアーキテクチャとする。開発・動作確認は Docker Compose（ローカル）で本番環境構築のフェーズまで実施し、ステージング・本番運用では Azure・AWS の PaaS も活用する。具体的な PaaS 選択・IaC・シークレット管理・監視は本番環境構築フェーズ（G4 関連。フェーズ追加は CTO 承認）前に個別決定する。接続・課金・本番公開は別途承認という既存方針、および Q04（社内単一組織限定・ゼロトラスト意識）は不変。詳細は §5「デプロイ方針」に記録。

> 後続（2026-12-18・原文は変更しない）: 「IaC」は本項の未決定事項から**要件化済み**。環境を IaC で構築する要件は[要件定義書](requirements.md) §1.6 に追加し、実装方式の提案は §5「IaC による環境構築」と §7 の 2026-12-18 項に記録した（集約 Issue #154）。クラウド採用・ツール選定・実適用は未承認。

### 2026-11-27: ワーカー強制停止の障害注入検証と lease/fencing 要否判断（Issue #11・AT07系）

状態：エージェント実行による検証記録＋CTO模擬協議に基づく判断提案。**人間（意思決定者）の承認前のため DR 番号は付与しない。**

検証は `scripts/fault-injection-check.ts`（`npm run test:fault`。CI 常設）で実過程を実施し、PR #35 で main に統合（CI 通過・マージ 105a427）。ワーカーの処理は「outbox claim（`FOR UPDATE OF o SKIP LOCKED`）→ 結果適用 → outbox 完了」を単一トランザクションで完結させる構造で、テスト用の強制停止フック（env 未設定時は完全 no-op）で SIGKILL を再現した。

1. **claim 直後（結果適用前）の SIGKILL**：トランザクション全面ロールバック。outbox は `pending`・`attempts=0` のまま（自動再送なし）、予約は維持され、セッション状態・イベント・監査は書き込まれない。再起動後のワーカーが同一コマンドを処理し exactly-once（`attempts=1`・監査 1 件）。
2. **Tool 副作用適用後・commit 前の SIGKILL**：`mock_tickets` 更新・適用履歴・承認消費・`tool_calls` 状態がすべてロールバック（二重適用なし）。再処理後は succeeded・適用 1 件・承認消費 1 件。
3. **二重ワーカー同時起動**：行ロック（SKIP LOCKED）とセッション別 `pg_advisory_xact_lock` により全コマンド `attempts=1`・監査 1 件。同一セッションへの同時処理も発生しない。

**判断提案（CTO 模擬協議）：現行モック構成では lease／fencing トークンは追加不要。** 根拠は (1) 副作用が単一トランザクションで原子性を持つためクラッシュ＝完全ロールバックで二重適用が起こり得ない、(2) 予約解放は終了根拠（`released_at`）の記録と連動し、kill 後も予約が維持されて枠の二重割当がない、(3) reprocess は pending 行の再 claim のみで、`Idempotency-Key`・`commands` 状態・セッション別ロックが二重作用を防ぐ。

**残るギャップ（実 runtime 接続前に別途必要）：** 実行が長時間化し外部系への非トランザクショナルな副作用を伴う場合（AT07 の実 runtime 系・AT28 後続）、トランザクションロールバックでは外部作用を消せないため、実行レベルの lease（実行中クレームの期限付き化・奪取）と fencing token（遅延着信の拒否）が必要になる。これは PH9／PH10（実 runtime 接続・契約試験）の設計課題として Issue 化し、G3 の障害注入試験計画に含める。なおハング（kill ではなくクラッシュしない停止）はロック保持のまま他ワーカーを待つ挙動で、現行は可用性の制限事項。lease 導入はこのケースも同時に解消する。→ 2026-12-01 の項で訂正（ハングは可用性の問題であり、lease では解消しない）。

### 2026-11-27: PH8 利用量台帳と稼働時間上限の強制点設計（Issue #12・P13・AT33）

状態：エージェント実行による検証記録＋CTO・Product Manager・Project Manager 模擬協議に基づく設計。**上限値は暫定で人間（意思決定者）承認前**（2026-12-11 baseline 確定まで DR 番号は付与しない）。

**台帳モデル。** 新テーブル `usage_records` は追記専用のファクト台帳（更新・削除なし）。記録する指標は harness から観測可能な 3  types のみ: `tool_call_proposed`（API 側・Tool 提案時に計測）、`intervention`（ワーカー側・人間の回答／判断が解決した時に待機秒数を evidence に記録し、`interaction_requests.resolved_at` も併記）、`active_seconds`（ワーカー側・セッション完了時に経過秒数を計測）。**token・費用は構造的に未取得**（MockAdapter の usage 能力が unsupported のため推定値を作らない）。API では常に `null` ＋ `status: unmeasured` とし、0 にしない（HR14-05）。

**時間上限の強制点は二層（CTO 模擬協議）。** (1) **claim 側除外**: ワーカーの outbox claim で、上限超過セッション（経過 ≥ `max_active_minutes`・猶予窓なし）は判断系コマンド（`permission_decision`／`budget_decision`）以外の claim をスキップし、自動進行を止める。判断系を常に通過させるのは、人間が「延長」か「停止」を選べなくなるデッドロックを避けるため。(2) **警告 interaction**: ワーカー毎ループで `enforceUsageLimits()` が超過セッションを検知し、budget 型の警告 interaction（`request-usage-limit-*`・有効期限 1 日）を作成、セッションを `waiting_approval` にし `session_events.limit_reached` と監査 `usage_limit_exceeded` を記録する。既に未解決の警告がある場合は重複作成しない。

**判断セマンティクス。** 「15分延長して継続」→ `limit_extension_until = NOW() + 15分` の**時間制限付き猶予窓**を与えて自動進行を再開（窓を過ぎれば再警告。無制限の延長ではない）。「上限を維持して停止」→ 既存 deny 経路で `blocked`。

**上限値（暫定・PM 模擬一任）。** `agent_definition_versions.max_active_minutes`（0 は無制限、CHECK 0〜1440）。engineer v1 = **15 分**、猶予窓 = **15 分**。いずれも 2026-12-11 baseline で正式確定するまでの暫定値（P13・Q05 と同一路線。正式値は人間承認で差し替え）。※本暫定上限値は 2026-11-30 項の承認値へ差し替え済み。

**検証。** `scripts/usage-check.ts`（`npm run test:usage`。CI 常設）で台帳計測・判断保留中の自動進行停止・判断系の通過・猶予窓後の再開・deny による停止・AT33 結果指標（token/費用 null）まで実過程で検証。詳細は進捗書 PH8 節。

### 2026-11-27: PH9 子エージェント検知・隔離の契約設計（Issue #8・AT13・P02 契約試験基準）

状態：モックランタイムでの検証記録＋CTO・Product Manager・Project Manager 模擬協議に基づく設計。**検知方式の選択は人間（意思決定者）承認前**（実 runtime 接続前の暫定契約として DR 番号は付与しない）。

**検知方式は「Adapter 申告フック」（CTO 模擬協議）。** 実行監視（プロセスツリー走査等）はモック環境では観測対象が無く、実 runtime でも OS レベル監視は環境依存で契約試験が成立しないため却下。**Adapter が子発生を `POST /sessions/{id}/child-agents` に申告することを検知の正本**とする。契約の強制力はプロバイダ能力表の `child_agents` ゲートに依存する（申告能力 `supported` の provider のみ受付）。実行監視による監査（申告漏れの探知）は実 runtime 領域として Issue #36 に引き継ぐ。隔離単位は Q03 裁定どおり **Session**。

**抑制根拠は 2 種。** (1) **定義ホワイトリスト**: `agent_definition_versions.allowed_child_agents`（TEXT[]）に含まれる `child_kind` は根拠あり＝`detected` 記録のみで継続（basis は `definition:<定義版ID>`、監査 `child_agent_detected`）。(2) **都度人間判断**: 根拠なしの子は即 `isolated` とし、permission 型 interaction（`request-child-*`）を立てる（監査 `child_agent_isolation`）。allow は当該イベントのみの根拠（basis=`decision:<判断ID>`）とし、**ホワイトリスト化はしない**（恒久許可は定義改訂でのみ可能）。

**AT13「予期せぬ子の発生は隔離と新規起動停止」の実装。** 判断未完了（`isolated` 対応の interaction が open/responding）中にさらなる子発生報告があれば、`refused_while_isolated` を記録し 409（`isolationInteractionId` 同梱）で拒否し新規の子発生を止める。deny は既存 deny 経路でセッションを `blocked` とし自動進行を停止（隔離維持）。allow は当該報告のみ human_allowed にし自動進行を再開。判断の適用はワーカーが interaction コマンド解決時に `child_agent_events` を更新し `child_agent_decision` イベント＋監査を残す。同一 `child_ref` の再報告は事実を作り直さず同一レコードを返す（申告の冪等性）。

**能力表の実値更新と契約試験合格基準（P02 入口）。** mock の `child_agents` を `unsupported`→`supported` に更新（根拠: 本契約試験の自動実行）。**合格基準＝①能力表が全 provider×全能力で欠損なく定義されていること、②`supported` は契約試験済みのセルのみ（現行 `supported` は mock の 8 能力中 7 項目のみ。usage は未計測のため HR14-05 により unsupported 維持）、③`scripts/contract-check.ts`（CI 常設）の全シナリオ緑**。これ以外の provider は `supported` を持たないことを試験で強制する。基準確定は模擬協議の提案であり**人間承認前**。

**検証。** `scripts/contract-check.ts`（`npm run test:contract`。CI 常設）で能力表の completeness／ゲート、ホワイトリスト=検知継続、根拠なし=隔離＋人間判断＋判断中の新規子拒否（409）、allow の都度根拠、deny の隔離維持とセッション停止、能力ゲート（非 supported provider の報告 409）、complete／枠解放後の報告拒否まで実過程で検証。詳細は進捗書 PH9 節。

### 2026-11-27（PH10 準備）: キルスイッチと G3 証拠台帳。実環境ゲートは #40 で人間承認待ち

**キルスイッチ（G3 rollback／kill switch のモック側実装）。** 環境変数 `AGENTSTACK_KILL_SWITCH=1|true` で**自動進行のみ**を止める（PH8 使用量上限と同じ二層哲学。CTO 模擬協議: 人間承認・回答 API を止めると止血自体の事後処理ができなくなる）。発動中はワーカーの claim を停止（`processOne` 入口でも防御的に false）、タスク起動 API は 503、保留中の commands/outbox は無傷で保持され解除後に自動再処理。ヘルスエンドポイントに `killSwitch`／`running: claiming_halted` を公開。検証は `scripts/kill-switch-check.ts`（`npm run test:kill`・CI 常設）。手順書は [runbook-rollback.md](runbook-rollback.md)。

**G3 証拠台帳。** [g3-evidence.md](g3-evidence.md) に G3 出口項目（対象版契約試験・障害注入・Limited preview・rollback／kill switch）のモック証拠と**実環境未実施項目**を仕分け。モックの緑は実環境出口条件の代替ではないことを明記。PH10/M3 実環境ゲートは入口条件（実ランタイム最終承認・接続範囲・認証情報・M2-H 確認・Limited preview 計画承認）の人間承認・人間作業が必要なため **Issue #40** に起案して保留。Issue #25 は `changes_requested` の DDL・UI・API・テスト統一済みと確認しクローズ（2026-11-27）。

### 2026-11-30: P13 承認判断（PO）: 稼働時間上限の環境×作業種別マトリクス、Tool 呼出し回数上限 5、クラウド月次予算（Issue #68・#69）

状態：本承認は**人間の承認者（PO）本人が開発セッションで提示した承認であり、エージェントの模擬協議ではない**。それまでの暫定値（engineer 15分・猶予15分・PM 模擬一任）に代わる判断値が確定し、実装と稼働条件実測は Issue #68（稼働時間上限・Tool 呼出し回数）・#69（クラウド月次予算と管理者設定画面）で実施する。

**承認された稼働時間上限（暫定 15分を差し替え）。** LLM 実行環境×作業種別の条件付きとする：

| LLM 実行環境 | 作業種別 | 稼働上限 |
|---|---|---|
| オンプレ/ローカル LLM | コード開発 | **8 時間（480 分）** |
| オンプレ/ローカル LLM | コード開発以外 | **4 時間（240 分）** |
| クラウド LLM（Foundry 等） | コード開発 | **60 分** |
| クラウド LLM（Foundry 等） | コード開発以外 | **30 分** |

PO 承認原文の要約は「ローカル LLM 使用中 4 時間／クラウド 30 分／コード開発作業 60 分」であり、ローカル LLM×コード開発の組合せは同日の追加確認で **8 時間** と確定した（#68 に原文・確認経過を記載）。猶予窓は現行 15 分のまま（承認での変更要請なし）。二層強制（claim 側除外＋警告 interaction。同 2026-11-27 項）はそのまま適用する。参考案：クラウド 30 分・Tool 5 回の組合せで運用が枯れる場合は、値の再承認ではなく Task 分割等の運用条件で吸収することを想定する（12-11 実測実施時に、進捗書の次回弾実測記録へ判定材料として併記する）。

**Tool 呼出し回数上限：engineer v1 3 → 5。** 強制点は Control Plane 側の `tool_call_proposed` 計測であり LLM 実行環境（GPU/CPU）に依存しないことを確認済み（PO 承認の条件充足）。新定義版で適用する。

**費用上限。** オンプレ/ローカル LLM では **設けない**（2026-11-28 決定の再確認。ユーザーの使用時間のみ記録＝現行台帳で充足）。クラウド LLM では **月次予算の既定値 100,000 円／ワークスペース（集計窓は UTC 暦月）**、管理者が設定画面で変更可能（管理者ロールの定義は別途検討＝`docs/ph7-acl-retention-proposal.md` §3 項目2 の判断欄記入待ちと関連）。前提として費用計測（プロバイダ単価源）の実装を要し、未取得を 0 にしない規則（HR14-05）は不変。

**2026-12-11 baseline 方式の変更（PO 確認）。** 値の確定手順としての baseline 判定は実施せず、**実装後の稼働条件実測検証**へ変更する。PH8 出口条件「暫定値の人間承認値への置換」は、承認値の実装（#68）完了と 2026-12-11 の実測通過をもって充足扱いとし、それまで PH8 完了扱い保留を継続する（費用上限側の実装（#69）は PH8 割当の後続対応であり、PH8 完了扱い保留の解消条件に含めない。費用に暫定値は無く元来「継続棚上げ」だったため）。Q05 の「baseline 窓終了 2026-12-11 に実測で最終化、±20% 超乖離なら再承認」は本上限値の最終化手順としては適用しない（承認値そのものが最終値。AT33 指標の母数・測定窓は従来どおり）。

**実装反映（2026-11-30・#68 実装部）。** マトリクスは新表 `usage_limit_policies`（migration 008・環境×作業種別を主キーとし人間承認値を seed）で保持する。環境判定は `agent_slots.runtime_environment`（`on_prem`/`cloud`・既定 `on_prem`。プロバイダ名の文字列マッチは使わない）、作業種別は `agent_definition_versions.work_type`（`code_development`/`non_code_development`・既定 `code_development`）で持つ。現行 seed 定義では作業種別は engineer のみ `code_development`、それ以外の role（reviewer/pdm/pm/executive）は `non_code_development` とする（実装側の判断。API 経由の新定義版でも契約が role から既定を導出するため、明示的に指定しない限り同じ規則が適用される。新 role 追加・明示的な逸脱時は承認要）。実効上限は **定義 `max_active_minutes`=0 ならマトリクス値、>0 なら LEAST(定義値, マトリクス値)**（定義レベルの値は「より厳しい追加上限」としてだけ機能する。無制限を意味する 0 と厳しさの優先順位を混同しない）。マトリクス行が欠落した場合は定義の明示上限（>0）をフォールバックに使う（fail-safe。無制限にせず、定義・マトリクスともに未定義のときのみ無制限扱い）。強制は二層のまま（worker の claim 側除外条件と `enforceUsageLimits` の警告 interaction が同一のマトリクス式を用いる。警告文言・監査イベントに環境/作業種別と実効値を記録）。Tool 呼出し回数 5 は新定義版 **engineer v2**（seed・active 化、v1 は retired）で適用し、稼働中セッションの定義ピンは変わらない（`tool-calls` API の強制ロジック自体は不変）。猶予窓 15 分は不変。usage API の overLimit 集計と policy 文言はマトリクス基準へ更新済み。残りは **2026-12-11 の稼働条件実測**（通過をもって PH8 完了扱い保留解消の材料）。費用上限・設定画面は #69 で未実装のまま（オンプレは費用上限なし＝使用時間記録のみ＝現行台帳で充足）。→ **2026-12-17 事実訂正（#118。設計内容の変更ではない。実装状況の記述のみ更新）**: 費用上限・設定画面は **#69 で実装済み**——migration 015（`admin_settings` のキー `budget.cloud_monthly_limit_jpy`・既定 100,000 円・上限 1 億円・`/^\d+$/` の厳格検証）、UTC 暦月の `usage_records`（`metric='cost_jpy'`）集計、approver ロール限定の `GET/PUT/DELETE /api/v1/admin/settings/budget`、管理画面の予算パネル、`npm run test:usage` による検証。usage API の policy 文言（旧「#69 で未実装」）もこれに合わせて更新済み。同項の「管理者ロールの定義は別途検討」は [rc-checklist-g4.md](rc-checklist-g4.md) §4 で **approver 権限**として明文化済み（2026-12-07）。

### 2026-12-01: 実行レベル lease／fencing 設計（Issue #36・PH9/PH10・G3）

状態：**PO エージェント決定（模擬協議。専門家 4 エージェントの立場書と交叉レビューに基づく。人間（意思決定者）の承認前であるため DR 番号は付与しない）**。U1〜U3 の 3 件は**暫定（ユーザー確認待ち）— PO 推奨を適用**。Issue #36 の出口条件が求める設計の意思決定者承認は未了（PO 推奨では U1〜U3 のユーザー確認と意思決定者承認は併せて実施してよい）。設計の全文は [ph9-execution-lease-fencing-design.md](ph9-execution-lease-fencing-design.md)。→ **2026-12-03 更新**: 意思決定者承認完了（PO。Issue #36 の承認記録コメント 2026-12-03T04:17:24Z に転記記録）。上記「人間承認前・DR 番号未付与」および「意思決定者承認は未了」の状態は解消。既存 DR 命名規約に従い **DR-LEASE-01** を付与。U1〜U3 は同承認により PO 推奨（B/A/A）を暫定追随適用（確認完了は未了で、Limited preview 入口で必須）。Tier0 実装は PR #82 squash（`f612434`・2026-12-03T04:22:59Z）で main 反映済み。Tier1〜2 は承認後の実装継続事項。Issue #36 は 2026-12-03T04:24:14Z にクローズ。→ **2026-12-03 再更新**: U1〜U3 のユーザー確認完了（PO が B/A/A を確定。Issue #36 の承認記録コメント 2026-12-03T08:20:09Z に転記記録）。上記「確認完了は未了」の状態は解消。

**保証の境界。** DB 台帳は exactly-once、外部作用は at-least-once に冪等キーと `in_doubt` の照合を組み合わせる。外部系に対する exactly-once は主張しない。

**fence。** `strata_turns` に `lease_epoch`（DB で採番。claim／reclaim／retry／abandon／resume のたびに +1）、`heartbeat_at`、`lease_until`、`attempt_deadline`、`effect_class` を加える。commit／settle／failTurn／Tool 提案の書き込みは、advisory lock の下で `state='in_progress' AND lease_epoch=$e AND lease_until > clock_timestamp()` の行を `FOR UPDATE` で取れた場合に限り行う。過期判定は DB 時計だけで行う（二重時計の修正が前提）。`claim_token` は監査用の識別子として残す。

**reclaim 方針。** U1=B 暫定＝read クラスの自動 reclaim（設定 `AGENTSTACK_STRATA_AUTO_RECLAIM` で切り替え、既定 `off`。CX-09 と G3 実環境の reclaim 訓練に合格するまでは ON にしない）。external_write の過期→`in_doubt`＋alarm→人間が ops コマンドで abandon／resume／retry を決める手順、reclaim の turn 2 回・session 4 回の上限、slot の breaker は、U1 の回答にかかわらず PO エージェント決定（人間承認前）で固定する。

**外部作用の台帳。** 新表 `effect_intents`（PK は `tool_call_id`。`idempotency_key = tool_call_id` で、epoch は鍵に含めない）と `execution_attempts`（試行ごとの台帳。未課金の使用量を突合する）を追加する。`executions` 表の案は撤回した。live を許可するのは、冪等キーまたは状態照会 API を契約で実証した Tool だけとする（U2=A 暫定）。

**outbox は lease 化しない（全会一致）。** ハングへの対処は、DB の timeout 群（statement／lock／idle-in-transaction）と 2 層の watchdog で行う。「ハングした worker は可用性の停止である」ことを残余リスクとして明記し、復旧 SLO は設けない（U3=A 暫定）。

**PH9 入口条件（正は ph9 文書 §11 のチェックリスト。本項はその要約）。** ここでいう PH9 入口とは Strata worker による live turn の常用実行の入口であり、指示書の PH9 状態「実装・検証完了（完了扱い保留）」とは別概念で、指示書 Q02 系の「入口」概念とも同じではない。既存の一発 probe（2026-11-28）や #40 の実環境 drill は本チェックリストの対象外。本入口条件を指示書のゲート条件へ反映するか否かは CTO 承認事項で未実施。**次がすべて満たされていること（試験は main で緑）。**
- B1 二重時計の修正（FI-C01／C01b）
- B2 commit／settle／failTurn の fence を epoch ＋ lease 有効性へ置換（FI-E01）
- B4 `maxTurns` 迂回の修正（FI-E02a。in_doubt と breaker を含む FI-E02b は Tier1）
- B5 テストフックとフォールト注入の非 live への gate 化（FI-G01）
- B8 worker DB プールへの timeout 設定（FI-T01。migration 用接続は対象外）
- B6 P12 実装 Issue の起票
- migration 010 の Tier0 部分と設定境界の単体テスト、FI-L09／L10（→ 2026-12-03 注記: 実装 migration は `011_execution_lease.sql`／`012_execution_lease_owner.sql`＝第23弾。010 は #61 が先使用）
- U1〜U3 のユーザー確認状況の記録（PH9 入口は暫定値で可。Limited preview の入口では確認完了が必須）（→ 2026-12-03 確認完了。B/A/A 確定）
- Issue #36 設計の意思決定者承認（U1〜U3 を暫定値のまま入口に進む可否を含む。承認前に live turn の常用実行はしない）（→ 2026-12-03 承認完了＝DR-LEASE-01。当時は U1〜U3 は確認未了で Limited preview 入口で必須→同日のちに確認完了・B/A/A 確定）

Limited preview の入口は、Tier1 の全緑、runbook 反映、ops コマンドの実装に加えて **U1〜U3 のユーザー確認完了**を条件とする（暫定値のまま preview に進まない）。

試験は QA の drill 23 本（数え方と ID の一覧は ph9 文書 §12。個別 ID では 28）と契約試験 CX 9 本を Tier 0〜3 に配置し、新しい check script を 2 本追加する。モックが緑であることは G3 の証拠にならない。

**別 Issue に切り出すもの。** P12 の 4 時間化と設定可能化（コードは 1 時間固定）、および revoked（#61）を外部 Tool live のゲートにすることは、別 Issue とする。また、2026-11-27（Issue #11）の項にある「lease 導入はこのケースも同時に解消する」は誤りである。worker のハングは可用性の問題であり、lease では解消しない。本項をもってこの記述を訂正し、該当文の末尾に訂正の注記を付けた（別 Issue にはしない）。

### 2026-12-05: Strata Azure エンドポイント認証方式 決定①（Cloudflare Access サービス トークン対応）（Issue #40）

状態：**PO 決定（2026-12-05・Issue #40 の決定記録コメント）**。実装は PR #89（squash `e6bcd62`・2026-12-05T04:13:16Z マージ）で main 反映済み。実施の経緯記録は進捗書第27弾が正本で、本項は基本設計書の技術決定記録の追随。

**背景。** Issue #40（PH10/M3 実ランタイムゲート）の実環境実施について PO がエンドポイント 2 件を提供した: ローカル ネットワーク用 `http://tinaba3:8080`（OpenAI 互換 `/v1`・API キー付きで疎通確認済み・契約プローブ PASS=7／FAIL=0／SKIPPED=1）と Azure 展開用 `https://llm-harumi-01l.globaldtsols.com/`（Cloudflare Access 背後・未認証時は Access ログインへ 302 リダイレクト）。Azure エンドポイントの認証方式について PO が決定①「strata-client に Cloudflare Access サービス トークン対応（`CF-Access-Client-Id`／`CF-Access-Client-Secret` ヘッダー）を追加する」を採択。決定②「Access ポリシー／WAF 側の回避構成」は非採択（回避は防衛層を剥がし、バイパス条件の誤設定で `/v1` が素通りするリスクがあるため）。

**採用方式の設計。**
- サービス トークンは Cloudflare Access の公式なマシン間認証で、エッジ検証により fail-closed。失効・ローテーションを Access 側で一元管理できる。
- クライアントは 2 ヘッダーが両方設定された場合のみ送信する。片方のみの設定はリクエスト送信前に拒否する（fail-closed・ワーカー起動時検証と送信前検証の二箇所）。シークレットは例外・ログにも出さない。
- トークン失効は `provider_network_error` として分類される（ネットワーク障害との判別不能）。失効の切り分け手順とローテーションの operator 手順（5 段階）は [runbook-rollback.md](runbook-rollback.md) に記載。

**残る人間・環境作業（エージェントは代行しない）。** Cloudflare サービス トークンの発行、`.env.local` への `AGENTSTACK_STRATA_ACCESS_CLIENT_ID`／`_SECRET` 設定、Azure エンドポイントの疎通確認と `npm run test:contract:strata` の Azure 向け実施・記録（g3-evidence）は PO 側作業として未了。（→ 2026-12-27 更新: Cloudflare Access サービス トークン対応は撤去済み。本項は歴史的記録として残す。公開エンドポイントは API キーのみで認証する。）（→ 2026-12-05 注記: エンドポイント設定は管理画面方式へ移行。次項の #94 実装を参照。）

### 2026-12-05: 管理画面からの Strata エンドポイント設定（DB 設定・Issue #94）

状態：**PO 開発指示済み（2026-12-05）→ 実装マージ済み（PR #97・squash `61cbe9d`・2026-12-05T09:05:50Z マージ）**。管理者＝approver ロール保持者がダッシュボードの「管理」メニューから操作する。

**構成。**
- 設定値は新テーブル `admin_settings`（migration 013・setting_key/value のキーバリュー）へ永続化する。秘密値の DB 平文保持は 2026-11-28 の技術判断の射程に含め、Key Vault 等による保管強化は後続課題（→ 2026-12-06 PO 決定でシークレット管理 PaaS への移行へ更新・本章同日項参照）。
- API は `/api/v1/admin/settings/strata` の GET／PUT／DELETE（approver 限定・advisory lock・監査ログ付き）。秘密値はレスポンス・監査ログ・画面へ出さず、設定済みフラグと出所（env/DB）のみを返す。DELETE は `strata.*` キーのみを削除する。
- Strata ワーカーは起動時に DB 設定を読み、env をキー単位で上書きする（未設定キーは従来どおり env のみ。Access トークンの片方設定は fail-closed 維持）。反映はワーカー次回起動時。
- タイムアウトの保存時は、現行環境のアテンプト期限から算出した §8-4（ph9 設計書）上限で検証し、上限超過は 422 で拒否する。DB 由来の値はワーカー起動時に厳格検証し、破損行は fail-fast する。
- レビューゲートは 2 ラウンド（escalation-engineer が §8-4 上限検証の MAJOR を指摘 → 修正後 5 担当全員 APPROVE）。

### 2026-12-06: Issue #48 IdP グループ→ロール→LLM 利用許可マッピング設計 Phase 1 確定（PO 承認）

状態：**PO 承認済み（設計 v0: 2026-12-06・承認記録は Issue #48 の承認記録コメント 7453051866）→ 実装完了・main 反映済み（PR #105・squash `dd291c0`・2026-12-06T09:22:15Z マージ）→ ロール×provider 許可マトリクス PO 承認済み（承認記録は Issue #48 のクローズ前コメント 7455405312）→ Issue #48 クローズ済み**。migration 016（`idp_group_mappings`・`role_provider_allowlist`・`role_permission_snapshots`・seed）、OIDC 認証（discovery/JWKS・PKCE S256・groups claim、有効化は `AGENTSTACK_OIDC_ISSUER`＋`AGENTSTACK_OIDC_CLIENT_ID`）、管理者向けマッピング／許可リスト API（変更は監査）、Task 起動時の fail-closed 検証（拒否は `llm_permission_denied` 監査・許可は起動時点スナップショットを監査）と E2E（テスト用 fake IdP）／契約試験セルを実装。確定版の要約は本节、IdP（Entra ID）側の設定手順は [runbook-idp-setup.md](runbook-idp-setup.md) が正本。**フォローアップ（#106・2026-12-06 PO 決定）**: ローカル管理者ログインは「暫定管理者ログイン（過渡措置）」から正式な緊急ログイン（break-glass）へ位置付け直し——`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` フラグ（既定 off・fail-closed）で制御し、平常時は無効、IdP 障害時などの緊急時のみ有効化する。

**背景。** 2026-11-27 に方式 (a)「Entra ID を OIDC ゲートウェイとする構成」が PO 承認済み（上流 SAML IdP → Entra ID フェデレーション → 和律は OIDC・groups claim）。2026-12-03 に PO が初期設計を最上位ロール 1 つのみと決定（コメント 7376348765）。2026-12-06 に PO が設計提案 v0 を承認し、Phase 1 の設計を確定した。

**確定した設計（Phase 1）。**
- **スコープ**: ロールは最上位ロール 1 つ（仮称 `admin`）のみ。一般ロール・provider 別・モデル粒度の細分は Phase 2（着手時期は別枠で調整）。
- **マッピング台帳**: Entra OIDC のグループ claim → 和律ロール（初期は対象グループ 1 対 1）。ユーザー→グループ割当は IdP 側、グループ→ロールは和律側。マッピングの追加・変更・削除は監査イベント化（前後値・操作者・日時）。
- **ロール→LLM 許可**: `RoleProviderAllowlist`（ロール × provider の allow-list）。**未設定は拒否（fail-closed・Q04 ゼロトラスト）**。初期データは mock／Strata の許可行を明示登録。
- **実行時**: provider 起動前に claim → ロール → 許可行の順で検証。拒否時は実行せず `llm_permission_denied`（新設監査イベント）を記録（actorId・provider・reason・traceId・roleSnapshotId）。
- **PH7 ACL との統合**: 新 Permission（仮称 `llm:use`）を既存 Permission 体系へ追加。既存の ProviderAccess ポリシーの意味は変更しない。**Phase 1 では未実装**（現状はセッションロールと台帳の突合のみ。Permission 体系への統合は PH7 ACL 実装時に追随）。
- **スナップショット整合**: タスク起動時にロール／provider 許可の version・digest を記録。実行中のマッピング変更は次起動から反映。
- **出口条件**: 許可 group のログイン→UC 実行成功／非許可 group・claim なしの拒否／許可行なし provider の拒否の E2E＋監査確認、権限なし provider 起動拒否の契約試験セル（#40 PASS⑤ 拡張）、ロール×provider 許可マトリクスの PO 人間承認。— すべて完了済み（E2E・契約試験は PR #105 で実施、マトリクスは 2026-12-06 PO 承認済み・承認記録コメント 7455405312）。

**依頼人が供給した設定情報（2026-12-06）:** 対象セキュリティグループ `RMG_Waritsu_admin`、識別子は UPN（依頼人指定）、Limited preview の期間は「当分の間」（終了日未定・決定時は別途更新）。IdP 設定詳細手順は別文書化（PO 指示）→ [runbook-idp-setup.md](runbook-idp-setup.md)。

### 2026-12-06: 認証ハードニング方針 決定（Issue #85）と秘密値の保管先 決定（Issue #94）（PO 判断）

状態：**PO 判断済み（2026-12-06・記録は Issue #85 のコメント 7453916312 と Issue #94 のコメント 7453917451 に原文転記済み）**。実装はいずれも未着手。（→ 2026-12-06 更新: #94 は Azure Key Vault 対応の実装が PO 指示済み・本章次項参照。#85 は未着手のまま。）（→ 2026-12-07 更新: **#85 は実装完了（PR 待ち・レビューゲート実施中）**。以下「認証ハードニング（#85…）」の各項目を実装反映——セッション即時失効は `auth_sessions` レジストリ＋`src/proxy.ts` の集中検証＋管理画面 SessionsPanel（approver のみ・監査付き）、自動ログアウトは AuthGate の 60 秒ポーリング、MFA は TOTP 必須（`AGENTSTACK_ADMIN_TOTP_SECRET` 未設定時 503・fail-closed）。パスワードローテーションは不採用のまま。kill switch・admin token 失効との連動は補完関係——kill switch（runbook-rollback.md §1）は新規タスク起動を停止し、「全失効 API＋シークレットローテーション」（runbook-idp-setup.md §3）はログイン済みセッションを追い出す。PH・ゲート割当は未定（CTO 承認制）。設計詳細は Issue #85 アーティファクト「Auth Hardening Design 85」。）

**認証ハードニング（#85・README「制約と既知の問題」の認証穴 4 項目）。**
- パスワードローテーション: **不採用**。
- セッション即時失効: **採用**。ログイン中の端末・セッションを確認する画面を新設し、画面上で選択したセッションを即時失効する方式。kill switch・admin token 失効との連動の扱いは設計で確定する（未定）。
- 有効期限切れ時の自動ログアウト: **採用**。
- MFA: **採用**（カスタム認証のユーザーは MFA 必須）。
- 導入項目の PH・ゲート割当は未定。設計・実装計画で提案のうえ CTO 承認制で確定する。実装完了まで各項目は残存リスクとして #40 の実施後残存リスク承認（CEO）一覧に残る。

**秘密値の保管先（#94・Strata endpoint の秘密値）。**
- 現行実装（`admin_settings` への DB 平文保持・migration 013・2026-11-28 技術判断の射程）は**見直し対象**。PO 判断により秘密値は DB ではなく機微情報を取り扱うシークレット管理 PaaS（Azure Key Vault / AWS Secrets Manager 等）へ保管する。ローカル開発環境（Compose）では DB 格納でもよい。
- 採用 PaaS はデプロイ先（DR-DEPLOY-01・Azure 想定）を踏まえて設計で確定する（CTO 承認制）。移行完了まで本番投入の秘密値を DB に平文保存しない方針を設計上の前提とする。
- タイムアウト制約（§8-4）と秘密値の保存後非再表示仕様は PO 承認済み（変更不要）。
- → **Azure Key Vault 対応の実装は 2026-12-06 に PO が計画・着手を指示（本章同日「秘密値バックエンド」項参照）**。

### 2026-12-06: 秘密値バックエンド Azure Key Vault 対応 実装（Issue #94 フェーズ2）

状態：**PO 実装指示済み（2026-12-06・「Azure Key Vault 対応の実装を計画し、着手してください」）→ 実装完了・レビューゲート 6 担当 APPROVE・PR #109（squash マージは依頼者指示後）**。同日項の PO 決定（秘密値はシークレット管理 PaaS 保管・まず Azure Key Vault 対応・ローカル Compose は DB 格納可）に基づく。AWS Secrets Manager 等の他 PaaS 対応は後続計画（未着手）。

**設計（実装と一致）。**
- 秘密値の保管先を環境変数 `AGENTSTACK_SECRET_BACKEND` で選択する（`db` が既定＝従来動作・ローカル Compose 開発向け／`azure-keyvault`）。未知の値は起動・保存ともに fail-fast。
- `azure-keyvault` モードでは秘密値本体を DB に保存しない（PO 決定）。DB（`admin_settings` の新キー `strata.api_key_secret_ref`）または env（`AGENTSTACK_STRATA_API_KEY_SECRET_REF`）には **Key Vault シークレット名（参照）のみ**を保存する。Strata ワーカー起動時にシークレット名で Key Vault から取得する（反映は driver 再起動時・従来と同じ）。
- **fail-closed 方針**: `azure-keyvault` モードでは (1) 平文 API キー（`strata.api_key` の保存・`AGENTSTACK_STRATA_API_KEY`）を保存時 422・起動時例外で拒否、(2) シークレット名未設定は起動拒否、(3) Key Vault 取得失敗（認証含む）は起動拒否（平文へのフォールバックなし）。
- 認証は `@azure/identity` の DefaultAzureCredential（マネージド ID を優先・2026-11-28 決定「本番 = Azure Key Vault + マネージド ID」に整合）。Key Vault URL は `AGENTSTACK_KEY_VAULT_URL`（https のみ・azure-keyvault モードで必須）。Azure SDK は動的 import し、`db` モードでは読み込まない。
- 依存追加: `@azure/keyvault-secrets` 4.12.0・`@azure/identity` 4.14.1（固定版）。
- 管理画面はシークレット名フィールドを追加（秘密値は従来どおり非再表示）。Cloudflare Access のコードは PO 決定（2026-12-06・エンドポイントは Access 不使用。記録は Issue #94 のコメント 7458263201・7458451238）により未使用のまま温存し、撤去は後続判断（本変更では撤去しない）。（2026-12-27 撤去済み・本変更で Access 関連コードを削除）
- ロールバック: `AGENTSTACK_SECRET_BACKEND` を未設定（`db`）へ戻すだけで従来動作復帰可。DB スキーマ変更なし（新キーの追加のみ・migration 不要）。ただし移行時に平文 `strata.api_key` 行を削除した後は、`db` モードへ戻す際にキーの再投入（env か管理画面）が必要。
- 投入前の手動検証（実 Key Vault を伴うため単体テストでは代替不可）: (1) マネージド ID に Key Vault の RBAC「Key Vault Secrets User」付与、(2) `AGENTSTACK_KEY_VAULT_URL` 設定、(3) シークレット名誤り・認証失敗・平文 env 設定の各ケースでワーカーが起動拒否すること（秘密値をログ・画面に出さないこと）をドライバー初回投入前に確認する。

### 2026-12-18: IaC による環境構築の要件化と技術選定提案（集約 Issue #154・未承認）

状態：**要件定義書と本書の改訂のみ実施。技術選定・クラウド採用・実環境構築・入口構成の決定はいずれも未承認（CTO／人間の承認事項）**。Azure・AWS へのアクセス、リソース作成、デプロイ、課金は行っていない。

**依頼（事実）**: 依頼者（Takashi Inaba／PO・CEO、2026-12-18 11:21 JST）より「本番環境をコンテナ＋クラウド リソースで構築する方針は要件定義書にまとまっていたが、**その本番環境を IaC で構築する要件の組み込みを忘れていた**」との指摘と、PjM による実施計画策定・要件定義書／基本設計書の修正・Issue／マイルストーン整備の指示を受けた。

**前提の照合（事実）**: 要件定義書に IaC の記述はゼロだった（NFR01〜07 に環境プロビジョニングの再現性要件がない）。一方 Issue #126 のスコープには既に「IaC による環境プロビジョニング」が含まれていた。つまり**Issue レベルでは脱落しておらず、要件定義書レベルで脱落していた**。

**判断の記録（DR-IAC-01〜DR-IAC-08・全文は集約 Issue #154）**:

| ID | 論点 | PjM 推奨／判断 | 状態 |
|---|---|---|---|
| DR-IAC-01 | 要件の配置 | 既存 NFR06 を主分類＋一意ID（NFR01-IaC-01／02・NFR03-IaC-01・NFR05-IaC-01・NFR06-IaC-01〜03）。新規 NFR08 は立てない | **承認済み（2026-12-18・配置の選択肢のみ）**。依頼者の回答と範囲外事項の正本は集約 Issue [#154](https://github.com/globaldtsols/waritsu/issues/154) の承認記録コメント（`#issuecomment-7831966788`）。**要件ベースライン v1.4 全体も 2026-12-20 に依頼者が承認済み（#154）** |
| DR-IAC-02 | クラウド採用と IaC ツール | Azure は Bicep 推奨。state 運用不要・Azure 新 API 直接指定・少人数運用負荷が低い。非依存性は契約（`infra/contracts/`）で確保。Terraform／OpenTofu を再評価する条件（§5 の比較表に列挙: ①複数クラウドの同時運用が具体化する ②Azure 固有機能に依存しない移転要件が生じる ③NFR06-IaC-01 の Bicep 定期検査コストが Terraform の drift 検出を上回る）も併記し、いずれかが生じたら再評価する | **承認済み（2026-12-19・Q2=A: クラウド=Microsoft Azure、IaC ツール=Bicep。承認記録は集約 Issue #154 のコメント）**。旧状態「CTO 承認待ち（#155）」から追随（判断内容列は原文のまま） |
| DR-IAC-03 | 入口構成 | Front Door 案は Q04 と不整合。安全側代替案（private-only Application Gateway WAF_v2＋internal ACA environment）を提示 | **条件付き承認（2026-12-19・Q3=C: Front Door 案は不採用（Q04「公開配置不可」と矛盾）。安全側代替案＝private-only Application Gateway WAF_v2＋内部ロードバランサで差し替え）。承認記録は集約 Issue #154 のコメント**。旧状態「人間承認待ち（#156）」から追随（判断内容列は原文のまま） |
| DR-IAC-04 | シークレット注入 | 環境別 Key Vault＋用途別 Managed Identity（app／worker／gateway／CI-CD 分離）。IaC には参照のみ | 部分実装（2026-12-20・認証4変数の Key Vault 解決経路を web／worker へ実装済み・PR #178・#158。実 Key Vault への接続検証は未実施。Managed Identity 分離の本番構成は実環境構築時に確定） |
| DR-IAC-05 | 検証ゲート | 静的検証→PR CI（未信頼 PR にクラウド資格情報を渡さない）→What-If→人間承認→適用。What-If 詳細を公開経路に出さない | 部分実装（2026-12-20・静的検証＋PR CI（`npm run test:iac`）は main 反映済み・PR #176。What-If と承認済み適用は未実施・手順は `docs/runbook-iac-execution.md`） |
| DR-IAC-06 | #126 の整理とマイルストーン | #126 を IaC umbrella として残し、IaC 以外のスコープ（Registry・CD・リリース自動化）を #163 へ切り出し。新規マイルストーン「G4 前提: 環境構築（IaC）」を作成。#126 はクローズしない | **承認済み（2026-12-18・集約 Issue #154 の承認記録コメント）**。実施済み。**後続の整理でマイルストーン名は「2. G4 前提: 本番環境構築（IaC）」へ変更**（判断内容列は当時の名前の逐語のまま残す） |
| DR-IAC-07 | リポジトリ配置とクラウド非依存性 | `infra/`（contracts／modules／layers／environments）。非依存性は provider 切替ではなく契約で確保。イメージは一度のビルドで同一 digest を昇格 | 実装済み（配置部分・2026-12-20・PR #176・`infra/contracts`／`layers`／`environments` を main 反映。registry・digest 昇格パイプラインは #163 スコープで未整備） |
| DR-IAC-08 | 段階導入 | Phase 0〜5。staging と production は別レイヤとして分離し、**staging のみ先行適用**する。本番適用は別途人間の明示承認を要する | 提案（計画のみ記録・2026-12-20 時点。パラメータ分離は `infra/environments/{staging,production}` として実装済みだが、実適用はいずれも未実施。実行手順は `docs/runbook-iac-execution.md`） |

本番前アプリ改修 (a)〜(f)（#159）は Decision ではなく **IaC 適用の前提条件**として扱う（§5「IaC 導入の前提となる本番前アプリ改修」）。

**マイルストーン整理の追随（2026-12-18・依頼者承認済み・案A）**: milestone を統合せず、タイトルと description を改訂した。旧 G3 出口 entity はタイトルが旧形式の成否クレームを含むため PATCH せず、新規 entity を作成して所属 Issue（#68・#94・#111〜#114）を移行のうえ削除した。空だった旧「本番リリースと運用開始」は open／closed ともに 0 件を確認のうえ削除した（台帳は PR 本文・要約は進捗書の更新日欄）。ゲート語彙は G3 と G4 の 2 系統のみとし、ゲート語彙を持たせない横断集約（`4. Backlog（横断・並行・継続）`）を 1 本例外として許容する。タイトル接頭辞の番号はパイプライン順序の表示用で GitHub の milestone number とは別物。DR-IAC-06 の判断内容列は当時のマイルストーン名の逐語のまま残す（承認記録であるため改変しない）。milestone の記述規約（タイトル形式・description の 4 ラベル・空 milestone を作らない・削除条件と更新方式ほか）の正本は `.github/skills/pr-workflow/SKILL.md` の「注意点」。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。

**代替案の取扱い（状態が異なるため区分する）**:

- **依頼者が不採用を承認した代替案**（DR-IAC-01 の範囲。2026-12-18・[#154 承認記録](https://github.com/globaldtsols/waritsu/issues/154#issuecomment-7831966788)）: (1) 独立要件 `NFR08 Environment provisioning as code`（責任境界の再整理が要る）、(2) 既存表への文章追記のみ（追跡不能）。
- **人間・CTO の判断待ちで、不採用と確定していない代替案**: (3) ~~Terraform／OpenTofu（DR-IAC-02・CTO 承認待ち #155）~~ → **不採用確定済み（2026-12-19・Q2=A: クラウド=Microsoft Azure、IaC ツール=Bicep・#154 承認記録。§5 の再評価条件3件が生じた場合のみ再評価）**。(4) ~~Azure Front Door(+WAF) 案（DR-IAC-03・#156）~~ → **不採用確定済み（2026-12-19・Q3=C・#154 承認記録。Q04「公開配置不可」との矛盾により別承認なしには採用しない。安全側代替案＝private-only Application Gateway WAF_v2＋内部ロードバランサ＋内部 ACA environment が採用構成・§5「入口構成」表の案2）**。

**実施済み**: 要件定義書 v1.4（§1.6 新設・AT35〜AT38・R27〜R34）、本書 §5・§7 の改訂、進捗書の追随、集約 Issue #154 と子 Issue #155〜#162 の起票、#126 の本文訂正と milestones 再編。CD 側（イメージ Registry・デプロイワークフロー・リリース自動化）は #126 から切り出して #163 として管理し、マイルストーンは「3. G4 準備（Production・go/no-go 判定材料）」（IaC 側は「2. G4 前提: 本番環境構築（IaC）」）。
**未実施（承認待ち）**: 技術選定、入口構成の決定、Azure 実環境の構築、シークレット注入の実装、CD の整備、復旧演習。

### 2026-12-27: Strata 公開エンドポイントの Cloudflare Access クライアント認証撤去と開発環境の完全ローカル化（PO 指示・Change Plan v1.0）

状態：**PO 指示済み（2026-12-27・Change Plan v1.0・Q1–Q3 承認済み）**。

背景：2026-12-05 決定①の Cloudflare Access サービス トークン方式は、2026-12-06 に「エンドポイントは Access 不使用」とされコードは温存されていた。本変更で温存コードを撤去し、公開エンドポイントは API キーのみで認証する。

変更内容：`CF-Access-Client-Id`／`CF-Access-Client-Secret` ヘッダー送信と関連設定（`accessClient*`／`AGENTSTACK_STRATA_ACCESS_*`／`strata-access-client-secret` Key Vault シークレット参照）を全削除。開発環境は `AGENTSTACK_SECRET_BACKEND=db` 既定のまま（Entra ID／Azure Key Vault 非依存・モック認証のみ）。

影響範囲：Strata クライアント、管理画面の Strata 設定、worker 起動時解決、`.env.example`、環境契約。DB スキーマ変更なし（migration 不要）。本番の OIDC／Entra ID 認証・`azure-keyvault` モード本体には影響しない。

関連 Issue：#40・#94・#48・#159。

## 8. 仮実装・判断待ち（P01–P20）・未実装事項

設計書の未決事項（Q01〜Q07）に起因する仮の判断を記録する。Q01〜Q07 は 2026-11-27 に意思決定者（Takashi Inaba（PO・CEO））が決定済み。P01〜P20 も同日、提案資料（docs/p01-p20-decision-support.md）の推奨案を PO・CEO が承認済み（P04・P06・P11・P19 は記載どおり保留）。実Provider接続、課金、本番公開は行っていない。

| ID | 対象 | 仮実装の内容 | 判断が必要な点 | 関連 |
|---|---|---|---|---|
| P01 | UC02の業務操作 | 承認付きToolは`mock_ticket_update`（模擬チケット`DEMO-101/102`の状態・コメント更新）1種のみ。DB内の`mock_tickets`だけを更新し外部送信しない | 実際の対象システム、操作、副作用、実操作か模擬操作か → 2026-11-27 提案承認（Takashi Inaba（PO・CEO））: Q01 方針（A+B+C・模擬中心）で解消記録。実操作 D は G3 で扱う。 | Q01 |
| P02 | runtime | 共通契約は`src/contracts/agent-adapter.ts`の能力表のみ。MockAdapterはworker内処理のまま。mock以外は全能力`unverified`、Gensparkは`unsupported`で起動不可 | 初期runtimeと方式、契約試験の合格基準 → 2026-11-27 提案承認: Q02 方針（MockAdapter 継続）で解消記録。契約試験合格基準は PH9 入口で最終承認 → PH9 で基準適用（能力表 completeness＋supported は試験済みセルのみ＋`test:contract` 緑。§7 同日項。基準自体は人間承認前）。 | Q02 |
| P03 | Session/Runと版 | Session起動時に有効なAgent定義版・モデル・入力成果物版（Taskの開発要件版）をSessionへ固定。Runテーブルは作らない | Session/Run分離、定義版・成果物版の正式な関係 → 2026-11-27 提案承認: Q03 方針（Session 集約）で解消記録。changes_requested 整合は #25 で継続。 | Q03 |
| P04 | 成果物の構造 | 企画・業務要求・開発要件を`summary`/`items`/`assumptions`の共通JSONで保存。要求ID（BR-1、REQ-1等）は本文中の文字列で、構造化IDは未実装 | 3.2の各項目（出典、受入条件、優先順位等）をどこまで構造化するか → 2026-11-27 提案承認: 保留。現行（本文文字列ID）を維持し、PH8（#12 使用量台帳）実装時に構造化要否を判断。 | 3.2 |
| P05 | 草案生成 | 執行役・PdM・PMの草案は入力を埋め込んだ定型テンプレート（モックAI）。AI呼出しはせず、枠の予約・予算消費もしない | 執行役入力に枠1の排他・予算を適用する方式 → 2026-11-27 提案承認・方針確定: 執行役入力には枠予約・予算を適用しない（現行動作を正式化）。 | 9.4/Q02 |
| P06 | 承認順序 | 承認できるのは成果物の最新版かつ`draft`のみ。上流版が全て承認済みでなければ下流を承認不可 | 承認者の権限分離（業務要求と開発要件で承認者を分けるか） → 2026-11-27 提案承認: 保留。分離の方向性は合意し、方式は実認証導入後（PH7 ACL 後）に決定。 | Q04 |
| P07 | 上流変更 | 新しい版を追加すると旧版を`superseded`、下流版を再帰的に`upstream_changed`、それらを参照するTask（完了以外）を`blocked`にする。新版の親は各上流の最新版へ付け替える。稼働中Sessionへはイベント通知のみで自動停止しない | 稼働中Sessionの停止要求・隔離の方式、ブロックTaskの再開/破棄手順 → 2026-11-27 提案承認・方針確定: 通知のみ＋人間の UI 停止（自動停止禁止）。block Task の再開/破棄 UI 手順は AT17 検証時確定。 | 3.1/AT17 |
| P08 | Task生成 | PMモックは承認済み開発要件1版から「実装（engineer）」「検証（reviewer、実装に依存）」の2Taskを生成。同じ版からの再生成は拒否 | Task分解の粒度、PdMによる割当確定API（`/tasks/{id}/assign`）の要否 → 2026-11-27 提案承認・方針確定: 2Task（実装→検証）維持、`/tasks/{id}/assign` は作らない。 | 3.1 |
| P09 | 枠割当 | `assignee_role`があるTaskは同じroleの枠だけ、無いTask（既存デモ）は最小番号の空き枠へ割当。mode=`mock`の枠のみ対象。そのroleのmock枠が無い場合（初期設定の`reviewer`は枠5が`genspark_manual`）は、空いているmock枠でそのroleのAgent定義版を使って実行。2026-11-26: フォールバックで割当されたTaskにはUIへ「割当 {role}・仮方針P09（Q02・Q04未決）」チップを表示、監査イベントへ役割不一致（roleMatched=false）とキュー保持理由（役割枠が埋まっている/空きmock枠なし）を記録するよう追記。2026-11-27: ユーザー判断により **B（空き mock 枠への柔軟割当＝現行 P09）を正式方針と確定**（Issue #4）。UI チップは「割当 {role}・役割不一致・正式方針」に変更、監査の roleMatched 記録は不変 | **解消（B・ユーザー 2026-11-27。UC02 候補 A への統合方向は G3 で再検討）** | 2.1/Q02/Q04 |
| P10 | 既存デモTask | 要件版を持たない既存デモTaskは承認ゲートなしで開始可能（M1回帰維持のため） | 実運用で要件版なしTaskを禁止するか → 2026-11-27 提案承認・方針確定: 要件版なし Task の新規作成を禁止（デモ seed のみ例外）。実装は PH8。 | M2 |
| P11 | レビュー | Session終了でTaskは`review_pending`。Approverが合格→`completed`、差戻し→`changes_requested`（再開始可能）。検証結果は`task_reviews`に保存し、検証成果物（Artifact）としては未保存 | 検証結果を成果物版として扱うか、評価ケース（AT27）の形式 → 2026-11-27 提案承認: 保留。現行 task_reviews 正本を維持し、成果物版化は PH8 で判断。 | AT18/AT27 |
| P12 | Tool承認 | 承認は既存の権限判断API（`/interactions/{id}/decisions`）で受け、tool・版・引数から作る`actionDigest`に束縛。実行時に再計算し不一致・期限切れ・再利用なら実行しない | 承認の有効期限（現在1時間）、引数変更時の再承認UI → 2026-11-27 決定: 承認有効期限 4 時間へ延長（現行1時間）、期限切れは UI から再要求、期限は Agent 定義版で設定可能。 → 2026-12-01 追記: 実装未完了（コードは 1 時間固定・tool-proposal.ts:73）。是正は別 Issue 起票扱い・PH9 入口前提（#36 設計 §17-1・§11 B6）。 → 2026-12-05 解消（#81 で実装・PR 上是正待ち。`agent_definition_versions.approval_ttl_minutes` 追加（migration 014、既定 240 分・1〜1440 制約）。提案 interact の期限は提案時点、`tool_approvals.expires_at` は人間の決定時点からピン中定義版の TTL で算出し、回答期限と別寿命とする。失効判定（answers/decisions/worker 消費時）は DB 時計 `clock_timestamp()` 基準。設定 UI による管理画面からの操作は #116 で起票・実装済み（管理画面 TTL パネル: `admin_settings['approval.ttl_minutes']` のワークスペース単位オーバーライド——行ありなら厳格検証でその値、行なしならピン中定義版 TTL にフォールバック。破損行は worker 起動時と消費経路で fail-fast。オーバーライド優先順は PO/CTO 確認待ち）。注: PH9 入口条件「実外部 Tool live 化」（docs/ph9-execution-lease-fencing-design.md §P12）は本 Item の範囲外で未解消のまま） | AT25 |
| P13 | 上限 | Tool呼出し回数上限をAgent定義版の`max_tool_calls`で強制（engineer v1は3回）。稼働時間上限はAgent定義版の`max_active_minutes`で PH8 に実装（engineer v1=15分・**暫定**。claim 側除外＋警告 interaction の二層強制。延長判断は15分の猶予窓）。token・費用はプロバイダ未検証で未取得（0 にしない） | 上限値と測定条件、時間/費用上限の強制点 → 2026-11-27 決定: Tool 回数上限は現行維持（engineer=3）。時間上限の強制点は PH8（#12）で実装済み（§7 同日項）。値（engineer 15分・猶予 15分）は 2026-12-11 baseline で正式確定（Q05 と同一路線・人間承認前）。費用上限は token/費用未取得のため継続棚上げ。→ 2026-11-30 PO 承認（§7 同日項）: Tool 呼出し回数上限 engineer=5（実行環境非依存確認済み・#68）。稼働時間上限は環境×作業種別マトリクス（オンプレ×コード開発 480分／オンプレ×コード開発以外 240分／クラウド×コード開発 60分／クラウド×コード開発以外 30分・猶予窓 15分据置）。費用はオンプレ上限なし（使用時間記録のみ）、クラウドは月次予算既定 100,000円/ワークスペース（集計窓は UTC 暦月）・管理者設定画面で変更可（#69）。2026-12-11 は baseline 判定ではなく実装後の稼働条件実測検証へ変更。承認値実装（#68）と 12-11 実測通過まで PH8 完了扱い保留。費用上限側（#69）は PH8 割当の後続で保留解消条件外（クラウド接続前に必須）。→ 同日その後ろ: #68 実装部反映（§7 同日項末尾「実装反映」段落。マトリクス表 `usage_limit_policies`・engineer 定義版 v2 Tool 呼出し 5）。残りは 2026-12-11 稼働条件実測のみ（通過をもって PH8 完了扱い保留の解消材料）。→ **表記統一（#68・夜間バッチ）: 正本は Agent 定義版 v2 の `max_tool_calls`＝engineer 5 回（環境非依存）。定義版 v1 の 3 回は旧値で履歴として残し、現行の判定は v2 の 5 回のみ。表記は `max_tool_calls`（DB・API）／`maxToolCalls`（スキーマ）で統一し、engineer 以外の role は定義版ごとに設定する。** | Q05/AT26 |
| P14 | 結果不明 | 模擬Toolは`faultInjection: outcome_unknown`で「反映済みだが応答喪失」を再現。Sessionは`unknown`・予約維持・自動再送なし。Tool実行と同じトランザクションでTool callごとの適用記録（`mock_ticket_applications`）を残し、Approverの照合はこの記録で`succeeded`/`not_applied`を確定。未照合の結果不明Toolが残るSessionは終了できない | 実runtimeでの照合手段、未反映時の再提案フロー → 2026-11-27 提案承認・方針確定: 照合→未反映なら人間が手動再提案（自動再送なし）。実 runtime の照合手段は G3 契約試験項目。 | AT06 |
| P15 | Agent定義の有効化 | 定義版の作成（draft）と有効化（Approverのみ、roleごとにactive 1件）をAPIで提供。UIは未実装。稼働中Sessionの固定版は変えない | 定義変更の承認者、rollback手順、UIの要否 → 2026-11-27 決定: 有効化=Approver、rollback=旧版の再 active（手順文書化）、管理 UI は PH8 で実装。 | HR01/HR11/AT23 |
| P16 | 認証 | 全APIは既存のローカル固定Approverで実行。AI自己承認は「承認APIが人間actorのみ受け付ける」ことで防ぐ前提 | 実認証・RBAC・プロジェクトACL → 2026-11-27 提案承認: Q04 で解消反映済み。RBAC/ACL 具体案は PH7 で CTO 起案→承認。 | Q04/NFR01 |
| P17 | 冪等性 | 新規APIは`workflow_requests`（actor + Idempotency-Key + payload hash）で再送を同じ結果に、別本文を409にする。成果物判断は`artifact_decisions`で同等に管理 | 冪等キーの保持期間 → 2026-11-27 決定: 冪等キー保持期間 24 時間（自動削除・設定可能）。 | 7.1 |
| P18 | 開発用設定 | Playwrightのdev serverを`--hostname 127.0.0.1`で起動（Next.js 16のdev資源のcross-origin遮断対策）。初期seedのイベント重複防止をユニーク索引からNOT EXISTSへ変更。2026-11-26: `E2E_BROWSER_CHANNEL`を追加し、Chromiumダウンロードが停滞する環境ではローカルChromeでE2E実行（CI側Chromiumでの実行は未検証） | 判断対象なし。#7 完了（CI 構築済み・Chromium e2e を CI で継続検証中） | Q06/#7 |
| P19 | SSEカーソル | 2026-11-26: `/api/v1/events`は`Last-Event-ID`未添付の初回接続を最新以降から開始（全履歴再生禁止）。有効なカーソルのみ差分追っかけ、空・不正値は最新開始にフォールバック | カーソルの保持期間、再接続時の再購読方針、クライアント側復元（未実装。現行UIは update 毎の full GET で補う暫定手段で、#10 との境界）、AT11未解決要求の復元は未実績 → 2026-11-27 提案承認: サーバー側カーソル実装は維持。保持期間は PH7 のデータ保持方針と同時確定、クライアント復元は #10 で方式確定（現行 full GET 暫定維持）。 | AT10/AT11/#10 |
| P20 | 手動ハンドオフ競合 | 2026-11-26: 「見えている稿」と「書き込める版」を1つの値として同期（`src/domain/manual-handoff-sync.ts`純関数）。競合時はサーバー稿をread-only提示し「取り込む」／「自分の稿を保持」。破棄は`dismissedVersion`として記録し同一サーバー版の間のみ沈黙、破棄後の保存409では破棄を解いてpreviewを再表面化。取り込み/保存成功で稿と版が同時に前進 | 競合UIの方針（自分の稿保持が妥当か、統合編集が要るか）、409原因文言の分離（#15） → 2026-11-27 提案承認・方針確定: 現行方式（取り込む/自分の稿保持＋409 再提示）を正式化。統合編集は実装しない。#15 文言分離は継続。 | 6.配信モデル/#15 |

### 未実装のまま残したもの（2026-11-27現在、Issue参照）

- 子エージェント検知・隔離（必須シナリオ10、AT13）：**モックレベルで実装済み（PH9）**。Adapter 申告フックで検知し、根拠なしの子は隔離＋人間判断、判断中は新規発生を拒否（§7 2026-11-27 項）。mock の `child_agents` 能力は `supported`（契約試験済み）。実 runtime の実行監視監査（申告漏れ検知）は #36 に継続。→ #8 close（2026-11-27）
- Knowledge/Memory（HR02/HR06、AT24）、Skill（HR04）、モデルfallback（HR05後半）：Later/条件付きのため無効。
- 予算上限の実測・停止（AT20/AT26の費用部分）：利用量は引き続き「未取得」表示。→ #12（PH8）
- SSE再接続時のクライアント側差分復元（AT10/AT11、サーバー側カーソルはP19で実装済み）→ #10。モーダルクローズ時の草稿保持→ #9。
- ワーカー強制停止の障害注入（AT07系）：検証完了（2026-11-27・`npm run test:fault`／CI 常設・#11 close）。lease/fencing は現行モックでは追加不要、実 runtime 接続時に実行レベル lease／fencing を別途設計（§7 判断記録・#36）。同時利用者のブラウザー競合は手動ハンドオフの2ウィンドウ競合1シナリオのみE2Eカバー済み（`tests/e2e/manual-handoff.spec.ts`、2026-11-26）。回答・承認・Task開始のブラウザーレベル同時競合は未検証（APIレベルの単一書き手は `interaction-check` で検証済み）。
- CIワークフロー構築済み・#7 完了（PH6。Chromium e2e を CI で継続検証中）。
- 承認取り消し（revoked）APIとLifecycle管理（HR13／AT28の一部）：拒否・期限切れ・消費済み・actionDigest不一致による実行拒否は実装済み（P12）だが、revoked への遷移・照会・UI は未実装だった。→ 2026-12-02 解消（#61・PR #79 でマージ済み。§3 内部API案 revocations 行参照）。
- Optional Integration／Channel Adapter（HR14、AT29〜AT32）：実装対象のIntegrationなし。Standard UI単独でのUC01/UC02完結・Channel等価性・Cost independenceは正式な受入試験として未実施（現行mock構成が実質Local Runtime単独だが、試験記録はない）。
- Responsible AI Impact Assessment（Q07/NFR07、AT34）：v1.0 作成済み・承認済み（PO・CEO 正式署名 2026-11-27、docs/responsible-ai-impact-assessment.md）。
- Product outcomes計測（要件§0.5、AT33）：Baseline・測定窓・母数が未定（Q05）。UC01完遂率、Time to Intervention、Cost per accepted outcome、Traceability completenessは現時点では測定不能。
