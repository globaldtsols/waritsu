# イメージレジストリとデプロイワークフロー（CD）設計案（Issue #163）

> **位置づけ**: 本書は Issue #163（イメージレジストリとデプロイワークフロー）の**設計案**であり、決定ではない。
> レジストリの確定、Azure OIDC フェデレーション、GitHub Environment 保護規則の設定、実デプロイは
> **いずれも未実施**である（実環境・リポジトリ設定作業であり、人間の設定と承認を要する）。
> 実環境の適用手順は [runbook-iac-execution.md](runbook-iac-execution.md) が正本。本書はそれにおける
> 「適用するイメージ（digest）をどう作り、どう承認して流し込むか」を扱う。
>
> 関連: [infra/contracts/resource-contract.json](../infra/contracts/resource-contract.json)（`image.*` はマージ済みで確定）、
> Issue #126（コンテナ化の親タスク）、#157（CI ラン監査）、#159（staging 適用前の実環境検証 (a)〜(d)）、#141（Dockerfile）。

## 1. スコープと境界

Issue #163 の範囲と、本書＋リポジトリ側の準備による対応状況:

| #163 の範囲項目 | 対応 | 状態 |
|---|---|---|
| 1. イメージレジストリ（環境別・push/pull 権限・private endpoint 要否） | 本書 §2（候補比較と推奨案） | **提案・未確定**（人間の判断） |
| 2. イメージ昇格（build-once、staging/production 同一 digest） | 本書 §3・`image-release.yml`・`deploy.yml` | リポジトリ側準備完了・実環境未検証 |
| 3. デプロイワークフロー（staging 自動・production は人間の承認必須） | 本書 §4・`deploy.yml`（GitHub Environment） | 同上（有効化は人間の設定待ち） |
| 4. 非信頼 PR からの Azure 資格情報遮断 | 本書 §4.2（trigger 設計） | 設計・実装完了（メカニズムは CI で確認可能） |
| 5. 必須 CI ゲート検証（required ジョブが actually green） | 本書 §5・`scripts/cd-preflight.ts` | 実装完了・単体テストあり |
| 6. リリース手順文書（既存 runbook との整合） | 本書 §6・runbook 相互参照 | 設計完了・実環境での実行検証は未実施 |

境界（やらないこと）:

- アプリケーションコード・requirement・gate 状態は変更しない。
- [design.md](design.md) は凍結ドキュメントのため書き換えない（§5 構成図の ACR ノードとの不整合は §7 に記録し、人間の判断待ち）。
- 実環境へのデプロイ・What-If・Azure 操作は行わない（人間の承認と実環境設定が必要）。
- シークレットをリポジトリ・ワークフロー定義に置かない（OIDC ・Key Vault 参照のみ）。

## 2. イメージレジストリの選択【提案・未確定】

### 2.1 事実

- `infra/contracts/resource-contract.json` の `image.*` はマージ済みで、
  `registry: ghcr.io` / `repository: globaldtsols/waritsu` / `promotion: digest` として確定している。
- 環境パラメータ JSON の `containerImage` は `ghcr.io/globaldtsols/waritsu@sha256:REPLACE_WITH_DIGEST`
  形式のプレースホルダ（`scripts/iac-check.ts` の検証項目 7 で形式を機械検証する）。
- [design.md](design.md) §5 のデプロイ構成図（DR-DEPLOY-01）には **ACR ノード**が描かれている（§7 参照）。
- `Dockerfile` はシークレットを焼き込まない（`DATABASE_URL` はダミー値デフォルトの build-arg）。
- 既存 CI（`ci.yml` の `image-build` ジョブ）はビルド検証のみで push はしない。

### 2.2 候補比較

| 観点 | GHCR（推奨案） | ACR（design.md §5 図との案） |
|---|---|---|
| 契約整合 | **整合**（contract 確定値） | 不整合（contract 変更＋承認が必要） |
| 追加コスト | 不要（Public: 無料 / Private: ストレージ課金は最小） | レジストリ自体の課金 |
| CI 認証 | `GITHUB_TOKEN`（長期シークレット不要） | サービスプリンシパル＋シークレット、または OIDC |
| ACA からの pull | 管理.identity または Key Vault 秘密情報（実環境接続時に設定） | マネージド ID + private endpoint（Azure ネイティブ） |
| private endpoint（ネットワークrestrict） | **非対応**（公開 HTTPS + 認証前提） | 対応（Q04 と同じネットワーク規律を適用可能） |
| 非信頼 PR からの露出 | trigger 設計で遮断（§4.2） | 同左 |

