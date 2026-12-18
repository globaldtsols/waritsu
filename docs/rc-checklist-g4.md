# G4 判断材料（RC 時点チェックリスト）

作成日: 2026-12-05。基準: `origin/main`（Issue #69 クラウド LLM 月次予算マージ済み時点）。更新: 2026-12-18（§4 秘密値の保管行に #94 の実環境検証完了・Issue クローズを反映）。更新: 2026-12-06（§2 行 1 の #48 設計承認を反映・§2 行 3/4/7 の記録先を Issue 正本化 #113/#114/#117 へ切替・§2 行 6 の Cloudflare トークン発行記述を 2026-12-06 決定に整合へ是正）。

> **位置付け**: 本書は Release Gate G4（本番運用可否の判断、要件 v1.3）の**判断材料**であり、ゲート通過の記録ではない。G4 は現行 PH 体系で未分割であり、着手前にフェーズ追加の CTO 承認が必要（[フェーズ計画・ゲート管理書](development-phase-gates.md)「Release Gate 対応」表・旧称「開発指示書」）。ゲート通過・本番採用の判断は人間（PO・CEO）のみが行う。M2-H R0 運用承認の最終確認（依頼人 TODO）は G2 合格の継続事項であり、G4 前提の追加条件ではない。

## 1. 状態概要（事実）

| Gate | 状態 |
|---|---|
| G0 | 合格（2026-11-27。但し書きは 2026-12-03 解消） |
| G1 | 合格（2026-11-27） |
| G2 | 通過判定合格（2026-12-03。人間 CTO 承認 2026-12-04 反映） |
| G3 | 進行中（実環境実施と g3-evidence 記録は PO 側で継続） |
| G4 | 未着手（本書が判断材料） |

実装完了済みで本番判断材料となる機能（いずれもレビューゲート指摘ゼロ APPROVE＋CI green でマージ済み。記録の正本は PR 本文と git 履歴）:

- 管理画面からの Strata エンドポイント・Cloudflare Access サービス トークン設定（#94、PR #97）
- Tool 承認有効期限（ピン中定義版ごとの TTL）（#81、PR #100）
- クラウド LLM 月次予算（既定 100,000 円／ワークスペース・UTC 暦月・`cost_jpy` 台帳・管理者設定・warn→allow/deny・deny で session blocked・claim 側除外）（#69、PR #101）

## 2. G4 着手・通過前提の人間ゲート（エージェントは代行しない）

| # | 項目 | 所在 |
|---|---|---|
| 1 | ~~#48 設計 v0（単一ロール）の人間承認（PH10 入口条件）~~ **完了（2026-12-06・PO。承認記録は Issue #48 の承認記録コメント 7453051866・設計は design.md §7 2026-12-06 項・設定手順は runbook-idp-setup.md）**。Phase 1 実装・E2E／契約試験は PR #105 で実施、ロール×provider 許可マトリクスも PO 承認済み（コメント 7455405312）、Issue #48 クローズ済み。フォローアップ #106（緊急ログインの正式化）は別 Issue | Issue #48 |
| 2 | 2026-12-11 稼働条件実測の結果確認（PH8 完了扱い保留の解消） | Issue #68 |
| 3 | G3 出口項目の実環境実施記録（対象版の契約試験・障害注入・Limited preview・rollback／kill switch）と g3-evidence 補記 | Issue #113（Issue #40 後続の受け皿）・指示書 G3 行 |
| 4 | 実施後の残存リスク承認（暫定 PO・CEO） | Issue #114（Issue #40 後続の受け皿） |
| 5 | ~~認証ハードニング方針の決定~~ **決定済み（2026-12-06・PO。記録は Issue #85 コメント 7453916312・design.md §7）**。残は実装タスク（PH・ゲート割当未定・CTO 承認制） | Issue #85 |
| 6 | 管理画面での実運用設定（Cloudflare サービス トークン発行は 2026-12-06 PO 決定により不要——Issue #94 コメント 7458263201・7458451238 参照。反映は Strata ワーカー次回起動時） | 進捗書「依頼人の TODO」#1 |
| 7 | M4 運用採用判断そのもの（G4）と、先行するフェーズ追加の CTO 承認 | 指示書「Release Gate 対応」・Issue #117 |

## 3. 受け入れ済み繰り越し事項（レビューゲート minor・別対応）

以下は実装レビューゲートで major 化されず「別作業へ繰り越し」として受け入れられた指摘。G4 判断時に再検討する。

