# Runbook: 復旧・バックアップ演習手順（#162 / NFR03-IaC-01）

作成: 夜間自律開発バッチ v3（T9）

> **位置づけ**: 手順書の骨子である。**ローカル復旧演習は実測済み**（§7.2 参照・RTO 23.9秒・RPO 0行損失）。
> RTO／RPO の承認済み値は未確認（Q05・`docs/requirements.md` §1.8 の承認記録なし）。
> 捏造を避け、数値は「未確定（人間承認待ち）」のまま記載する。
> デプロイのロールバック（前 revision への戻し）は既存 `docs/runbook-rollback.md` が正本。
> 本書はそれと重複せず、**DB リストアと migration 復旧**、**IaC 再構築**を扱う。

## 0. 手動手順と自動化手順の区別の記号

- `[手動]` = 人間が実行（Azure 実操作はすべて人間の承認経路で実行する）
- `[自動化]` = 既存スクリプト／CI／IaC で機械的に実行・検証できるもの

## 1. バックアップ／リストア（PostgreSQL Flexible Server）

### 1.1 バックアップ方式（設定案・未確定）

| 項目 | 方式 | 状態 |
|---|---|---|
| 自動バックアップ | Azure 標準の自動バックアップ（`infra/layers/data.bicep` の postgresServer 設定に連動） | 設定案 |
| 保持期間 | 未確定（Q05 系・人間の判断） | **未確定** |
| PITR | PostgreSQL Flexible Server の point-in-time restore | 方式のみ確定・挙動検証は未実施 |
| リストア先 | 同一サーバーの別データベース、または別サーバーへのリストア | 演習で確定 |

### 1.2 リストア手順

- `[手動]` 1. Azure portal / az CLI で対象サーバーの PITR リストア（か自動バックアップからのリストア）を指定し、**別名の新規サーバー**として復旧する（本番サーバーへの直接上書きはしない）。
- `[手動]` 2. リストア完了後、`DATABASE_URL` を新サーバーに向け替えた検証用接続でアプリを起動（`AGENTSTACK_SECRET_BACKEND` は staging 構成に従う）。
- `[自動化]` 3. 整合性確認: `npm run test:integration`（DB 必須）を新サーバー向けに実行し、主要テーブル・migration 履歴（`schema_migrations` 相当の apply 記録）の整合を確認する。
- `[手動]` 4. 演習結果（時刻・手順・結果・課題）を #162 に証跡化する（公開リポジトリに実データ・接続文字列を出さない）。

## 2. migration 復旧

前提: DDL 権限と runtime 権限の分離は #159(c) で実装済み（`DATABASE_URL_DDL`・`npm run test:ddl`）。実環境での権限分離検証は未実施（#159）。

- `[手動]` 1. 復旧先 DB が旧スキーマ state（migration 履歴と実テーブルの差分あり）になる情况を想定し、まず `schema_migrations` の apply 記録と実テーブルを照合する。
- `[自動化]` 2. アプリ起動時に `ensureDatabase()`（`src/server/db.ts`）が未適用 migration を自動実行する。migration は版番号順・トランザクション適用の冪等な実装（`migrations/` 配下）に依存する。
- `[手動]` 3. DDL 権限分離モードでは `DATABASE_URL_DDL`（migration 専用接続）を設定して起動し、runtime プールが DDL 権限を持たないことを確認する（検証: `npm run test:ddl`・実環境検証は #159）。
- `[手動]` 4. **復旧中・復旧直後の worker 起動禁止**: kill switch（`AGENTSTACK_KILL_SWITCH=1`・`docs/runbook-rollback.md` §1）を先に有効化し、worker が claim しない状態で migration を完了させる。kill switch と migration 完了の整合は `scripts/kill-switch-check.ts` の CI 検証を参照。
- `[手動]` 5. 整合性確認後、kill switch を解除して通常運用に戻す。

## 3. IaC 側の復旧（環境の再構築）

- `[自動化]` `infra/` の Bicep のみで staging 環境を再構築する。破棄 → 同一パラメータ（`infra/environments/staging/staging.main.json`）で再適用し、差分ゼロを確認する。
- `[手動]` What-If の差分確認（`az deployment group what-if`）は**非公開の承認済み経路**でのみ行う。What-If 詳細を公開 PR・Issue・ログに出さない（#157 の制約・DR-IAC-05）。
- 証跡: 再構築の成否と差分ゼロの結果を #162 に記録する。

## 4. Resource lock・削除防止の運用

