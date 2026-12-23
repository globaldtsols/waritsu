# IaC 実行手順書（What-If・staging／production 適用・実環境検証）

作成: 2026-12-20（依頼者指示「開発した IaC の実行手順をドキュメントにまとめ、README に明記すべき」への対応。PjM／PMO での議論の記録は #157 のコメントを参照）。

> **位置づけ**: 本書は **手順の正本**。2026-12-20 時点で **いずれも未実施** であり、Azure 資格情報・購読・リソースグループが揃った人間オペレータが実行する。
> 制約（DR-IAC-05・#157）:
> - **未信頼の pull request にクラウド資格情報を渡さない**（CI は静的検証のみ）。
> - **What-If の詳細を公開 PR コメント・公開ログ・Issue に出さない**（リポジトリは public）。
> - **適用は人間の明示承認の後** にのみ実行する。本番適用は特に別承認（DR-IAC-08）。
> - シークレット値・接続文字列・実 Azure 出力（What-If を含む）を成果物に含めない。

## 0. 前提条件（実行前にすべて充足させる）

| # | 前提 | 確認方法 |
|---|---|---|
| P1 | Azure 購読へのアクセスとデプロイ用ロール（Contributor 以上＋RBAC 割り当ての権限） | `az account show`・`az ad signed-in-user show` で対象サブスクリプションと役割を確認 |
| P2 | Azure CLI（2.76.0 以上・`--validation-level` 対応）と Bicep CLI（`az bicep install`） | `az version`・`az bicep version` |
| P3 | `npm run test:iac` が green（静的検証・Azure 非接続） | ローカルまたは CI |
| P4 | staging 適用の場合: DR-IAC-08 の **(a)〜(d) の実環境検証** が完了済み（#159）。本番適用の場合: **(a)〜(f)** | `docs/runbook-recovery.md` ほか・#159 の検証記録 |
| P5 | リソースグループの準備（環境別・rg 名は命名規約 `infra/contracts/resource-contract.json` に従う） | `az group create`（人間オペレータが実行） |
| P6 | Key Vault へのシークレット投入済み（`database-url`・`postgres-admin-password` 等。値は本書・リポジトリに書かない） | `az keyvault secret list` で名前のみ確認 |
| P7 | コンテナイメージの digest 確保（`ghcr.io/globaldtsols/waritsu@sha256:<digest>`。tag ではない。DR-IAC-07 の昇格方式） | `ghcr.io` の package 画面または `docker manifest inspect` |

## 1. What-If（適用前の非破壊検証・NFR06-IaC-02）

**実行環境**: デプロイ対象サブスクリプションにアクセスできる人間オペレータの作業マシン。CI では実行しない（DR-IAC-05 2.）。

```powershell
# staging の例。location はパラメータの location 既定値（リソースグループの location）に合わせる。
az deployment group what-if `
  --resource-group <STAGING_RG> `
  --template-file infra/environments/staging/main.bicep `
  --parameters infra/environments/staging/staging.main.json `
  --validation-level ProviderNoRbac
```

- `ProviderNoRbac` は各リソースの読み取り権限のみで完全検証する。書き込み権限は検証されないため、権限不足は適用時に初めて判明しうる（design.md §5 提案C 3.）。
- 出力の取扱い: **要約（リソース追加／更新の件数と重大な差分のみ）を非公開の記録先（Issue 非公開欄・社内資料）に残す**。完全な差分・パラメータ値・IP 等は public な Issue／PR に貼らない。
- 人間の承認: What-If 結果のレビューと **明示的な適用承認** を得てから §2 へ進む。

## 2. staging 適用

前提 P4（(a)〜(d) 実環境検証）と §1 の承認済み。

```powershell
az deployment group create `
  --resource-group <STAGING_RG> `
  --template-file infra/environments/staging/main.bicep `
  --parameters infra/environments/staging/staging.main.json `
  --name waritsu-staging-<yyyymmddhhmm>
```

適用後の確認（公開エンドポイントが作られていないことの証跡化を含む）:

1. `az deployment group show` で deployment state = Succeeded。
2. `az network public-ip list -g <STAGING_RG>` が **0 件**（Q04: 公開 IP を持たない）。
3. ACA environment の `internalLoadBalancingMode` = internal（`az containerapps env show`）。
4. PostgreSQL Server の public network access = Disabled（`az postgres flexible-server show`）。
5. private-only App Gateway FE の到達性: 許可 VNet 内（VPN 経由端末）からのみ 443 が開き、VNet 外から到達不能なことを確認・記録する。

## 3. 実環境検証（#159 の残課題・staging 適用後）

CI の自動検証（DB サービス付き）では補えない実環境の項目。結果は #159 に証跡として記録する（秘密値・実 Azure 出力は含めない）。

