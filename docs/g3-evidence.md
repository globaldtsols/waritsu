# G3 出口項目 証拠インベントリ

作成日: 2026-11-27（PH10 準備）。開発指示書 PH10 出口条件の G3 項目
（**対象版の契約試験・障害注入・Limited preview・rollback／kill switch の実環境実施記録**）
について、モックレベルで済んでいる実施記録と、実環境での未実施項目を正直に仕分けるための台帳。

**凡例**: ✅=実施済み（モック/CI） ⏳=実環境で再実施が必要（人間承認待ち） ✂=未着手

| G3 項目 | モックレベルの証拠 | 実環境での実施 | 状態 |
|---|---|---|---|
| 対象版の契約試験 | `npm run test:contract`（PR #39 で CI 常時化）。モックアダプター契約（検知フック・能力表・replay 一意性含む）が毎回緑。Strata 契約 probe `npm run test:contract:strata`（CI 常時化。未設定環境は SKIPPED・設定時実行） | 選定実ランタイムの対象版に対する契約試験計画の作成・実行。Strata 実終端への probe は実施記録あり（`src/contracts/agent-adapter.ts` 2026-11-28 記録）だが、本番相当構成での正式再実行は未実施 | ⏳ |
| 障害注入 | `npm run test:fault`（PR #35 で CI 常時化）。プロセス kill・切断注入で予約維持・自動再送なし・照合を確認（Issue #11 クローズ済み）。加えて Strata live driver のはしご訓練 `npm run test:runtime:strata`（**偽バックエンドでの訓練**・Provider 500／commit 前 SIGKILL／lease 過期 reclaim の exactly-once を検証） | 実環境での障害注入（実行環境の制約を伴う）。偽バックエンド訓練の手順を実終端に対して再実行することが第一歩 | ⏳ |
| 使用量・上限（AT20/26/33） | `npm run test:usage`（PR #38 で CI 常時化）。台帳・上限警報・監査相関。Issue #12 クローズ | 承認値の実装（#68）は 2026-11-30 実装部反映済み（稼働時間上限マトリクス表 `usage_limit_policies`・engineer 定義版 v2 の Tool 呼出し 5）。残りは実装後の稼働条件実測（2026-12-11） | ⏳（上限値は 2026-11-30 PO 承認済み） |
| rollback／kill switch | `npm run test:kill`（本 PR で CI 常時化）。発動中は claim 停止・新規起動 503・保留コマンドは無傷で解除後に再開。`npm run test:runtime:strata` の S6 で Strata live driver も kill switch で停止・再開することを検証（偽バックエンド訓練）。手順書: [runbook-rollback.md](runbook-rollback.md) | 実環境での発動／復旧訓練（ロールバック訓練含む） | ⏳ |
| Limited preview | 該当なし（モック環境に「限定公開」の概念なし） | 承認済み範囲・対象ユーザーを定義した限定公開の計画と実施記録 | ✂⏳ |
| 残存リスクの人間承認 | 本インベントリ自体が提出物 | 上記 ⏳ 項目の実施記録に基づく PO・CEO 承認 | ⏳ |

## 明示的な境界

- **モックレベルの緑は、実環境の G3 出口条件を満たさない。** 本インベントリは代替証拠ではない。
- 実環境ゲート（PH10/M3）の着手には、開発指示書 PH10 入口条件の **人間承認**（実ランタイム選定の最終承認・接続範囲・認証情報の準備）が必要。起案 Issue: PH10 実ランタイムゲート（残存リスク記録と #36 を参照）。
- モックで検証済みの仕組み（kill switch・障害注入・契約試験・台帳）は、実環境選定後に同じチェックを**対象版に対してそのまま再実行できる**状態にしてある。
- **Strata live driver のはしご訓練（`npm run test:runtime:strata`・2026-12-01 追加）は「偽」OpenAI 互換サーバーに対する訓練であり、G3 の実証証拠ではない。** 検証しているのは driver の振る舞い契約のみ（自動承認しない=HR13、commit fence による exactly-once、SIGKILL 後 lease 過期 reclaim、turn 上限で停止、kill switch 追従、並列 tool_calls は先頭のみ提案、finish_reason 欠落は失敗扱い、応答中の lease takeover で台帳を書かない）。実証は実オンプレ終端（URL・鍵の準備）＋runbook §6 の手順（失効 question 復帰手順含む）で人間立会いのもと実施する。

