# G1 設計レビュー 事前点検レポート（レビュアー記入用ドラフト）

- 作成日: 2026-11-27（開発アシスタント起草。**レビュー判定は人間のレビュアーが行う**）
- **レビュー結果（2026-11-27）: 全 6 項目をユーザー（意思決定者）が承認（チャットで受領）。本レポートの判定欄・結果欄に転記済み。**
- 対象版: `docs/design.md` ＋ `db/schema.sql`・`db/migrations/002〜005` ＋ 実装コード（main `f1a4ae4` 時点）
- 位置づけ: [r0 承認支援資料 §12](r0-approval-support.md) のチェックリスト 6 項目について、**設計記載・DB・実装コードの対応箇所を事前に取り出し、ズレと論点を示した作業補助**。本レポート自体は承認ではなく、レビュー後に判定を §12/§13 へ転記する。
- 使用方法: 各項目の「レビュー所見」を読み、design.md 該当箇所とコードを抽查して **判定欄に ✓ / ✗ / コメント** を記入。

## 0. 前提（現段階の性格）

現構成は**ローカルモック**（Provider は MockAdapter 固定、認証はローカル固定 identity）。G1 は「境界と失敗モードの合意」であり、**実 Provider 接続前の設計の妥当性**を見るゲート。実装が未達の項目は「未実装の明示があるか」までがレビュー範囲（design §5「将来の実接続前に確定する運用要件」）。

---

## 1. trust boundary（信頼境界と、Provider 側判断が効かない箇所）

**見るべき設計記載**: design §4「責任境界と基本経路（HR13/HR14）」— Standard UI→API→Governance Plane→Runtime Adapter→Runtime の経路、Channel 単位の「approved/authenticated/safe」で組織判断を成立させない、CMR 不採用（DR-CMR-01）。§5「セキュリティ」— `NODE_ENV=production` で mock auth 拒否。

**実装証拠**:
- API はサーバー側で identity・role・state・version を検証後にDB更新（例: `src/app/api/v1/tasks/[id]/start/route.ts` は task 行ロック後에만 開始、`.../interactions/[id]/decisions/route.ts` は role/state/version 検証）
- UI は入力と表示のみ。承認結果等の状態は常にサーバーから引き直す（`src/components/dashboard.tsx:238`）
- Provider 能力は `src/contracts/agent-adapter.ts` の capability 表で宣言（mock: child_agents/usage=unsupported、live 系: reconcile/usage=unverified）

**論点（レビュー観点）**:
1. 「Provider 側判断が効かない箇所」の明示: 現行はモック固定で意図的。能力表の unverified/unsupported がそのまま機能無効化の根拠になっているか（無検証の能力を有効化していないか）。
2. Local Approver 固定 identity は開発用。本番認証・RBAC 未実装だが §5 に未実装の明示がある—**この明示で実接続前の条件として十分か**。
3. Optional Integration からの直接接続禁止（HR14-02）は現状「経路自体が存在しない」= 設計遵守。将来実装時の境界が §4 の表で押さえられているか。

**判定欄**: __✅___ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

## 2. データフロー（要求→Task→Session→ArtifactVersion→Audit の連結と Outbox 配信）

**見るべき設計記載**: design §4「概念データの関係」（Session は実行管理単位＝Q03 解消済み・Session 集約確定、Audit/SessionEvent の相関、未取得を 0 にしない）。

**実装証拠（DB の連結）**:
- `tasks.assignee_slot`→`agent_slots`（schema.sql:16）、`sessions.task_id/slot_number` FK（:22–23）、`slot_reservations.session_id` UNIQUE FK（:36）
- `artifacts`→`artifact_versions (UNIQUE(artifact_id, version_number))`→`artifact_decisions`（003_workflow.sql:1–24）— ArtifactVersion と人間承認の紐付け
- `audit_events`（schema.sql:91）・`session_events`（:82）は主要 API 経路で毎回事務内に同時書込（例: decisions/route.ts:80–89）
- Outbox: `outbox.command_id UNIQUE REFERENCES commands(id)`（schema.sql:75）。worker が `FOR UPDATE OF o SKIP LOCKED` で取得→処理→`status='completed'`（worker/process.ts:10–14,35,83）

**論点**:
1. 「ArtifactVersion→Audit」の連結は audit_events の target/details に格納する方式。要件の追跡性（どの版に対するどの判断か）として十分か、それとも专用列が必要か。
2. Outbox は at-least-once（再処理あり・冪等キーで吸収）。重複配信が UI 監査に二重表示されないことの実証は events-check/E2E 側にあるが、**順序保証が不要と明示できているか**を確認。
3. 要求→Task の連結（workflow_requests/task_dependencies）は Issue #25（`changes_requested` 状態）の未決が設計 P11 との間に残っている—G1 で論外扱いでよいか、条件付き承認の条件にするか。

