# Runbook: 費用見積り骨子と予算統制（#161 / NFR05-IaC-01）

最終更新: 夜間自律開発バッチ v3（T8）

> **位置づけ**: これは「骨子」である。Azure リージョン・SKU・スケール設定は未確定のため、
> 確定費用は算出しない。本ドキュメントの数値はすべて **推測**（根拠付き）であり、
> 確定済み値は一切含まない。実測できる範囲はリージョン/SKU 確定後に差し替える。
> 実際の Azure Budgets 作成は行っていない（Azure 実アクセス禁止のバッチ制約）。

## 1. 前提

- 決定済み: クラウド = Microsoft Azure、IaC = Bicep（#154 Q2=A）。
- 未確認: リージョン・SKU・費用閾値・SLO・RTO・RPO（Q05、`docs/requirements.md` §1.8）。
  **承認記録が無いため、閾値は人間判断として保留する**（このドキュメントで確定しない）。
- 事実制約: **Azure Budgets は通知のみで消費を停止しない。** 超過時の止めは人間の判断経路で行う。

## 2. 環境別コスト項目（T5 リソース構成と対応）

`infra/layers/` のリソース定義に対応する項目。`[根拠]` = リポジトリ内の確定した構成、
`[推測]` = 公開価格からの概算（要 Azure 価格計算での検証）。

### 共通（staging / production とも）

| # | リソース | 構成の根拠 | 課金形式 | 月費用の扱い |
|---|---|---|---|---|
| C1 | Application Gateway WAF_v2（private-only） | `infra/layers/network.bicep` appGateway | 時間課金 + ワーキングセット数 | [推測] WAF_v2 は固定時間課金で月次ベースが最大のコスト項目。リージョンにより単価が異なるため range でのみ扱う |
| C2 | PostgreSQL Flexible Server | `infra/layers/data.bicep` skuName=`Standard_D2ds_v5` / General_Purpose | vCore・ストレージ・バックアップ | [推測] D2ds_v5 は一般用途 2 vCore。ストレージ/バックアップは実データ量依存で未確定 |
| C3 | Log Analytics ワークスペース | `infra/layers/observability.bicep` sku=`PerGB2018` | 取り込み量・保持量従量 | [推測] 取り込み GB 数依存。初期は低いがクエリログで増え得る |
| C4 | 内部ロードバランサ | `infra/layers/network.bicep` internalLb | 時間課金（ルール数） | [推測] 内部 LB は App Gateway 比で小型 |
| C5 | ACA（web / worker containerApps + managed environment） | `infra/layers/app.bicep` | vCPU・メモリ消費時間 | [推測] 現行コンテナ消費からの外挿。スケール設定確定後に算出 |
| C6 | VNet / サブネット / Private Endpoint | `infra/layers/network.bicep`, `data.bicep` | ほぼ無料（PE のみ時間課金） | [推測] 少額だが PE 数を数える |
| C7 | Key Vault | 契約: `infra/contracts/environment-contract.json`（waritsu-staging-kv / waritsu-prod-kv） | 操作 + シークレット保持 | [推測] 操作単価従量。認証4変数+既存 secret で少量 |

### 環境別の差

| 項目 | staging | production |
|---|---|---|
| 台数 | 各リソース 1 基（最小構成） | 各リソース 1 基 + HA 要件確定時は App Gateway / LB / DB のスケールが必要 |
| スケール | ACA min replicas = 1 想定 [推測] | DR-IAC-08 (a)〜(f) 充足と SLO 確定後に決める（未確定） |
| 合計の扱い | 最小構成で上限压低 | staging × 2〜3 倍を上限レンジの目安 [推測・根拠なし] |

**数値を出さない理由**: リージョン・SKU・スケールが未確定で、確定値の捏造は受け入れ基準
（「根拠が記録される」「推測と区別される」）に反する。SKU 確定時に本表的項を価格計算で埋める。

### 2.1 推定式（SKU 候補・推測のみ）

リージョン未確定のため、以下はすべて **推測** ラベル付きの骨子である。数値は確定値として書かない。
推定式は `SKU 候補 × 単価 × 数量` の形で表す（単価は月額・リージョン依存）。