## G3 実環境実施手順（依頼人向け・2026-12-06 整備）

出口項目ごとの「実施手順 → 記録先」の地図である。実施者（PO）が実測した結果を自筆で上表へ記録するための手順であり、実測の代替でも G3 出口判定基準の変更でもない。**エージェントは上記の実施・承認を代行しない。**

### 0. 前提（エンドポイント設定・進捗書の依頼人 TODO #1）

1. Cloudflare Zero Trust でサービス トークンを発行する（2026-12-06 PO 決定の更新: Cloudflare Zero Trust 不使用のため Cloudflare Access サービス トークンの発行は不要——Issue #94 コメント 7458263201・7458451238 参照。本手順の記述は決定時点より前のものがあり、矛盾する場合は決定を優先のこと）。
2. Strata エンドポイント（base URL `https://llm-harumi-01l.globaldtsols.com/` と API キー）を管理画面（ダッシュボード「管理」メニュー・approver ロール）で設定する。設定は `admin_settings` へ永続化され、Strata ワーカー起動時に環境変数をキー単位で上書きする（反映は次回起動時）。
3. スクリプト直打ちの実測（下記 1・2）は `admin_settings` を読まないため、`.env.local` にも同じ値（`AGENTSTACK_STRATA_BASE_URL` / `AGENTSTACK_STRATA_API_KEY` / `AGENTSTACK_STRATA_MODEL`）を設定して実行する。`.env.local` はコミットしない。（2026-12-27 追随: Cloudflare Access クライアント認証撤去により `AGENTSTACK_STRATA_ACCESS_CLIENT_ID` / `AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET` は不要。）
4. **Azure Key Vault を使う場合の投入前事前検証（2026-12-06 整備・Issue #94 由来・状態は下記注記）** — 実 Key Vault を伴うため単体テストでは代替不可。**design.md §7 が正本**であり、以下は実施用チェックリストの転記である:
   - [ ] (1) マネージド ID に Key Vault の RBAC「Key Vault Secrets User」を付与する
   - [ ] (2) `AGENTSTACK_KEY_VAULT_URL` を設定する（https のみ・`AGENTSTACK_SECRET_BACKEND=azure-keyvault` では必須）
   - [ ] (3) シークレット名誤り（未設定も同様）・Key Vault 取得失敗（認証失敗を含む）・平文 API キー設定（`strata.api_key` 保存／`AGENTSTACK_STRATA_API_KEY`）の各ケースでワーカーが**起動拒否**することを確認する（fail-closed・秘密値をログや画面に出さないこと）
   - 3 項目すべて確認後に driver 初回投入へ進む。
   - 状態注記（2026-12-18）: メカニズム側の検証は開発環境で完了——RBAC 確認（検証は CLI user identity で実施）・`AGENTSTACK_KEY_VAULT_URL` 設定・各ケースの起動拒否・実 Key Vault＋実 Strata エンドポイントでの driver 起動と `/health` 応答確認（秘密値は不出力。詳細は Issue #94 コメント・#94 クローズ済み）。(1) のマネージド ID への RBAC 付与は本番投入先での作業であり、投入時に未了のまま（#126 で追跡）。

### 1. 対象版の契約試験