**判定欄**: __✅__ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

## 3. Human Approval（承認束縛: actionDigest・expectedVersion・interaction 期限）

**見るべき設計記載**: design §4「概念データの関係」— 承認は人間 identity・対象操作 digest・要求版・入力成果物版・期限と紐付け、期限切れ・取消・消費済みは再利用しない（HR13）。§4「状態・障害と復旧の境界」— revoked・期限切れで外部実行が止まったと決めつけない。

**実装証拠（3 束縛すべて二重効き）**:
| 束縛 | API 側 | worker 実行側 |
|---|---|---|
| actionDigest | 承認時 `tool_calls.action_digest` を `tool_approvals` に転記（decisions/route.ts:63–72, 004_harness.sql:36/49） | 実行直前に再計算し **3 点一致**検証（承認 digest＝提案 digest＝現行引数 digest）。不一致なら Tool 実行せず session=blocked・「承認内容と操作が一致しないため、Tool を実行せず停止」（worker/process.ts:133–137） |
| expectedVersion | `UPDATE ... WHERE version=$2 AND state='open'` で楽観ロック、陳腐化は 409（decisions/route.ts:58–61,89）。UI は失敗時に常に再取得（dashboard.tsx:238,370） | — |
| 期限 | `expires_at` 超は 410（decisions/route.ts:48,92, schema.sql:53） | 承認の `expires_at` 超・consumed 済みを再検証して拒否（worker/process.ts:134） |

- 冪等性: `commands UNIQUE(actor_id, idempotency_key)`（schema.sql:70）＋ payload hash 一致で再生成拒否（409）
- 消費一度のみ: `UPDATE tool_approvals SET consumed_at=NOW() WHERE consumed_at IS NULL`（process.ts:139）

**論点**:
1. `interaction_requests.state` の DB 上 'expired' への**自動遷移スイッチャーは無い**（期限は決定時・実行時に検証）。状態機としての明示的記述があるか—「検証時に陳腐化判定」で設計上許容か。
2. revoked（取消）状態は schema の状態列に無く未実装（設計は「未実装の範囲」で扱う）。G1 で **未実装の条件付き合意** と記録するか。
3. digest は `actionDigest(tool_name, tool_version, arguments)` のツール版含む計算—Tool 定義版アップグレードで承認が自動失効する挙動が「承認は操作への束縛」と整合しているか。

**判定欄**: __✅__ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

## 4. 5 枠（slot_number 1..5 CHECK・予約トランザクション・解放条件）

**見るべき設計記載**: design §1「5 枠と予約」、§4 状態境界表（「枠保持」「予約解放は根拠付き」）。

**実装証拠**:
- CHECK: `slot_number SMALLINT PRIMARY KEY CHECK (slot_number BETWEEN 1 AND 5)`（schema.sql:2）— **DB 強制**
- 予約トランザクション: start ルートが task 行ロック→空き枠を `FOR UPDATE OF s SKIP LOCKED` 選択＋「active reservation なし」条件（start/route.ts:34,54–60,71）。`slot_reservations` に **partial UNIQUE `(slot_number) WHERE released_at IS NULL`**（schema.sql:41–42）で DB レベル二重割当防止。task/session/reservation/audit を同一事務でコミット（原子的作成）。
- 解放条件: worker がモック終了観測時のみ `sessions.released_at` と予約を同時解放（process.ts:63–66）。`cancel_requested/completed/cancelled` 状態の session には解放 UPDATE を適用しない（:50,74）。レビュー申請は未解放 session を参照（reviews/route.ts:21）。
- 監査: P09 フォールバック時も roleMatched=false を記録（test:workflow の P09 fallback audit が通過）

**論点**:
1. 「枠 5」は DB で固定。運用上の変更（6 枠化）は migration を要する—これを設計上の意図（上限 5 は要件由来）として確認。
2. ワーカー常駐障害時の予約滞留は手動介入前提（§5「運用判断だけで空きに戻さない」）。自動タイムアウト解放が無いこと—**意図どおり（誤解放防止優先）**で合意か。Issue #11（lease/fencing 障害注入）と対応。
3. lease/fencing（古い worker の二重解放防止）は未実装（#11）。SKIP LOCKED＋事務でモックでは競合しないが、実 runtime では追加設計が必要—G1 で「実接続前条件」として記録。

**判定欄**: __✅__ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

## 5. 結果不明（commands `outcome_unknown`、冪等キー再送判定、reconcile 経路）