### 2.3 推奨案（PjM 提案・人間の確定待ち）

**GHCR を第一候補とする**。理由: (a) マージ済み contract との整合（契約変更＋CTO 承認が不要）、
(b) `GITHUB_TOKEN` による push 認証で長期シークレットが不要、(c) 追加コストゼロ、
(d) digest 昇格（§3）は registry 実装に依存しない。

**ACR 移行は代替案**: 「Azure 側ネットワーク規律（private endpoint）を必須にする」との判断が下された場合、
または Registry を Azure 側リソースとして一元管理したい場合は ACR が適する。
移行には contract 変更（`image.registry`）と CTO/人間の承認が必要。

ネットワーク補足（事実）: GHCR は private endpoint を提供しない。ACA からの pull は
**アウトバウンドの HTTPS + 認証**であり、アプリのインバウンド非公開（Q04: パブリック
エンドポイント禁止）とは別の面である。インバウンド規律（app.bicep の internal-only 環境）は
いずれの registry でも維持される。「レジストリ pull も private endpoint 経由に限定すべきか」は
未確定項目として §8 に記録する。

### 2.4 権限モデル（提案）

| 操作 | 主体 | 権限 |
|---|---|---|
| push | GitHub Actions のみ（`image-release.yml`・dispatch + main ブランチ限定） | `GITHUB_TOKEN`（`packages: write`） |
| pull（deploy 時の digest 存在検証） | GitHub Actions | `GITHUB_TOKEN`（`packages: read`） |
| pull（ACA の実行時） | ACA マネージド ID または Key Vault 秘密情報 | 実環境接続時に設定（§8） |
| レジストリ管理（権限付与・清理） | 人間 | リポジトリ設定 |

## 3. イメージ昇格（digest）フロー

**build-once, promote-digest**: ビルドは 1 回だけ行い、生成された immutable な digest
（`ghcr.io/globaldtsols/waritsu@sha256:<64-hex>`）を staging と production の**両方**に同じ値として
デプロイする。tag からの再ビルド・tag 差し替えによる昇格は禁止（contract `image.promotion: digest`）。

```mermaid
flowchart LR
  A[main ブランチ] -->|CI green| B[image-release.yml\n(dispatch・main のみ)]
  B --> C[GHCR push\n digest 出力]
  C --> D{deploy.yml}
  D -->|staging: 自動変数 or dispatch| E[staging 環境\n Required checks 検証後]
  D -->|production: dispatch| F[GitHub Environment\n required reviewers = 人間の承認]
  F --> G[production 環境\n staging と同一 digest]
  E -.->|検証 OK| F
```

- タグ（`sha-<short-sha>`）は**ビルドの追跡**ためにのみ push する。昇格の参照には使わない
  （staging 自動デプロイは trigger run の head_sha から tag で digest を**解決**し、以後は
  digest のみを通す — §4.1）。
- `deploy.yml` は `image_digest` 入力で `sha256:<64-hex>` 形式以外の値（tag 参照など）を
  **機械的に拒否**する。
- デプロイ先パラメータは `containerImage` を digest で上書きする
  （`az deployment group create --parameters containerImage=...`。パラメータ JSON 内の
  `REPLACE_WITH_DIGEST` はデプロイ時上書き用プレースホルダであり、runbook-iac-execution.md の
  シークレット reference 上書き方針と同じ mechanism）。

## 4. デプロイワークフロー設計

ファイル: [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)（本リポジトリに配置済み・実環境設定待ちで inert）。

### 4.1 トリガと環境

