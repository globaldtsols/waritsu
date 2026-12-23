# 監視・TLS・ドメイン・DNS 設計案（#160 / Q04 充足）

作成: 夜間自律開発バッチ v3（T10）

> **位置づけ**: 設計案であり、決定ではない。**実ドメインの取得・公開 DNS レコードの作成・実 TLS 検証は行っていない**。
> 入口構成は DR-IAC-03（Q3=C 条件付き承認: private-only Application Gateway WAF_v2＋内部ロードバランサ・内部 ACA environment。Front Door 不採用）を前提とする。
> ドメイン選定は 2026-12-20 に依頼者が決定済み（**開発・ステージング = waritsu.dev、本番 = waritsu.ai**。承認記録は #154/#160）。ただし「公開 DNS レコードは切らない」（§1・§4）の制約は維持され、両ドメインは **private DNS 解決専用**として扱う。

## 1. Q04（公開配置不可）の充足条件

Q04 を満たす構成の必要条件を以下に固定する（この設計はそれを満たす形にする）:

1. **公開インターネット向けのエンドポイントを作らない**: App Gateway は private-only（`infra/layers/network.bicep` の fe-private 構成に実装済み）。Front Door は不採用（DR-IAC-03）。
2. **名前解決は許可端末からのみ成立する**: 公開 DNS に A/CNAME を切らず、private DNS zone（Azure Private DNS ゾーン、または社内 DNS の forward/reverse 登録）のみで解決する。
3. **到達は許可ネットワーク経路経由のみ**: 社内 VPN／ExpressRoute 等の許可経路から private endpoint・App Gateway private IP へ到達する構成（経路の具体選定は「入口構成」系の人間判断に残す）。
4. **TLS は内部経路上で終端する**: §3。

## 2. 監視

### 2.1 監視対象と検知方法

「Application Insights を作成するだけではアプリ固有のトレーシングは完了しない」ため、対象ごとに検知方法を定義する。

| # | 監視対象 | 検知方法 | 通知先 | 閾値 |
|---|---|---|---|---|
| M1 | worker 停止状態 | worker `/health`（503・kill switch/claim 停止）と `/health/live`（liveness）の切り分け（`docs/runbook-rollback.md` §1.4）を probe で監視。`running` が `claiming_halted` 以外の異常停止を alert | 運用通知先（未定・人間の指定待ち） | 連続 N 失敗（N は未定） |
| M2 | DB 接続・migration 失敗 | `ensureDatabase()` 失敗・migration 例外をアプリログ（Application Insights の依存取得）で検知。worker 起動失敗は起動 probe で検知 | 同上 | 即時 |
| M3 | secret 取得失敗 | `src/server/secret-backend.ts` / `src/server/auth-secrets.ts` の解決失敗例外（#94・#158）をログで検知。fail-closed で認証不可になる事象として扱う | 同上 | 即時 |
| M4 | デプロイ | ACA の revision 切替をイベントとして記録（デプロイ証跡）。失敗 revision は alert | 同上 | 失敗時即時 |
| M5 | 費用の異常増加 | Azure Budgets 通知（`docs/runbook-cost-estimate.md` §3 の案・閾値は未承認） | 同上 | Budgets 閾値（未承認） |
| M6 | 監査・監査チェック | CI run audit（必須チェック済み）と監査ログの既存運用を継続 | PR レビュー経路 | 既存 |

### 2.2 ログ・マスキング

- シークレットの値は **いかなるログにも出さない**（NFR05-IaC-01・#157 の制約）。What-If 詳細も公開経路に出さない（DR-IAC-05）。
- Application Insights の自動採集する依存取得・例外には接続文字列が含まれ得るため、**ログ保存期間・マスキングは未確定**。staging で実データを確認してから確定する（人間判断・未検証）。
- 監視リソース自体は `infra/layers/observability.bicep`（Log Analytics PerGB2018）を基準に構成。Application Insights の追加は IaC への組込み時に判断（未実装・この設計案では「追加候補」）。

## 3. TLS・証明書

- **終端地点**: 公開配置しないため、TLS は **App Gateway（private FE・port 443）上で終端する**。`infra/layers/network.bicep` の appGateway は frontendPort 443＋`tls12-policy`（TLS 1.2 以上）のみ定義済みであり、**httpListeners・証明書参照は未定義**（2026-12-24 整合確認で是正: 従来の「port-443 リスナー定義済み」との記載は不正確）。ACA ingress 上での終端案は採用しない（終端地点は App Gateway のみ）。
- **証明書発行経路**: 内部発行 / BYO / Gateway 管理（Key Vault 管理証明書）のいずれかは **未確認**。入口構成の決定で確定するまで断定しない。
  - 方向性としての推奨案（未承認）: Key Vault に証明書を保管し App Gateway が参照する構成（DR-IAC-04 の Key Vault 利用と整合・秘密値を IaC に置かない）。**これは提案であり決定ではない**。
- 証明書は IaC に平文で含めない（NFR01-IaC-02・Key Vault 参照のみ）。

## 4. ドメイン・DNS

- **公開 DNS レコードは切らない**: `.waritsu` 等の公開 TLD に新規 A/CNAME を作成しない。
- **内部 DNS 案（構成案・選定は未確定）**:
  - Azure Private DNS zone を VNet にリンクし、内部名（例: `<app>.internal.<env>.example>` 相当）で解決する。**Private DNS zone リソースは `infra/` 未実装**（2026-12-24 整合確認: `infra/layers/network.bicep` に zone 定義なし）。V5 のローカル事前チェックは public IP 参照なしの静的確認に限られ、zone リンク自体の実測は未実施。
  - 社内 DNS（既存企業 DNS がある場合）への forward 登録経路は、企業 DNS の運用確認が必要（未確認）。
  - split-horizon（公開と内部で別名）は **不要**（公開エントリを持たないため）。
- **許可端末からのみ解決**: Private DNS zone は VNet リンク先 VNet 内（= VPN 経由の許可端末）でのみ名前解決が成立する。staging で「許可 VNet 外から解決不能」の検証実施を証跡化する（未実施）。
- **ドメイン選定（2026-12-20 依頼者決定）**: 開発・ステージング = **waritsu.dev**、本番 = **waritsu.ai**。
  - 実装方針: 両ドメインの配下に**公開 A/CNAME を切らない**。Azure Private DNS zone（`waritsu.dev` を staging 用 VNet に、`waritsu.ai` を production 用 VNet にリンク）で内部名を解決する。公開 zone を購入・確認する場合は人間の承認後に実施する。

## 5. 未決定事項（人間の判断・#154 で管理）

| # | 事項 | 状態 |
|---|---|---|
| N1 | 監視通知先の指定 | 未定 |
| N2 | 監視閾値（worker 失敗 N 等） | 未定 |
| N3 | TLS 証明書発行経路（内部/BYO/Gateway 管理） | 未確認（入口構成決定に依存） |
| N4 | 内部 DNS の具体方式（Azure Private DNS / 社内 DNS / 併用） | 未確認 |
| N5 | ドメイン名そのもの | **決定済み（2026-12-20・依頼者）**: 開発・ステージング=waritsu.dev、本番=waritsu.ai（§4 参照。private DNS 解決専用・公開レコードは切らない） |
| N6 | ログ保存期間・マスキング詳細 | 未確定（staging 実データ確認後） |
| N7 | Application Insights の IaC 組込み | 未実装（候補） |