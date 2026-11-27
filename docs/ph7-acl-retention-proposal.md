# PH7 判断提案: RBAC/ACL 具体案（P16）・データ／SSEカーソル保持方針（P19・P17）

状態: **承認待ちの起草案**（2026-11-27 作成。CTO・Product Manager との模擬協議に基づく。模擬協議であり正式協議記録ではない）。承認後、`docs/design.md` §8 と実装タスクへ反映する。

## 背景

- P16: 2026-11-27 承認済み。Q04（社内単一組織限定・ゼロトラストを意識）を反映し、**RBAC/ACL 具体案は PH7 で CTO 起案→承認**。
- P19: 2026-11-27 承認済み。サーバー側 SSE カーソルは実装維持。**保持期間は PH7 のデータ保持方針と同時確定**。
- P17: 冪等キー保持期間 24 時間（設定可能）承認済み。データ保持方針と整合させる。
- 現行の認証: ローカルモック専用（`MOCK_AUTH_ENABLED`）。API actor は常に `local-developer`（role=`approver` 単一）。ドメイン上の役割は `users.role`（executive / pdm / pm / engineer / reviewer）で区別されているが、API 権限には未反映。

## 1. P16 RBAC/ACL 具体案

### 1.1 基本方針（模擬協議サマリ）

- CTO: 「Q04 の社内単一組織限定を前提に、**役職ロール＝API 権限の最小単位**とし、役割と無関係な単一 approver は運用移行時に廃止する。ゼロトラストを意識するなら、認可は『セッションの所属・版・期限』まで見る属性判定に留め、組織ディレクトリ連携は本番構築フェーズ（DR-DEPLOY-01）で Entra ID 等に差し替え可能な薄い層にする」
- PM: 「利用者の体感としては現行 UI の役割選択と同じ粒度がよい。matrix は UI で**閲覧可能なスコープ**と**書き込み可能な操作**を明確に分けて定義してほしい。監査（audit_events）は現行のまま全操作記録で足りる」
- 論点: reviewer の位置づけ。現行は Task レビュー提出のみ（P10 承認済み: 2 Task 固定・レビュー分離）だが、ACL 上は「レビュー提出者＝実装 Task の作成者以外」を強制するか → CTO 案: **セッションの作成者判定による分離を API で強制**（reviewer 専用ロールは設けず、pm が他 Task のレビューを提出）。ただし現行 UI は pm/operator で提出しているため、PH7 実装では pm に限り、実装 Task 起案セッションとの同一性チェックは #25 の changes_requested 整合と併せて PH8 で導入。

### 1.2 ロール定義（案）

| ロール | 現行対応 | 意味 | 認証 |
|---|---|---|---|
| executive | users.role=executive | 経営判断（方案承認、予算承認、質問回答） | 将来: Entra ID グループ |
| pdm | users.role=pdm | 製品判断（業務要求承認、権限承認） | 同上 |
| pm | users.role=pm | 進行管理（Task 作成・開始・割当・レビュー提出） | 同上 |
| engineer | users.role=engineer | 実装セッションの主体（提案・回答） | 同上 |
| reviewer | users.role=reviewer | 将来の独立レビュー（現行は pm が代行） | 同上 |
| admin | 新規 | Agent 定義の activate/rollback、データ保持設定 | 同上（1 名固定開始） |

### 1.3 API × ロール権限マトリクス（案。C=作成, R=閲覧, U=更新, ー=不可）