**見るべき設計記載**: design §4 状態境界表「POST 応答喪失」—「枠保持。履歴・受理証跡で照合。安全な根拠なしに再送しない」、§5「ワーカーが止まった場合は同じコマンドを外部に再送しない」。

**実装証拠**:
- 状態表現: `tool_calls.state` に `outcome_unknown`（004_harness.sql:38–39 の fault_injection 含む）、`commands.state` に `outcome_unknown`（schema.sql:68）、session→`unknown`
- 注入経路: fault_injection=outcome_unknown で「自動再送せず、照合まで枠を保持」（process.ts:152–154）
- 再送判定: UNIQUE(actor_id, idempotency_key)＋ペイロード hash—同一キーの別ペイロードは 409 で再実行拒否（schema.sql:70）
- reconcile 経路: `POST /tool-calls/[id]/reconcile` は `outcome_unknown` 専用（他状態は 409、reconcile/route.ts:17）、照合後に状態更新＋`tool_call_reconciled` 監査＋session_event（:24–35）
- **前衛ブロック**: 未照合の outcome_unknown を持つ session の complete を 409 で拒否（complete/route.ts:41–44,83）

**論点**:
1. reconcile の「照合根拠」はモックでは `observed` 引数（人間申告）だが、**実 Provider では受理証跡・外部履歴が必須**であることが §5 の運用要件表で担保されているか確認。
2. outcome_unknown 中の質問/承認応答可否（session=unknown のまま interaction 操作が可能か）の設計上意図—現行 API の挙動と照らして合意か。
3. reconcile の承認・二重 reconcile の人間検証は workflow-check がカバー済み（test:workflow 通過）。

**判定欄**: __✅_ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

## 6. Cost boundary（費用申告の任意性、null 規定、従量課金の非強制）

**見るべき設計記載**: design §4「責任境界と基本経路」— コスト境界 7 区分、未取得を 0 としない、Integration 固有の従量課金を Core の必須条件にしない（HR14-05/AT32）。概念データ「利用量は…未取得は null」。

**実装証拠**:
- **usage/cost テーブルは DB に存在しない**（UsageObservation は未実装。design §4 概念データが「テーブル追加済みの説明ではない」と明示）
- UI は「費用 未取得」「費用・利用量は未取得です」を明示表示（dashboard.tsx:514,629）—**0 として誤認させない表示**
- adapter 契約: capability `usage` は mock=unsupported、live=unverified（contracts/agent-adapter.ts:21,27,31）
- Core の Tool 実行（モックチケット）に費用前提・従量課金要素なし

**論点**:
1. 未取得=null が**実装ではなく非実装（UI 文言のみ）**である現状。G1 合意の範囲として「未実装＋Issue #12 で台帳実装」でよいか、設計上のデータモデル（単位・取得元・観測時刻）先行合意が必要か。
2. 費用申告の**任意性**の受け口がまだ無い（申告経路そのものが未実装）。Issue #12（使用量台帳・時間/費用上限）の設計メモと design §5「予算と使用量」表で足りるか。
3. 「Integration の従量課金を Core に強制しない」は現構成では無検証（全部モック）—G3（契約試験）への持ち越しでよいか。

**判定欄**: __✅__ （コメント: ____________________________）（ユーザー〔意思決定者〕承認 2026-11-27・チャット受領＋本レポート判定欄に ✅ 記入）

---

## 起草者による総括（参考・判定ではない）

- 3（Human Approval）・4（5 枠）・5（結果不明）は**設計記載と実装が二重強制（API 検証＋worker/DB 強制）まで対応**しており、証跡も揃っている。
- 1・6 は「モックであることの明示」と未実装項目の境界引きが主眼。未実装で残る論点は revoked（§3）、lease/fencing（§4・#11）、`changes_requested`（§2・#25）、利用量台帳（§6・#12）。
- これらを「条件付き承認の条件」とするか「次ゲート（G2/G3）以前」とするかが G1 の主な判断になる。

## レビュー結果（人間レビュアーが記入）

```
G1 設計レビュー日: 2026-11-27
レビュアー: ユーザー〔意思決定者〕（チャットで受領。正式な氏名・署名は r0 §13 に記入待ち）
対象版: main f1a4ae4（design.md＋schema/migrations＋コード）
項目別判定: 1 ✅ 2 ✅ 3 ✅ 4 ✅ 5 ✅ 6 ✅
G1 設計レビュー結果: **承認**（無条件。残論点は G1 条件ではなく Issue 管理で継続——#25 changes_requested、#11 lease/fencing=実接続前条件、#12 利用量台帳、revoked 状態=次ゲート以前）
条件・期限: なし（上記の継続管理項目は条件ではない）
署名: ____
```