| # | 検証 | 手順の要点 |
|---|---|---|
| V1 | (c) runtime／DDL role の権限分離（実 Azure DB） | staging DB に接続し、runtime role での DDL 文（CREATE TABLE 等）失敗と DML 成功を確認 |
| V2 | (d) 実行レベル throttle の実 DB 挙動 | migration 016 台帳を staging DB で使用し、二重起動時の拒否を確認 |
| V3 | 認証4変数の Key Vault 解決（#158） | staging Key Vault に4変数を投入し、`AGENTSTACK_KEY_VAULT_URL` 設定時に web／worker が解決すること・未設定時 fail-closed（503）になることを確認。**値はログに出さない** |
| V4 | secret 取得失敗時の fail-closed（M3 監視） | 誤った Key Vault URL／権限剥奪時に認証不可となること |
| V5 | private DNS／名前解決（#160・waritsu.dev） | Private DNS zone リンク後、許可 VNet 内でのみ解決し、VNet 外から解決不能なことを確認 |
| V6 | TLS 終端（#160） | App Gateway private FE 443 の TLS 接続（証明書は Key Vault 参照方式の検証。N3 決定後に実施） |

### 3.1 事前チェック（ローカル完結・実環境検証の前段）

以下は Azure アクセスなしで実行できる前段チェック。**事前チェックが通っても実環境検証（V1〜V6 本体）は未実施**であり、本表の「済」は前段のみを指す。実環境検証の実施は §0 の前提（人間承認・staging 適用後）に限る。

| # | 事前チェック（済・ローカル） | 実環境のみ（未） |
|---|---|---|
| V1 | `npm run test:ddl`（DB 必須・ローカル Postgres。runtime role の DDL 42501 拒否・DML 成功・`DATABASE_URL_DDL` フォールバックを子プロセス検証）＋ `npm run test:iac`（静的検証） | staging DB への実接続での権限分離確認 |
| V2 | `src/server/db.ts` の advisory lock（`pg_advisory_lock(74820161001)`・二重起動拒否）のコード静的確認＋ `npm run test:throttle` | migration 016 台帳を staging DB で使用した二重起動拒否の実測 |
| V3 | `npm test` の `secret-backend.test.ts` / `auth-secrets.test.ts`（`AGENTSTACK_KEY_VAULT_URL` 未設定時 fail-closed 含む）＋ `npm run test:iac` | staging Key Vault への4変数投入と実解決・未設定時 503 の実測 |
| V4 | 上記単体テスト（解決失敗例外の fail-closed）＋ `npm run test:kill` | 誤 URL／権限剥奪時の実環境 fail-closed |
| V5 | `infra/layers/network.bicep` の静的確認: public IP 参照なし・private frontend のみ（`npm run test:iac`）。**Private DNS zone リソースは IaC 未実装**（§3.1 末尾注記・#160 N4） | zone リンク後の許可 VNet 内のみ解決の実測 |
| V6 | `infra/layers/network.bicep` の静的確認: frontendPort 443＋`tls12-policy`（TLS 1.2 以上）のみ。**httpListeners・証明書参照は IaC 未定義**（#160 N3） | 証明書参照追加後の 443 TLS 接続実測 |

注記（V5/V6）: `docs/design-monitoring-dns.md` §3〜§4 に現状（zone 未実装・listener/証明書未定義）を明記済み。IaC へ Private DNS zone・listener・証明書参照を追加するのは、N3/N4 の決定と人間の承認後の作業であり、本節の事前チェックでは実装しない。

## 4. production 適用（別承認必須・DR-IAC-08）

**staging での検証完了と、人間の明示的な本番適用承認なしには実行しない。**

前提 P4（(a)〜(f) 実環境検証完了）を確認後、§1〜§2 と同じ手順を production 用パラメータで実行する:

```powershell
az deployment group what-if `
  --resource-group <PROD_RG> `
  --template-file infra/environments/production/main.bicep `
  --parameters infra/environments/production/production.main.json `
  --validation-level ProviderNoRbac
# ↓ 人間の承認後に実行
az deployment group create `
  --resource-group <PROD_RG> `
  --template-file infra/environments/production/main.bicep `
  --parameters infra/environments/production/production.main.json `
  --name waritsu-production-<yyyymmddhhmm>
```

- production パラメータのシークレット reference の `<SUBSCRIPTION_ID>`／`<RESOURCE_GROUP>`／Key Vault 名は実構成に合わせて **deployment 時に指定**（`--parameters` の上書きまたは Key Vault 実値のひな型を非公開管理にする）。リポジトリには平文を置かない。
- イメージは **staging と同一の digest** を使う（tag の再ビルドで昇格しない・DR-IAC-07）。

## 5. ロールバック／復旧

- ARM デプロイのロールバック: `az deployment group create --what-if` の差分確認後、問題リソースを個別に修正して再適用する（template は宣言的なので状態を戻す場合は差分のあるリソースのみ操作）。
- DB の復旧: `docs/runbook-recovery.md`（RTO/RPO・リストア手順・migration 復旧）を正本とする。
- 詳細な停止条件・エスカレーションは #154（集約）/#157。

## 6. 記録と証跡

- staging／production 適用の完了記録は #157、実環境検証 V1〜V6 の結果は #159 に残す（秘密値・実 Azure 生出力は含めず、状態と証跡の要約のみ）。
- 費用影響の確認は `docs/runbook-cost-estimate.md`（Azure Budgets 通知案）に従う。