- 実行: `npm run test:contract:strata`（実終端未設定時は SKIPPED）。対象は Azure エンドポイント・実施時点の `origin/main` SHA。
- 記録: 上表「対象版の契約試験」行の実環境欄へ日付・エンドポイント・SHA・PASS/FAIL/SKIPPED 数を追記。
- 位置づけ: 2026-11-28 の probe（6 PASS／0 FAIL／1 SKIPPED・一時トンネル経由）とローカル終端の記録（7 PASS／0 FAIL／1 SKIPPED）は中間記録であり、本項目の正式再実行を置き換えない。

### 2. 障害注入（実環境）

- 偽バックエンドで訓練したはしご訓練手順（Provider 500／commit 前 SIGKILL／lease 過期 reclaim の exactly-once）を実終端に対して再実行する。手順は [runbook-rollback.md](runbook-rollback.md) §6（リハーサル／実環境での訓練手順）。
- 併せて指示書 PH10「残出口条件」の timeout／結果不明／順序逆転＋台帳整合性、および HR13 provider 側テスト（provider 側 Approve 経路の不存在・非特権 actor の権限昇格拒否）を確認する。
- 記録: 上表「障害注入」行の実環境欄。

### 3. 使用量・上限（AT20/26/33）

- 実装後の稼働条件実測は 2026-12-11 実施予定（Issue #68・進捗書の依頼人 TODO）。結果確認後に上表該当行へ追記する。

### 4. rollback／kill switch

- 発動／効果確認／解除は [runbook-rollback.md](runbook-rollback.md) §1。失効 question からの復帰と Cloudflare Access トークンの失効・ローテーションは同 §6 の operator 手順。（2026-12-27 追随: Access トークン失効・ローテーション手順は廃止）
- 記録: 上表「rollback／kill switch」行の実環境欄（日付・発動／解除結果・§5 の検証チェックリスト実施状況）。

### 5. Limited preview

- 前提: 承認済み範囲と対象ユーザー（Entra ID security groups・2026-11-28 決定）の定義（進捗書の依頼人 TODO・Issue #112）。計画（対象範囲・対象者・期間・監査）を定義した後に実施する。
- 記録: 上表「Limited preview」行に実施記録を新設して追記。

### 6. 残存リスクの人間承認とゲート判定

- 1〜5 の記録（＝進捗書の依頼人 TODO #3・#4）が揃った後に PO・CEO が残存リスクを承認する。承認記録は Issue #114（Issue #40 後続の受け皿）と指示書 G3 行へ書き、G3 合否と PH10 の完了扱いは人間が判定する。

## 実環境実施記録台帳（PO 自記用・2026-12-07 枠整備）

手順 §1〜§5 の項目に対する**実環境実施の記録枠**である（記録先: Issue #113。§6 の残存リスクの人間承認は Issue #114 に記録する）。実施者（PO）が実測後に自記する空欄であり、エージェントによる記入・実施の代替でも、G3 出口判定基準の変更でもない。各枠を記入した上で、上記手順 §1〜§5 の従来どおり上表の実環境欄にも追記すること（両方とも PO の自筆記録）。

### 対象版の契約試験（手順 §1）

| 日付 | エンドポイント／実ランタイム | 対象 SHA | 結果（PASS/FAIL/SKIPPED 数） | 実施者 | 備考 |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

### 障害注入（手順 §2）

| 日付 | エンドポイント／実ランタイム | 対象 SHA | 結果（はしご訓練・timeout・順序逆転＋台帳整合性・HR13） | 実施者 | 備考 |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

### 使用量・上限（手順 §3・Issue #68）

| 日付 | 稼働条件 | 対象 SHA | 計測結果（AT20/26/33 対照） | 実施者 | 備考 |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

### rollback／kill switch（手順 §4）

| 日付 | エンドポイント／実ランタイム | 対象 SHA | 発動／復旧結果 | runbook §5 検証チェックリスト実施状況 | 実施者 | 備考 |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

### Limited preview（手順 §5）

| 日付 | 公開範囲／対象ユーザー | 公開先 | 期間 | 監査方法 | 対象 SHA | 結果（実施状況・不具合対応） | 実施者 | 備考 |
|---|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |  |