| トリガ | 対象 | 説明 |
|---|---|---|
| `workflow_dispatch` | staging / production 両方 | 入力: `environment`・`image_digest`（`sha256:<64-hex>`）・`source_sha`（イメージの生成元コミット） |
| `workflow_run`（`image-release` 完了後） | staging のみ | **自動適用**。リポジトリ変数 `STAGING_AUTO_DEPLOY=true` が設定されている場合のみ実行（既定はOFF＝有効化前に走ることはない） |

- GitHub Environment: `staging`（required reviewers なし）/ `production`（**required reviewers 必須**）。
  production ジョブは Environment の承認を人が行うまで起動しない — これが #163 が求める
  「production は人間の承認必須」のメカニズム（承認者の設定は人間の作業、§8）。
- `concurrency`: 環境ごとに 1 実行（`cancel-in-progress: false` — デプロイを途中キャンセルしない）。

### 4.2 非信頼 PR からの遮断（#163 受け入れ条件 3）

- 両ワークフローとも `pull_request` / `pull_request_target` を持たない →
  **非信頼 PR のコードは Azure 資格情報を受け取れず、デプロイも実行できない**。
- `workflow_run` 経路は trigger 元の run について `event == workflow_dispatch` かつ
  `head_branch == main` を再検証し、違反時は fail-closed（将来 `image-release` の trigger が
  広がっても、PR origin の完了 run からデプロイが走らないことを定義上保証する）。
- シークレットは Environment スコープに定義し、PR イベント由来のジョブには一切渡さない。

### 4.3 Azure 認証（OIDC・未設定）

- `azure/login@v2`（`auth-type: oidc`）+ Environment スコープ変数
  `AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_SUBSCRIPTION_ID` / `AZURE_RESOURCE_GROUP`。
- Azure 側には環境ごとのフェデレーション資格情報（staging 用 / production 用）を事前登録する必要がある。
  **これらは未設定**であり、未設定のまま実行すると明確なエラーで fail する（fail-closed。静かに
  スキップしない）。設定手順は §8・runbook-iac-execution.md 実環境接続時に確定。

### 4.4 デプロイ手順（ワークフロー内）

1. 入力検証: `image_digest` が `sha256:<64-hex>`、`source_sha` が 40-hex（`scripts/cd-preflight.ts` の
   純関数を再利用。tag 形式は拒否）。
2. **必須 CI ゲート検証**（§5）: `source_sha` についてフル CI が actually green であることを確認。
3. **digest 存在検証**: `docker buildx imagetools inspect ghcr.io/globaldtsols/waritsu@sha256:<digest>`
   が成功すること（存在しない digest をデプロイしない）。
4. Azure ログイン（OIDC）→ `az deployment group create`
   （`infra/environments/<env>/main.bicep` + `<env>.main.json` + `containerImage=<digest>` 上書き）。
   production は runbook-iac-execution.md の本番適用手順に従い、Key Vault reference の
   `<SUBSCRIPTION_ID>` / `<RESOURCE_GROUP>` 実値の上書きパラメータが必要（実環境接続時に確定・§8）。

### 4.5 イメージリリースワークフロー

ファイル: [.github/workflows/image-release.yml](../.github/workflows/image-release.yml)。

- `workflow_dispatch` のみ。**main ブランチ以外では fail**（build-once の起点を main の CI green に限定）。
- ビルド前に同じく必須 CI ゲート検証（§5）を実施。
- `docker build` → `ghcr.io/globaldtsols/waritsu:sha-<short-sha>` として push →
  生成 digest をジョブサマリーと job output に記録（deploy 時の参照値）。
- ビルドにはシークレット不要（Dockerfile がダミー値 build-arg デフォルト）。

## 5. 必須 CI ゲート検証（#163 受け入れ条件 5）

スクリプト: [scripts/cd-preflight.ts](../scripts/cd-preflight.ts)（単体テスト: `scripts/cd-preflight.test.ts`）。

- #157 で実測された「ランの結論が success でも verify / image-build が skipped であり得る」
  事実に基づき、**対象 SHA の ci.yml ラン找到後、必須ジョブ（`ci-run-audit.ts` の
  `REQUIRED_JOB_NAMES` と同期）がすべて `success` であることを要求する**。skipped は不可。
- `ci-run-audit.ts` の純ロジック（`auditRunJobs` / `collectRunJobs` / `REQUIRED_JOB_NAMES`）を再利用し、
  判定基準のドリフトを構造的に防止する。
