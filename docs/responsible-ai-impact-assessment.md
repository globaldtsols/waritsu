# Responsible AI Impact Assessment（v1.0・レビュー承認済み）

> **本書はエージェントが起草したドラフト（v0.1・作成 2026-11-27）で、2026-11-27 にユーザー（意思決定者）の
> レビューにより v1.0 として承認された（Q07）。**
> G0 出口条件（Product Owner・業務責任者・Security/Privacy 担当によるレビュー完了）は Product Owner **Takashi Inaba（PO・CEO）** の正式署名（2026-11-27・§9）で充足（業務・Sec/Privacy ロールは PO・CEO に一任、§9 に記録）。
> intended use／Runtime／Tool／Channel／Risk 境界変更時は再レビュー（§7）。

## 1. Intended use（意図した用途）と範囲外

- **用途**: 複数 AI エージェント（max 5 枠）の作業を人間が**監督・承認・復旧**するためのローカル運用基盤。
  要求→Task→Session→成果物版→検証→人間判断の連結と、Human Approval ゲートによる副作用制御。
- **現時点の運用範囲**: ローカル（Docker Postgres + localhost）のモック検証環境。実 Provider・実外部送信なし。
- **範囲外（現状明示）**: 本番副作用の実行、外部配信、複数組織運用、実認証下の運用、Unattended（人間不在）運用。
  範囲外を有効化する Each 変更は、本節の更新と再レビューを要する（要件§1.8 Q07 更新条件）。

## 2. Stakeholder（利害関係者）

| 主体 | 被る影響 | 関与点 |
|---|---|---|
| 運用者・承認者（人間） | 判断負荷、誤認のリスク | interaction 判断、レビュー、handoff 反映 |
| Task 依頼者／業務責任者 | 成果物品質・費用・遅延 | 要件版承認、Q05 数値設定 |
| レビュー対象の最終受取人 | 誤った成果物・誤送信の被害 | UC02 の人間確認経路 |
| 監査・コンプライアンス | 証跡の完全性 | audit event・handoff 版数・冪等台帳 |
| Runtime/Provider 提供者 | 誤用時の責任分散 | 契約試験（PH9）・能力表 |

## 3. Failure mode（想定失敗モード）と現在対策

| 失敗モード | 現対策（実装済み） | 残存リスク／対策予定 |
|---|---|---|
| 無承認の副作用実行 | Tool 実行は permission/budget interaction と actionDigest 束縛で承認必須（P12） | Provider 側自己承認は境界実装で拒否（PH7/#11） |
| 冪等キーなし再送 | commands 台帳＋payload hash で 409/リプレイ判別（統合テストで 23505→409 を確認済み） | 外部配信併用時は「結果不明」の扱いを再定義（Q03） |
| 二重実行・5 枠超過 | slot_number 1..5 CHECK＋予約トランザクションで構造的に防止 | 障害注入での確認は PH7 |
| stale 稿の上書き（handoff） | expectedVersion CAS＋取り込み案内（#15 原因別日本語案内、E2E 済み） | 多人数同時編集の UX は継続改善 |
| SSE 切断・取り込み漏れ | デバウンス全体再取得＋差分適用＋タイムスタンプ整列（#10） | Last-Event-ID 完全復旧は未実装（#10 残スコープ） |
| 権限昇格（actorId 偽装等） | 監査へ actorId 記録。mock 認証では**現状攻撃経路自体が成立しない環境** | 実認証導入時に AT28 の敵対試験を必須（Q04/PH7） |
| AI による自己承認の錯覚 | UI は人間の判断入力のみを受理。AI 由来の auto-approve 経路なし | Provider 統合後も維持（HR13） |
| Integration 停止での Core 停止 | Optional Integration 未実装＝依存なし（現状 vacuous） | 実装時に AT30/31/32 を試験化 |
| 費用の予期しない増大 | モック＝費用 null。従量課金を UI/API 操作に強制しない設計 | Q05 で上限定義、Provider 接続時は費用別単位（§0.5） |

## 4. Human oversight（人間監督）の担保点

- 承認なし成立不可: permission/budget interaction、成果物版承認、Task レビュー、UC02 反映申告。
- 可視性: タイムライン（SSE）、監査イベント、役割不一致チップ（正式方針 B の明示）、handoff 版数。
- 復旧: 差戻し→再開始、Session 解放、reconcile（outcome_unknown）、ページ再起動で収斂。
- 人間が不在でも止まる設計（Unattended 実行不可: 判断系 API は人間セッション前提）。

## 5. 評価方法

- 受入試験: requirements §AT（AT28〜AT34 を含む Must 一覧と現状況は [R0 承認支援資料](r0-approval-support.md) §11）。
- KPI/Guardrail: 要件 §0.5。Guardrail は 0 件固定、測定定義ドラフトは同資料 §7。
- 障害注入: PH7（AT28 系・Channel 境界）、契約試験: PH9、Limited preview ロールバック/kill switch: PH10。

## 6. 既知の制約（Known limitations）

- 認証は mock（`MOCK_AUTH_ENABLED=true` のときのみ有効、production では fail-closed）。ACL・Project 境界未実装。
- Provider は MockAdapter のみ。費用・能力・失敗の現実挙動は未検証。
- 保持・削除ポリシー未定義（DLP 未実装＝スコープ外として明示）。
- P09（枠割当）は 2026-11-27 に方針 B（現行 P09 の柔軟割当）として正式確定（Issue #4）。役割不一致（roleMatched=false）は UI・監査で継続可視化。
- DDL の task 状態と設計文書 P11 の `changes_requested` に差（Q03 で確定）。

## 7. Responsible Release Criteria（版ごとの通過条件ドラフト）

- G0: 本書 v1 の人間レビュー完了＋Q01〜Q07 解消（本書＋R0 記録）。
- G2: Safety 系 AT の 100% 合格＋Guardrail 0 件（モック範囲）＋CI Chromium 再現（#7）。
- G3: 契約試験 PASS、能力表の不足が範囲外として登録済み。
- G4: kill switch・rollback 実証、観測遅延の実測、RAI 再レビュー（範囲変更なしなら確認のみ）。
- 共通: 安全 Guardrail 1 件でも違反なら No-Go（要件 §0.6）。

## 8. 継続評価の頻度（案）

要件版・Runtime・Tool・Channel・intended use の変更時＋**R0 承認後隔週の Guardrail レビュー**（案。頻度は Q07 レビューで確定）。

## 9. Mitigation / No-Go 記録欄（人間が記入）

| 発生 | 内容 | Mitigation | No-Go 判断 | 記録者・日付 |
|---|---|---|---|---|
| （現状 0 件） | | | | |

レビュー完了記録: 承認者: **ユーザー（意思決定者）** 日付: **2026-11-27** 判定: **承認（v1.0）**
  ※ Product Owner 正式署名: **Takashi Inaba（PO・CEO） 2026-11-27**（[R0 承認支援資料](r0-approval-support.md) §13）。業務責任者／Security・Privacy ロールは個別指名未提供のため PO・CEO に一任として記録。
