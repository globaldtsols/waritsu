# Runbook: IdP（Entra ID）設定手順（Issue #48 Phase 1）

開発環境（ローカル PC）では Entra ID を使用しない。OIDC は本番・Azure 環境のみ。

作成日: 2026-12-06。根拠: 承認済み設計（[design.md](design.md) §7 の 2026-12-06 項・Issue #48 承認記録コメント 7453051866）。
対象: Phase 1（単一最上位ロール・Entra ID を OIDC ゲートウェイとする方式 (a)）。

> **状態（更新）**: 和律側の OIDC 検証・マッピング台帳・provider 許可リストは**実装済み**（migration 016・OIDC コールバック・管理 API・Task 起動時の fail-closed 検証）。§2 の環境変数は実装の変数名で確定。Entra ID 側（§1）は依頼人・IdP 管理者が実施する。

## 0. 前提・依頼人指定情報

| 項目 | 値 | 所在 |
|---|---|---|
| IdP ゲートウェイ | Entra ID（方式 (a)・2026-11-27 PO 承認） | Issue #48 コメント |
| 上流 IdP（SAML） | Entra ID の SAML 外部 ID フェデレーションで吸収（和律は SAML SP を持たない） | Issue #48 本文 |
| 対象セキュリティグループ | `RMG_Waritsu_admin` | 依頼人指定（2026-12-06） |
| 識別子 | UPN（依頼人指定。実装時の claim 評価詳細は実装フェーズで CTO と確定） | 依頼人指定（2026-12-06） |
| Limited preview 期間 | 当分の間（終了日未定。決定時は別途記録） | 依頼人指定（2026-12-06） |
| ロール構成 | 最上位ロール 1 つ（仮称 `admin`）のみ | 2026-12-03 PO 決定・2026-12-06 承認 |

## 1. Entra ID 側（先行準備可能）

1. **セキュリティグループの確認／作成**: グループ `RMG_Waritsu_admin` を Entra ID に作成（または既存グループを確認）。種別はセキュリティグループ（グループベースのアクセス制御用）。
2. **ユーザー→グループ割当**: 対象ユーザーを `RMG_Waritsu_admin` に割り当てる（IdP 側の責務。和律側では行わない）。
3. **上流 IdP（AD FS 等）のフェデレーション**: 対象ユーザーの SAML 連携を Entra ID の外部 ID にフェデレーションし、Entra ID が最終 IdP となる構成にする。
4. **App registration の作成**: 和律用の App registration を作成し、以下を設定。
   - 認証: Web。redirect URI は 和律の OIDC callback `https://<和律ホスト>/api/v1/auth/oidc/callback`（実装済み。`AGENTSTACK_OIDC_REDIRECT_URI` で固定した場合はその値を Entra 側に相同で登録する。未設定時はリクエスト Origin から組み立てられるが、固定値の登録を推奨）。
   - トークンVersion: 2.0（ID トークン使用）。
5. **groups claim の発行**: App registration の manifest（または Token configuration）で ID トークンへグループ claim を optional 追加し、グループの識別子（ID / UPN・name）を含めるよう設定する。依頼人指定では識別子に UPN を使う。
6. **条件付きアクセス・MFA**: Entra 側ポリシーで Multi-factor Authentication／条件付きアクセスの導入は推奨とする（認証ハードニング方針は 2026-12-06 に PO 決定済み——MFA はカスタム認証ユーザー必須ほか。記録は Issue #85 コメント 7453916312・design.md §7。実装は未着手。エージェントは IdP 設定を代行しない。実施は依頼人・IdP 管理者）。

## 2. 和律側（実装済みの適用手順）