**トリアージ結果（2026-12-07・Issue #118・PO 指示はトリアージ＋文書対応）**: 5 項目中、Architect・Escalation の 2 項目は文書対応／既存文書での充足確認で対応済み（§3 表の扱い列参照）。（「管理者ロール」定義を §4 に明文化。）残る 3 項目（PSE・CTO・QA）は G4 再検討（#117）まで保留。コード変更を伴う 2 副項目（管理画面 GET の records 件数表示・ApiError レイヤリング）は次期イテレーションへ繰り越し（個別起票は G4 判断時に要否を再評価）。

**再確認（2026-12-17・#118・夜間自律バッチ）**: 繰り越し 5 項目を 1 項目ずつ実装・テストと突き合わせて再判定した。判定は **① records 件数表示＝対応済み**（非破壊の追加フィールドのみで実施。2026-12-07 の「次期 UI イテレーションで一括」は、UI 側の変更が既存 E2E（`scripts/e2e.ts` は予算パネルを参照しない）と公開 API 契約を壊さない追加のみで完結するため前倒しした。判断記録は Decision **NJD-001**・Issue #118）、**② ApiError レイヤリング＝変更不要**（`src/server/api.ts` の `errorResponse()` が既に単一の変換口）、**③ QA 2 副項目＝①は対応済み・`responding` dedup は繰り越し時点で既に検証済み**（記述の事実誤り。commit `417e74a`・2026-11-26）、**④ PSE＝保留維持**（§4「計測前提」に再レビュー条件を明記）、**⑤ CTO＝保留維持**（G4 で再検討）である。

| 担当 | 内容 | 扱い |
|---|---|---|
| PSE | ワークスペース-Level 超過（解放済み session 由来のコスト）は予算強制の候補外 | **保留（#118 トリアージ 2026-12-07）**: プロバイダ単価の計測接続（HR14-05・§4 計測前提）に依存するため接続前に実施不可。G4（#117）で再レビュー |
| Architect | runbook 注記・管理画面 GET の records 件数表示・ApiError のレイヤリング・「管理者ロール」定義の明文化 | **#118 トリアージ（2026-12-07）**: runbook 注記→§4 運用 notes で充足確認、管理者ロール定義→**対応済み（§4 参照）**。records 件数表示・ApiError レイヤリング→コード変更のため保留（G4 再検討・次期 UI イテレーションで一括）。→ **2026-12-17 再確認（#118）**: 4 副項目すべて**対応済み**。records 件数表示→`GET /api/v1/admin/settings/budget` の `usage.recordCount`（追加フィールドのみで後方互換）と管理画面の件数表示で充足（§4 運用 notes 参照）。ApiError レイヤリング→`src/server/api.ts` の `errorResponse()` が例外→HTTP の単一の変換口として既に集中実装済み（#14/#16）。変更なし |
| CTO | 破損設定行の fail-open 降格挙動 | **保留（#118 トリアージ 2026-12-07）**: 既存 `requireStoredTimeoutMs` と同一方針を維持し G4 で再検討。補足: #116（TTL 管理 UI・2026-12-07 実装）で TTL オーバーライドの破損行は worker 起動時＋消費経路 fail-fast を採用し、方針は収束方向 |
| Escalation | 警告期限切れ時の運用 notes・kill switch 経路の文書化 | **既存文書で充足（#118 トリアージ 2026-12-07）**: kill switch 経路→[runbook-rollback.md](runbook-rollback.md) §1（キルスイッチ）＋§6（Strata live driver 運用・監視）における監視との区別（TCP 接続不能＝プロセス停止／HTTP 503＝kill switch 発動）、警告期限切れ時の運用 notes→§4「予算警告は永続除外」（解除は人間の allow 判断または運用による session 解除操作） |
| QA | `responding` 状態の dedup 未テスト・予算 API ルートの HTTP レベル統合テスト未実施 | **保留（#118 トリアージ 2026-12-07）**: 既存 strata ルートと同一方針（机上・スクリプト検証で担保）を維持し G4 で再検討。HTTP レベル統合テストが必要と判断された場合のみ個別起票。→ **2026-12-17 再確認（#118）**: ①`responding` dedup は**繰り越し時点で既に検証済み**——`scripts/interaction-check.ts`（`npm run test:interaction`・CI の Interaction check ステップ）が同時回答の 202/409 排他・敗者側メッセージ・command 一件化・`responding` 遷移・同時判断の排他・冪等再実行・鍵再利用/他 request 共有時の 409（生 PG エラーの漏出不含）を検証（導入: commit `417e74a`・2026-11-26、本トリアージより過去）。繰り越し記述は事実と不一致だった。予算再警告の dedup も `scripts/usage-check.ts` で担保済み。②予算 API ルートは**対応済み**——`src/app/api/v1/admin/settings/budget/route.test.ts`（403/401・DB 非依存）と `scripts/usage-check.ts` §7 の HTTP レベル検証（`recordCount` 含む）を追加 |