- `[手動]` 削除防止 lock（`Microsoft.Authorization/locks`）を本番リソースグループに付与する構成案（CanNotDelete）。staging には付与しない（演習の破棄→再構築を妨げないため）。
- lock 解除の経路と承認者: 人間の明示承認（#154 のゲート運用に従う）を要する。**lock の付与・解除は IaC に含めず、緊急操作として人間が実行する**（IaC に含めると再構築の自動化と衝突するため）。

## 5. RTO／RPO 照合表

**承認済み値が存在しないため、未確定のまま記載する（捏造しない）。**<br>ローカル演習 §7.2 の実測値は、承認済み値ではない（下記の通り、自動バックアップ間隔の確定には人の承認が必要なため）。

| 指標 | 承認済み値 | 演習で計測する値 | 照合結果 |
|---|---|---|---|
| RTO（復旧時間目標） | 未確定（Q05・人間の判断） | **23.9秒**（バックアップ開始〜復元＋整合性確認完了、§7.2 実測） | ローカル実測済み |
| RPO（復旧点目標） | 未確定（Q05・人間の判断） | **0 行損失**（復元データが元データと完全一致、§7.2 実測） | ローカル実測済み |
| 自動バックアップ間隔 | 未確定 | 設定値の記録 | 演習後 |

## 6. 演習の失敗時判断基準

- `[手動]` リストア・migration 復旧のいずれかが失敗した場合: **その演習は失敗として #162 に記録し、G4 判断には使わない**。失敗 reasons（手順起因／環境起因／製品起因）を切り分けて Issue 化する。
- `[手動]` 同一原因で 3 回失敗した場合は演習を中断し、#154 に Decision 記録（判断内容・代替案・人間承認要否）を残す。
- `[自動化]` migration 自動実行の失敗はアプリ起動を止める（`ensureDatabase()` の例外伝播）ため、部分適用 state でworker を起動しない。復旧は §2 の手順に戻る。

## 7.1 ローカル復旧演習の試行記録（2026-12-24）

Postgres コンテナによるバックアップ／リストアと migration 復旧の実測を試みたが、**blocked（未実施）**。原因: 本環境に Docker CLI・`psql`／`postgres` バイナリが無く、`.env.local`（`DATABASE_URL`）も存在しない。`npm run test:ddl`／`npm run test:integration` は `.env.local: not found` で即時終了する（`scripts/ddl-separation-check.ts` は `DATABASE_URL` 未設定で throw する設計）。バックアップ／リストアの実測値（手順・所要時間・整合性確認結果）は得られていないため、§5 の照合表は「未確定」のまま変更しない。実測条件: ローカル Postgres（または Docker）＋`DATABASE_URL`（superuser/CREATEDB+CREATEROLE 権限の role）がある環境での再試行。

## 7.2 ローカル復旧演習の実測記録（2026-12-25、ND-20251225-02）

Docker・`psql` 不在のため、ND-20251225-02 のフォールバックとして `embedded-postgres`（PostgreSQL 19.0、`@embedded-postgres/windows-x64`）を使い、ローカルでバックアップ／復元とマイグレーション適用を実測した。

| 項目 | 実測値 |
|---|---|
| スキーマ・マイグレーション | `db/schema.sql` + `db/migrations/002–019`（全19ファイル）を適用し、33テーブルを作成 |
| バックアップ | 33テーブルを COPY 形式でバックアップ（`BACKUP_MS=7234`） |
| 復元 | 新規クラスタへ復元＋整合性確認 `RESTORE_MS=16637` |
| **RTO** | **23.9秒**（バックアップ開始〜復元＋整合性確認完了、7234ms + 16637ms） |
| **RPO** | **0 行損失**（`audit_events`・`tasks` のシード行が復元後に完全一致） |
| 全実行時間 | `TOTAL_MS=36988`（初期化・シード含む） |
| 整合性確認 | 復元後の `audit_events` シード行・`tasks` 行を確認（完全一致） |

備考:

- `embedded-postgres` には `pg_dump`／`psql` が含まれないため、単一ユーザーモード（`postgres --single`）の `COPY ... TO/FROM STDIN` でバックアップ／復元を実施した。
- `.env.local` は作成しなかった（git add もしない）。
- 本実測はローカル演習であり、Azure PITR の実測ではない。承認済み RTO／RPO 値の確定には人間承認が必要である。

## 7. 未実施・未検証事項（残留）

| # | 事項 | 扱い |
|---|---|---|
| R1 | 実演習（リストア・migration 復旧・IaC 再構築） | 未実施（Azure 後・#159/#162） |
| R2 | RTO／RPO／保持期間の承認 | 未承認（Q05・人間判断） |
| R3 | minor version 差異（ローカル 16.6 と本番）での復旧成立確認 | 未検証 |
| R4 | 証跡の保存経路（非公開の承認済み経路） | 未確定 |