- run-audit との違い: デプロイ preflight には `--allow-skipped` を**持たない**
  （#163 の要求は「スキップでなく actually green」であり、許容経路を設けない）。
- 使い方: `node --import tsx scripts/cd-preflight.ts check --sha <40-hex> [--repo owner/name]`
  （環境変数 `GITHUB_REPOSITORY` / `GH_TOKEN` も解決に使用）。
- 対象 SHA にランが無い・最新ランが未完（in_progress / queued）・必須ジョブが
  success 以外はすべて fail（安全側）。

## 6. リリース手順（アウトライン）【実環境実行は未実施】

正順序（各ステップの実行検証は実環境接続後・人間）:

1. main にマージされ CI が green になる（自動・既存）。
2. `image-release.yml` を main 対象で dispatch → digest を記録。
3. staging デプロイ: `STAGING_AUTO_DEPLOY=true` なら自動（§4.1）、または
   `deploy.yml`（environment=staging, digest, source_sha）を dispatch。
4. staging 検証: app / worker の起動、internal-only 環境からのアクセス、DB 接続
   （DR-IAC-08: staging 初回適用前に #159 の実環境検証 (a)〜(d) が必要・未検証）。
5. production デプロイ: `deploy.yml`（environment=production, **staging と同一 digest**, source_sha）
   を dispatch → GitHub Environment の required reviewers が承認 → デプロイ実行。
6. **ロールバック**: 前回の digest で `deploy.yml` を再実行する（IaC 宣言的経路。
   runbook-iac-execution.md の ARM ロールバック方針と同一思想）。ACA リビジョンの巻き戻しは
   即時だが IaC 状態とズレるため、原則は digest 再デプロイ。
   実環境でのロールバック実行検証は #163 受け入れ条件であり**未実施**（§8）。

## 7. design.md §5 との不整合（記録のみ・要人間の判断）

- 事実: design.md §5 の DR-DEPLOY-01 構成図には Registry として **ACR** が描かれている。
  一方、マージ済み `resource-contract.json` は **GHCR** を pin している。
- 本書の対応: design.md は凍結ドキュメントのため改写しない。contract 準拠で GHCR を推奨案とする（§2.3）。
- 判断案: (a) GHCR 確定 → design.md 図の注記追加（IaC 関連の temporary unfreeze 範囲での小修正）、
  (b) ACR 確定 → contract 変更＋CTO 承認＋本書・ワークフローの registry 差し替え。
  いずれも人間の判断が必要（翌朝 Q&A 対象）。

## 8. 未確定項目（人間の判断・実環境接続が必要）

| 項目 | 状態 | 担当 |
|---|---|---|
| レジストリ確定（GHCR 推奨 / ACR 代替） | 未確定（本書 §2.3・§7） | CTO / 人間 |
| design.md §5 図の注記（ACR→GHCR） | 判断待ち | 人間 |
| GHCR pull を private endpoint 同等の規律で限定するか | 未確定（§2.3 補足） | 人間 |
| Azure OIDC フェデレーション資格情報の作成（staging / production 別） | 未設定 | 人間（実環境） |
| GitHub Environment（staging / production）と production required reviewers の設定 | 未設定 | 人間（リポジトリ設定） |
| Environment スコープ変数（AZURE_CLIENT_ID 等）の設定 | 未設定 | 人間 |
| `STAGING_AUTO_DEPLOY` 変数による自動デプロイ有効化 | 既定 OFF | 人間 |
| ACA の GHCR pull 資格情報（マネージド ID / Key Vault）方式 | 実環境接続時に確定 | 人間 |
| production パラメータの Key Vault reference 実値上書き（runbook §本番適用） | 実環境接続時に確定 | 人間 |
| staging 同一 digest デプロイ確認・app/worker 起動確認（#163 受け入れ） | 未実施 | 人間（Azure 必須） |
| ロールバック手順の実環境実行（#163 受け入れ） | 未実施 | 人間（Azure 必須） |
| staging 初回適用前提の DR-IAC-08 検証 (a)〜(d)（#159） | 未検証 | 人間 |