| # | リソース種別 | SKU 候補（未確定） | 推定式（月額・推測） |
|---|---|---|---|
| C1 | `Microsoft.Network`（Application Gateway） | `WAF_v2`（Standard_v2 / Standard_v2 SKU 候補） | WAF_v2 SKU 候補 × 単価（推測: $100〜$200/時間帯換算の月額 $72〜$144） × 数量 1 |
| C2 | `Microsoft.DBforPostgreSQL`（Flexible Server） | `Standard_D2ds_v5`（General_Purpose・2 vCore、推測） | Standard_D2ds_v5 SKU 候補 × 単価（推測: $40〜$80/月） × 数量 1 + ストレージ（推測: $0.12/GB/月） × 容量（推測: 32 GB） + バックアップ（推測: ストレージ量の約10%） |
| C3 | `Microsoft.OperationalInsights`（Log Analytics） | `PerGB2018`（推測） | PerGB2018 SKU 候補 × 単価（推測: $2.30/GB/月） × 取り込み量（推測: 1〜5 GB/日 × 30日） |
| C4 | `Microsoft.Network`（内部ロードバランサ） | `Standard`（推測） | Standard SKU 候補 × 単価（推測: $18/月） × 数量 1 + ルール単価（推測: $4/月/ルール） × ルール数（推測: 1） |
| C5 | `Microsoft.App`（ACA web / worker） | `Consumption`（推測） | Consumption SKU 候補 × vCPU・メモリ消費時間単価（推測: vCPU $0.000014/s・メモリ $0.000005/GBs） × 消費量（推測: min replicas 1 × 利用率） |
| C6 | `Microsoft.Network`（VNet / PE） | `Standard`（推測・VNet は無料） | Standard SKU 候補 × 単価（推測: $3.25/月/PE） × Private Endpoint 数量（推測: 3〜5） |
| C7 | `Microsoft.KeyVault`（Key Vault・契約: `infra/contracts/environment-contract.json` の `keyVault`） | `Standard`（推測） | Standard SKU 候補 × 操作単価（推測: $0.025/1,000 操作） × 操作数（推測: 1,000〜10,000/月） + シークレット保持単価（推測: $0.03/シークレット/月） × 保持数（推測: 4〜8） |

`scripts/iac-check.ts` の網羅性チェック（項目 8）が、`infra/layers/*.bicep` のリソース種別
（`Microsoft.App` / `Microsoft.DBforPostgreSQL` / `Microsoft.Network` / `Microsoft.OperationalInsights`）と
Key Vault 契約（`Microsoft.KeyVault` / `keyVault`）が本表に記載されていることを静的に照合する。

## 3. Azure Budgets 設定案（作成は行っていない）

リージョン/SKU 確定後に作成する。構成の正は以下（実行は人間承認後）。

- スコープ: リソースグループ単位で **環境別に 2 budget**（`waritsu-staging-rg` / `waritsu-prod-rg`）。
- 通知しきい値案（**未承認・人間の判断保留**）:
  - staging: 実績 50% / 80% / 100% で通知我知。
  - production: 実績 50% / 90% / 100% で通知我知。
  - 根拠: 閾値 100% は「超過＝即時人間判断」の合図として必須。50% は早期 Warning。90/80 の差は本番の誤通知抑制目的 [提案]。
- 通知先: 現状の未承認事項。実在する通知先（メーリングリスト or Teams 先）を人間が指定するまで `actual` 値は書かない。
- 期間: 月次（今月分）で開始。四半期運用は実績が蓄積された後に再検討。

## 4. 超過時の人間判断フロー（Budgets = 通知のみのため必ず必要）

1. **検知**: Budgets 通知（メール/Teams）到達、または月次コストレビューで検知。
2. **トリアージ（24h 以内）**: 対象者が「想定内（既知の増減）」か「想定外」を判定。
   想定外の場合は #161 に差分を記録し、進捗文書は原地更新のルールに従って更新する。
3. **縮小判断**: 想定外なら、縮小候補（ACA min replicas、App Gateway SKU、DB SKU）を特定し、
   IaC 変更 PR を作成してレビューゲートを通す。**直接 Azure 側で縮小しない**（IaC が正本）。
4. **停止判断（最終手段）**: 縮小でも抑制できない場合のみ、人間が停止を承認。
   kill switch（`AGENTSTACK_KILL_SWITCH`）は環境停止の一次手段。
5. **記録**: 判断・縮小・停止のすべてを #161 と `docs/development-progress.md` に記録。

## 5. 差分レビュー周期（案・未承認）

- 月次: Budgets 実績と本ドキュメント §2 の推測レンジを照合し、乖離 ≥ 20% なら再見積り [提案]。
- デプロイごと: What-If 差分（将来の IaC 変更時）に見積り影響を添える。

## 6. 未決定事項（人間の承認が必要）

| # | 事項 | 状態 |
|---|---|---|
| D1 | リージョン・SKU・スケール設定 | 未確定（#154） |
| D2 | Budgets 閾値の承認 | 未承認（本ドキュメントは案） |
| D3 | 通知先の指定 | 未定 |
| D4 | 費用閾値・SLO・RTO・RPO（Q05） | requirements §1.8 で未確認 |
| D5 | 価格の検証 | SKU 確定後に Azure 価格計算で実施 |