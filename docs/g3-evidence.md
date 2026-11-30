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