| API | executive | pdm | pm | engineer | admin |
|---|---|---|---|---|---|
| POST /executive/messages（草案生成） | C | ー | ー | ー | ー |
| POST /artifacts/[id]/versions | C | C | ー | ー | ー |
| POST /artifact-versions/[id]/decisions | **該当版の承認者**のみ C（方案=pdm, 業務要求=pdm, 開発要件=pm、予算系=executive。P15 と整合） | C(該当) | C(該当) | ー | ー |
| POST /artifact-versions/[id]/derive | ー | C | C | ー | ー |
| POST /tasks, /tasks/[id]/dependencies | ー | ー | C | ー | ー |
| POST /tasks/[id]/start | ー | ー | C | ー | ー |
| POST /tasks/[id]/reviews | ー | ー | C（**実装 Task 起案セッションでないこと**、PH8 で強制） | C | ー |
| POST /interactions/[id]/answers | 回答対象セッションの当事者（request-* は回答者指定） | 該当時 C | C | C | ー |
| POST /interactions/[id]/decisions（allow/deny） | **承認者のみ**（P12 期限 4h・actionDigest 照合は不変。予算系=executive、権限系=pdm、Tool=対象セッション割当先 pm/engineer の上位承認=pdm） | C | ー | ー | ー |
| POST /sessions/[id]/tool-calls（提案） | ー | ー | C | C | ー |
| POST /sessions/[id]/complete | ー | ー | C | C | C |
| POST /tool-calls/[id]/reconcile | ー | C | C | ー | C |
| POST /agent-definitions, POST /agent-definitions/[id]/activate | ー | ー | ー | ー | C |
| GET /dashboard, GET /events, GET /audit-events | R | R | R | R | R |

- 原則: **書き込みは該当当事者、閲覧は全員**（社内単一組織限定のため機密分離は最小）。監査は現状どおり全操作記録。
- 現行の単一 `approver` actor はモック運用専用のフォールバックとして残し、`MOCK_AUTH_ENABLED=false` 時はロール検証を必須化する（ゼロトラスト: サーバー側で每リクエスト検証、クライアント役割選択は信頼しない）。

### 1.4 実装スコープ案（承認後）

1. `src/server/auth.ts` にロール解決（当面はヘッダ `X-AgentStack-Role` + mock 検証。本番は Entra ID クレームに差替）と `requireRole` ヘルパー追加。
2. 上表の書き込み系 12 ルートにロール照合追加。403 と監査記録。
3. admin の activate 限定のみ現行許可（他は現状の挙動から変更なし）。
4. e2e: 権限なしロールでの 403 を 1 シナリオ追加。

## 2. P19/P17 データ・SSEカーソル保持方針（案）

| データ | 保持期間案 | 根拠・注意 |
|---|---|---|
| audit_events | **180 日**（以後ローテーション削除） | 社内監査要件の最低水準。RAI 影響評価の証跡期間と一致。削除はバッチスクリプト（日次）で、削除処理自体も監査 |
| session_events | **90 日** | SSE カーソルの復元可能期間＝この保持期間に一致させる。90 日超の再接続は「最新から」開始（現行挙動） |
| session_events（削除時） | Session 本体の要約のみ維持 | セッション履歴の閲覧は継続可能、イベント詳細のみ失効 |
| outbox（completed） | **7 日**で削除 | ワーカー障害注入検証（#11）の再送なし設計では completed 行は運用再送に不要。再送要否の照査根拠として 7 日 |
| commands / Idempotency-Key | **24 時間**（P17 承認済み・設定可能） | 24h 超のキー再利用は新しいコマンドとして扱う |
| slot_reservations | 解除済み（released_at 記録）は**無期限** | 枠の占有・解放の時系列は監査証跡 |
| tool_approvals（消費済み） | **180 日**（audit_events と揃える） | 期限 4h（P12）で消費不能後は証跡のみ |
| SSE Last-Event-ID | クライアント側保持可。サーバー側は cursor 対応期間＝session_events 保持（90 日） | P19 承認どおり。カーソル期間超過の再接続は最新開始＋UI 通知 |

## 3. 判断欄（意思決定者記入）

| 項目 | 提案 | 判断 |
|---|---|---|
| 1. ロール定義・マトリクス（§1.2・§1.3） | 提案どおりで PH7 で実装（レビュー分離の同一性チェックのみ PH8） | （記入待ち） |
| 2. admin ロール新設 | activate/rollback は admin 限定 | （記入待ち） |
| 3. 保持期間（§2 表） | audit 180 日 / session_events 90 日 / outbox completed 7 日 | （記入待ち） |
| 4. カーソル復元期間 | session_events 保持 90 日に一致 | （記入待ち） |

署名欄:

## 4. 承認後反映先

- `docs/design.md` §8 P16/P19 行へ判断記録、§5 運用境界へ保持方針追記
- 実装 Issue 起案（RBAC/ACL 実装、保持ローテーションバッチ）