1. **OIDC 接続設定（環境変数で確定済み）**:

   | 変数名 | 必須 | 内容 |
   |---|---|---|
   | `AGENTSTACK_OIDC_ISSUER` | 必須（OIDC ログインを有効化する条件） | Entra テナントの Issuer（例: `https://login.microsoftonline.com/<tenant>/v2.0`） |
   | `AGENTSTACK_OIDC_CLIENT_ID` | 必須（同上） | App registration のクライアント ID |
   | `AGENTSTACK_OIDC_REDIRECT_URI` | 任意 | 未設定時はリクエストの Origin から `/api/v1/auth/oidc/callback` を組み立てる。固定する場合は Entra 側に相同の redirect URI を登録する |
   | `AGENTSTACK_OIDC_GROUPS_CLAIM` | 任意 | グループ claim 名（デフォルト `groups`） |

   issuer / client ID の両方が揃うと OIDC ログインが有効になる（未設定時は従来認証のみ）。production では fail-closed（discovery・JWKS 検証・state/PKCE 失敗はログイン拒否）。client secret は不要（public client + PKCE S256）。
   - **併存する既存認証の秘密値**: 緊急ログイン（break-glass）は `AGENTSTACK_SESSION_SECRET` が必須。未設定だと OIDC ログイン有効時も Cookie 署名鍵を欠きログイン系 API が無効になるため、常に設定しておく。
   - **トラブルシュート（issuer 不一致）**: Entra ID の issuer はテナントにより `https://login.microsoftonline.com/<tenant>/v2.0` と `https://sts.windows.net/<tenant>/v2.0` の表記が異なる。ID トークンの `iss` が `AGENTSTACK_OIDC_ISSUER` と完全一致しない場合 fail-closed でログイン拒否となる。拒否時は discovery（`/.well-known/openid-configuration` の `issuer` 値）を起点に環境変数を揃える。actorId は `idp:<UPN>`（UPN claim 欠如時は email→sub の順にフォールバック）。
2. **マッピング台帳 registration**: グループ `RMG_Waritsu_admin` → ロール `admin` は migration 016 で seed 済み。追加・変更は管理者向けのマッピング API（`/api/v1/admin/idp-group-mappings`）から行う。台帳にひも付かないグループ／claim なしのログインは権限なし（fail-closed）。マッピング変更は監査イベント化（`idp_group_mapping_changed`）。
3. **ロール→provider 許可リスト**: `admin` × mock／strata_onprem は migration 016 で `allowed=true` として seed 済み。変更は `/api/v1/admin/role-provider-allowlist`。**未設定（行なし）は拒否**。変更は `role_provider_allowlist_changed` として監査。
4. **管理者ログインの扱い（緊急ログイン・break-glass）**: ローカル管理者アカウントログイン（`AGENTSTACK_ADMIN_USERNAME` 等）は、IdP が使用できない緊急時にのみ使用する**正式な緊急ログイン**（Issue #106・2026-12-06 PO 決定）。平常時は `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` を未設定（既定 off・fail-closed）とし、管理者ログイン API は 503 を返す。有効化・使用・無効化の手順は下記「緊急ログイン（break-glass）手順」を参照。
5. **検証（出口条件）**:
   - 許可 group のログイン → UC 実行成功＋監査記録
   - 非許可 group・group claim なしのログイン拒否
   - 許可行なし provider の起動拒否＋`llm_permission_denied` 監査記録
   - 権限なし provider 起動拒否の契約試験セル（#40 PASS⑤ 拡張）

## 3. 緊急ログイン（break-glass）手順（Issue #106）

IdP（Entra ID）が使用できず通常経路でログインできない場合に、ローカル管理者アカウントで単独ログインするための手順。平常時はフラグを無効（未設定）に保つ。