## 4. 運用 notes（G4 判断・運用開始時の留意点）

- **予算警告は永続除外**: `request-budget-month-*` 警告が open/responding の間、および deny 後の blocked 中は、判断系以外の command を claim しない（自動進行復帰の防止）。解除は人間の allow 判断または運用による session 解除操作が必要。
- **計測前提（HR14-05）**: 当月の `cost_jpy` 記録が 0 件の間、「予算内」とは扱わない（強制しない）。プロバイダ単価の計測接続時にこの方針の再レビューが必要。0 件か否かは `GET /api/v1/admin/settings/budget` の `usage.recordCount`（当月 UTC 暦月の `cost_jpy` 記録件数）と管理画面の表示で確認できる（2026-12-17 追加・#118）。
- **ワークスペース-Level 超過の扱い（#118 トリアージ 2026-12-07・2026-12-17 再確認）**: 解放済み session 由来のコスト（PSE 項目）は現行の予算強制の候補外である。`enforceBudgetLimits` は `usage_records` の当月合計と予算上限の比較のみを行い、session の解放状態は参照しない。これを **プロバイダ単価の計測源（HR14-05 の計測前提）への接続を再レビュー条件**とする——単価源が接続され `cost_jpy` 記録が実測値になる時点で、解放済み session のコストが-workspace 集計に混入する経路と、それを予算判定に含める是否を併せて再評価する（G4・#117）。接続前の実装は行わない。
- **設定の厳格検証**: `admin_settings` の予算上限は `/^\d+$/` 整数のみ受け入れる。DB 直編集の破損行は worker 起動時に fail-fast する。
- **秘密値の保管**: `admin_settings` の秘密値（API キー・Access サービス トークン）は現行 DB 平文保持。2026-12-06 PO 決定によりシークレット管理 PaaS（Azure Key Vault / AWS Secrets Manager 等・ローカル Compose は DB 許容）への移行を確定済み（Azure Key Vault 対応は PR #109 で実装マージ・実環境検証 2026-12-18 完了・Issue #94 クローズ済み。決定記録は Issue #94 コメント 7453917451）。
- **予算上限の変更**: 管理画面（approver ロール）から変更でき、変更は監査イベントとして記録される。
- **「管理者ロール」の定義（#118 トリアージ 2026-12-07 で明文化）**: 本チェックリストおよび予算・承認設定・管理 API の文脈における「管理者ロール」とは **approver 権限**を指す——ローカル管理者アカウント（`AGENTSTACK_ADMIN_USERNAME`・緊急ログイン）または権限台帳で `role=admin` に解決される IdP アクター。`operator` は含まない。即時性の範囲には注意: 台帳側の剥奪は**台帳管理 API**（`idp-group-mappings`・`role-provider-allowlist`・[runbook-idp-setup.md](runbook-idp-setup.md) §4）でのみ live 照合により即時 403 となる。その他の管理 API の actor はセッション トークンから解決されるため、ロール変更は**次ログイン時**に反映される（即時反映が必要なら #85 のセッション失効 UI・シークレットローテーションで緩和可能）。

## 5. 検証ベースライン（RC 時点・実行済み）

- `npm run typecheck` / `npm test`（109 テスト） / `npm run test:usage` / `npm run test:integration` / `npm run build` — すべて main 相当のコードで green。
- CI（PR #101）: typecheck / unit / integration / build / e2e (Chromium) pass。
- E2E flake（#54）は既知の CI 品質課題（ゲート阻塞ではない）。

## 6. Rollback

本番投入後の復帰手順は [runbook-rollback.md](runbook-rollback.md) を正本とする。予算機能の状態は DB マイグレーション（015 の `cost_jpy` 台帳・013 の `admin_settings` 予算行）と `admin_audit_log`、TTL（014・#81）は migration のロールバックで復元するため、ロールバック時はマイグレーションの適用状態と設定行を確認する。
