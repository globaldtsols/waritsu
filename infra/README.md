# infra/ — IaC 基盤（Azure + Bicep）

docs/design.md §5「IaC による環境構築」（提案B・提案C）の実装正本。
要件: NFR01-IaC-01〜03 / NFR03-IaC-01 / NFR05-IaC-01 / NFR06-IaC-01〜03 / AT35〜AT38（docs/requirements.md v1.4 §1.6）。

## 位置づけ（提案C の検証ゲート）

- このディレクトリの Bicep は「Azure にアクセスしない静的検証」が前提。`npm run test:iac` が CI の verify ジョブで実行する。
- What-If は untrusted PR で実行しない。実行する場合も人間の承認後（design.md §5・#157 制約）。
- **実 deploy（az deployment）は未実施**。staging への初回適用前に #159(c)/(d)/(f)、本番適用前には DR-IAC-08 の (a)〜(f) の実環境検証が前提（未検証）。
- 実行手順（What-If・staging／production 適用・実環境検証・ロールバック）の正本は [docs/runbook-iac-execution.md](../docs/runbook-iac-execution.md)。

## ディレクトリ構成（design.md §5 提案B）

| path | 役割 |
|---|---|
| `bicepconfig.json` | Bicep 静的解析設定（core analyzer 有効・重要 rules は error） |
| `contracts/` | クラウド非依存の単一正本。環境変数契約・命名規約・イメージ digest 昇格・環境分離境界 |
| `modules/` | 再利用可能な Bicep モジュール（命名検証・VNet・ACA など） |
| `layers/network.bicep` | 共有ネットワーク層（VNet / App Gateway WAF_v2 private-only / 内部 LB。Front Door は不採用） |
| `layers/data.bicep` | PostgreSQL Flexible Server（public 無効化・runtime/DDL role 分離） |
| `layers/app.bicep` | Container Apps（app / worker。ACA environment は内部のみ・ingress internal） |
| `layers/observability.bicep` | Log Analytics（監視・監査ログ。アラート設計は #160） |
| `environments/staging/` | staging の main.bicep とパラメータ |
| `environments/production/` | production の main.bicep とパラメータ（DR-IAC-08: (a)〜(f) 実環境検証が前提） |

## 環境分離（design.md §5）

staging / production は resource group・Container Apps Environment・PostgreSQL Server・Key Vault・user-assigned identity・IAM 権限で分ける。
秘密値（接続文字列・TOTP・session secret・API key）は IaC に平文で置かず、Key Vault 参照（`@secure()`）のみを environment 層が受け取る。

## 公開エンドポイントを作らない（Q04「公開配置不可」）

- Azure Front Door は不採用（#154 Q3=C）。
- Application Gateway WAF_v2 は **private-only**（public IP を前面に置かない）。
- 内部ロードバランサ + 内部 Container Apps environment（`AppEnvironment` = internal）を正とする。
- ACA の ingress は `internal` のみ。public 公開は NFR05 の外部公開条件を満たす変更として別承認が必要。

`scripts/iac-check.ts` がこの不変条件（public リソース・平文シークレット・命名規約・契約との整合）を静的に検証する。

## ローカル検証

```powershell
npm run test:iac   # Bicep 構文検証（Bicep CLI がある場合）+ 静的契約チェック
```

Bicep CLI は `az bicep install` で取得する（`az bicep build` は deploy を行わない）。CI では Azure 資格情報なしで動作するようフォールバックを備える。