1. **事前準備（平常時に一度だけ）**: `npm run auth:generate -- <username>` で認証情報を生成し、シークレットストア（本番は Key Vault 等）へ `AGENTSTACK_ADMIN_USERNAME`・`AGENTSTACK_ADMIN_PASSWORD_HASH`・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET` を保管する。Docker Compose 環境では `docker compose run --rm app node --import tsx scripts/generate-admin-credentials.ts <username>` でも同じ出力が得られる（イメージは `waritsu:local` をビルド済みでよい）。平文パスワードは当方で密に保管する（リポジトリ・DB には置かない）。**#85（2026-12-07）**: `AGENTSTACK_ADMIN_TOTP_SECRET` は管理者ログインに必須（未設定時はログイン API が 503・fail-closed）。スクリプト出力の `otpauth://` URI を認証アプリ（Microsoft Authenticator 等）で登録する。**#137（2026-12-17）**: otpauth URI の issuer ラベルは「Waritsu」（旧名「AgentStack」から統一）。RFC 6238 の検証はシークレットのみに依存するため、旧 issuer で登録済みの既存エントリは引き続き有効（即座の再登録は不要）。表示ラベルを統一したい場合は、認証アプリのエントリを削除して新 URI で再登録するか、次回管理者シークレットローテーション時に新 issuer の URI を再発行・再登録する。シークレットは平常時は Key Vault に保管し、緊急ログイン実行時にだけアプリ側へ投入する手順を推奨する。
2. **有効化（緊急時に）**: `AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true` を設定してアプリを再起動する。フラグが `true`（前後空白・大文字小文字を区別しない）の場合のみログインが受理される。未設定・`true` 以外は 503（fail-closed）。
3. **使用**: `POST /api/v1/auth/login`（username/password/totpCode）でログインする。#85 以降、TOTP 6 桁コードが必須（認証アプリの現在コード・±30 秒の許容窓）。コード誤り・未入力はパスワード誤りと同じ汎用エラーで拒否される（ユーザー列挙・試行状況の漏えい防止）。成败は監査イベント `auth.login` / `auth.login_failed` に `emergency: true` が付いて記録され、成功時は `mfa: 'totp'` が記録される（`GET /api/v1/audit-events` で確認可能）。同一 IP・ユーザー名の失敗は 15 分間に 5 回でブロック（429）。
4. **監査確認（使用後）**: `auth.login`（`emergency: true`）の記録、発行者・日時・後続操作を確認する。
5. **無効化（作業後・至急）**: `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` を未設定（または `true` 以外）に戻して再起動する。フラグは無効化済み新規ログインのゲートにのみ作用し、発行済みセッション（既定12時間）は失効しない。
   - **発行済みセッションの失効について（#85 実装済み・2026-12-07）**: 管理画面（approver ロール）の「ログイン中セッション」パネル（SessionsPanel）でセッション一覧を確認し、個別失効（`POST /api/v1/auth/sessions/[id]/revoke`）または全失効（`POST /api/v1/auth/sessions/revoke-all`・自分自身を除く）を即時実行できる。失効はサーバー側（`src/proxy.ts`）で検証され、対象セッションの次リクエストから即時拒否される（操作は監査 `auth.session_revoked` / `auth.sessions_revoked_all` に記録）。全失効＋`AGENTSTACK_SESSION_SECRET` ローテーション（アプリ再起動を伴う）を組み合わせれば、署名 Cookie ごと一括無効化できる。

## 4. 運用 notes

- マッピング・許可リストの変更は監査イベント（前後値・操作者・日時）として `audit_events` に残る。
- タスク起動時のスナップショット方式のため、実行中のマッピング変更は次起動から反映される。即時反映が必要なら該当 Session を停止する。
- `role_permission_snapshots`（起動時の権限スナップショット）は自動 purge していない。保持期間・削除運用が必要になった場合のみ別途検討する（現状は監査・再現用途として無期限保持）。
- `auth_sessions`（セッションレジストリ・#85）の失効済みまたは期限切れ行は無期限保持ではない: 失効・期限から 24 時間を経過した行は、ログイン／失効操作時に best-effort で削除される（`role_permission_snapshots` とは異なりフォレンジック保持は 24 時間）。
- **TOTP シークレット喪失時の復旧（#85）**: `AGENTSTACK_ADMIN_TOTP_SECRET` を喪失し認証アプリからコードを入力できなくなった場合、カスタム認証ログインは fail-closed（503）で不可。復旧には `npm run auth:generate` でシークレットを再生成し、環境変数を更新してアプリを再起動のうえ、認証アプリへ新シークレットを再登録する（旧シークレットは失効）。IdP が利用可能な場合は OIDC 経路（通常経路）でログインできるため、break-glass アカウントは緊急用として温存する。
- 権限台帳・許可リストの管理 API は、IdP アクター调用時にセッションクレームと現在の台帳の live 照合を行い、クレームが現在の台帳で admin に解決しなければ 403 で拒否する（台帳側の削除・マッピング変更は即時 403）。IdP 側でのユーザー→グループ剥奪はクレーム更新（再ログイン）まで検出不可能で、その window は #85（セッション失効）で追跡 → **2026-12-07: #85 実装済み。管理画面のセッション失効（個別・全失効）で運用上の緩和が可能**。IdP 側剥奪の自動検知（live 照合の対象拡大）は別途検討事項。
- preview 終了日や一般ロール（Phase 2）の着手時期が決定した場合、本 runbook と design.md §7 を更新する。
