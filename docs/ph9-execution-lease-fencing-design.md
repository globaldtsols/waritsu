# PH9/PH10・G3 実行レベル lease／fencing トークン設計（Issue #36）

作成日: 2026-12-01。状態: **設計提案（PO エージェント決定済み＝模擬協議。U1〜U3 の 3 件は暫定でユーザー確認待ち。人間（意思決定者）の承認前）**。DR 番号は付与しない。→ **2026-12-03 更新**: 意思決定者承認完了（PO。Issue #36 の承認記録コメント 2026-12-03T04:17:24Z に転記記録）。上記「人間（意思決定者）の承認前」の状態は解消。design.md §7 技術判断記録の DR 命名規約により **DR-LEASE-01** を付与。U1〜U3 は PO 推奨（B/A/A）の暫定追随適用で確認完了は未了（Limited preview 入口で必須）。→ **2026-12-03 再更新**: U1〜U3 のユーザー確認完了（PO が B/A/A を確定。Issue #36 の承認記録コメント 2026-12-03T08:20:09Z に転記記録）。上記「確認完了は未了」の状態は解消。

## 0. 冒頭

**目的。** 実 runtime 接続（PH9 入口・PH10/G3）の前に、実行レベルの lease、fencing、外部作用の照合、障害注入試験、運用手順を設計として固める。Issue #36 の出口条件（スキーマ・シーケンス・失敗モデル・契約試験と障害注入の試験項目）に対応する提出物である。

**スコープ。** 設計のみを扱う。実装、migration の作成、テストの追加、runbook の実ファイル更新、live 接続は扱わない（§17 の別 Issue で実施）。本書の DDL・SQL は**正典スケッチ**であり、実装 PR はこれと意味的に同一であることを CTO ゲートで確認する。

**入力。**
- 専門家ポジションペーパー 4 本（CTO、データ整合性 DI、エスカレーションエンジニア ESC、QA）
- 交叉レビュー 4 本（最終立場はこちらが優先）
- PO 決定記録（D1〜D13、U1〜U3、R1〜R3）

**暫定決定の表記。** ユーザー判断待ち 3 件は、PO 推奨を暫定適用している。該当箇所にはすべて 「**暫定（ユーザー確認待ち）— PO 推奨を適用**」 と注記した。いずれも設定切替で A／B／C を差し替えられる構造にしてある（§16）。→ 2026-12-03: U1〜U3 の確認完了（B/A/A 確定）。該当箇所の注記は「確定（PO 2026-12-03）」へ追随済み。冒頭表および §16 表の「暫定値」列はいずれも 2026-12-03 確定後の値を指す。

| ID | 論点 | 暫定値 |
|---|---|---|
| U1 | lease 過期時の自動 reclaim | **B**：クラス条件付き。read の自動 reclaim は既定 OFF。CX-09 と G3 実終端の reclaim 訓練に合格した後でのみ ON にする |
| U2 | 外部作用の二重実行の許容範囲 | **A**：冪等キーまたは状態照会 API を契約で実証した Tool のみ live を許可 |
| U3 | Limited preview の可用性コミット | **A**：復旧 SLO は設けない。alarm は 5 分以内、watchdog 再起動、復旧は営業時間内ベストエフォート |

## 1. 前提と現状事実（コードで確認済み）

**#40 で実装済みのもの（turn レベル）。**
- `strata_turns`（migration 009）は 2 段の turn 台帳である：claim txn → Provider 呼び出し（txn 外）→ commit txn。
- commit txn は次の順で処理する。
  1. `pg_advisory_xact_lock(hashtextextended(session_id,0))`
  2. `SELECT … AND claim_token=$3 FOR UPDATE` による自 claim の再確認
  3. slot live の確認（不一致なら `superseded`／`slot_not_live_before_commit`）
  4. Tool 提案（先頭 1 件のみ）、settle、`usage_records`、events
- 偽バックエンドでの S1〜S9 訓練（`npm run test:runtime:strata`）は緑。ただし G3 の証拠ではない（[g3-evidence.md](g3-evidence.md)）。

**検証済みの欠陥（本設計の前提修正。うち Tier0 相当は §11 に含める。B3 は INV-8・FI-L08 と runbook、B7 は §4.3 と §17 で扱う）。**

| # | 事実 | 箇所 | 影響 |
|---|---|---|---|
| B1 | 過期判定が二重時計。JS の `Date.now()` と SQL の `NOW()` を併用している | `worker/strata-runtime.ts` claimTurn（:157 と :165 付近） | skew があると誤奪取または永久停止が起こる |
| B2 | commit fence が token 一致だけで、lease の有効性を見ない | :385 付近、settleTurn :278 付近 | 誰も奪取していないゾンビが無期限に commit できる（FI-E01 は現行で赤） |
| B3 | kill switch の検査点が tick 頭と commit 直前だけ。env は起動時に固定され、実行中は切替不能 | `src/server/kill-switch.ts`、runbook §1 | ハングには効かない。実行中の唯一の停止点は `agent_slots.enabled/mode` |
| B4 | `HAVING` が終端状態しか数えないため、in_progress の reclaim ループが `maxTurns` を迂回する | claimTurn と `enforceTurnLimit` | 課金が無制限に続き得る |
| B5 | `AGENTSTACK_*_TEST_HANG_*` が gate なしで読まれ、API からも `faultInjection='outcome_unknown'` を指定できる | `worker/process.ts`、strata-runtime :372、`src/contracts/workflow.ts:65` | 本番経路からテストフックに到達できる |
| B6 | P12 の決定は 4h・設定可能だが、コードは 1h 固定 | `src/domain/tool-proposal.ts:73`（`child-agents/route.ts:90` も同様） | 決定と実装が乖離。安全側には寄っている |
| B7 | completion 判定が `tool_calls.state IN ('approved','executing',…)` を参照するが、これらは CHECK に存在しない値 | strata-runtime :482 付近 | 潜在的な不整合（§4.3 で正規化する） |
| B8 | worker の DB プールに statement/lock/idle-in-txn の timeout がない | `src/server/db.ts` | ハングしたプロセスが他を道連れにし、CI ごと凍る |
| B9 | outbox の `processing` 状態は一度も書かれない（claim から完了まで単一 txn） | `worker/process.ts` | outbox を lease 化しない根拠になる（§10） |
| B10 | design.md §7（2026-11-27 Issue #11 の項）の「lease 導入はこのケースも同時に解消する」は誤り | design.md | 本書 §10 の結論に合わせて訂正する（本 PR で該当文に訂正注記を付し、2026-12-01 の項に記載済み） |

## 2. 失敗モデル（F1〜F11）と保証の境界

**保証水準（D1・全会一致）。**

| 層 | 対象 | 保証 |
|---|---|---|
| L1 | DB 台帳と状態遷移：`strata_turns`、`tool_calls`、`usage_records`、`session_events`、`audit_events`、`effect_intents` | fenced commit による **exactly-once** |
| L2 | 外部作用（実 Tool、Provider 呼び出し） | **at-least-once**。重複は冪等キーで抑止する。抑止できない残りは `in_doubt` として台帳に残し、**人間の照合**で閉じる（P14 の延長）。in_doubt を自動で閉じる経路は作らない |
| L3 | 観測した支出（Provider usage） | 計上の有無にかかわらず `execution_attempts` に正直に記録する（`billed` で区別）。観測できない値は NULL とし、0 で埋めない（HR14-05） |

「冪等キーがあるから安全」とは言わない（CTO の文言を採用）。lease は「まだ実行中だろう」という推定であって、非実行の証明ではない。

| # | 事象 | DB 作用 | 外部・Provider 作用 | 回復 |
|---|---|---|---|---|
| F1 | claim の commit 前に crash | 0 | 0 | 次の claim で正常に開始 |
| F2 | claim 後、Provider 呼び出し前に crash | turn は in_progress のまま | 0 | lease 過期後、§7 の方針に従う（read で auto=read なら reclaim、それ以外は in_doubt） |
| F3 | Provider 応答後、commit 前に crash（S3） | 0 | 1 回分の計算は発生済み | F2 と同じ。attempt の `observed_usage` は NULL（支出不明） |
| F4 | ハング（プロセスは生存、event loop が停止） | 0 | 継続し得る | heartbeat が止まり lease 過期 → F2 と同じ。プロセスの停止は watchdog か人間（§13 の §7） |
| F5 | 遅いが生存（heartbeat は続く） | 0 | 継続 | `attempt_deadline` を超える延長は拒否され、lease が自然過期 → F2 と同じ。旧 driver の commit は fence が拒否 |
| F6 | ゾンビの復帰（誰も奪取していない） | **拒否** | 0（既発分を除く） | `lease_until > clock_timestamp()` が偽になる（B2 の修正） |
| F7 | ゾンビの復帰（奪取済み、または abandon 済み） | **拒否** | 同上 | `lease_epoch` 不一致 |
| F8 | worker と DB の間の分断 | 0 | heartbeat の失敗で fetch を中断 | fail-closed。復旧後に sweeper が処理 |
| F9 | 外部 dispatch 後に応答喪失または crash | intent は `in_doubt` | 0 または 1（不明） | 自動再送はしない。人間が照合して applied／not_applied を決める。冪等キー対応 Tool に限り、人間の ops コマンドで**同一キー**で再 dispatch できる（§4.3） |
| F10 | kill switch の発動 | 進行中の turn は in_progress のまま | 次の検査点で停止 | 発動中は sweeper も reclaim も停止する（in_doubt を作らない、DI I10）。ハングには効かない |
| F11 | アプリ側の時計の skew | 影響なし | — | 判定はすべて DB 時計で行う。起動時に「アプリ時計 − DB 時計」を計測し、5s 超で警告する |

## 3. 用語と不変条件

- **lease_epoch**：作業単位（turn または effect intent）の世代番号。DB だけが採番する（`UPDATE … RETURNING`）。アプリ時計や UUID から作ってはならない。
- **claim_token**：試行の同一性を示す監査 ID。fence の判定には使わない（併記はしてよい）。
- **fence 述語**：`state=<実行中状態> AND lease_epoch=$e AND lease_until > clock_timestamp()`。判定は `FOR UPDATE` で行ロックを取った**後**に評価する。
- **時計**：lease 系の列の書き込みと判定はすべて `clock_timestamp()` で行う。`NOW()` は txn の開始時刻に固定され、advisory lock を待った後では古くなっているため使わない。
- **線形化点**：fence の `SELECT … FOR UPDATE` が成功した瞬間。その後 COMMIT までの間に lease が過期しても、行ロックが sweeper と reclaim の UPDATE を待たせる。両者はロック解放後に `state='in_progress'` を再評価して 0 行になるので、二重化しない。
- **INV-1**：書き込みは必ず fence の後に置く。fence の外で書く経路を作らない（例外は §4.4 の観測書き込みだけ）。
- **INV-2**：`outbox.status='processing'` は常に 0 件。全 drill で assert する（FI-L03'）。
- **INV-3**：`source='strata_runtime'` の tokens_* 行は、すべて `billed=true` の attempt を参照する。`billed=false` の attempt に対応する usage_records は 0 件。
- **INV-4**：in_doubt を閉じる遷移の actor は常に人間（`transition_actor='human'`）。
- **INV-5**：lease の過期判定は DB 時計（`clock_timestamp()`）だけで行う。JS の `Date.now()` を判定に使わない。
- **INV-6**：自動 reclaim は有界である（turn ごとに `$turn_cap`、session ごとに `SUM(reclaim_count) < $session_cap`）。
- **INV-7**：`effect_class='external_write'` の turn と intent は自動 reclaim されない。
- **INV-8**：kill switch の発動中は reclaim と sweeper による状態変化が 0。
- **INV-9**：in_doubt の turn または intent が残る session は、`unknown`／`suspended` から非停止状態（`unknown`、`suspended`、取消系のいずれでもない状態。`running`、`blocked`、`waiting_*`、`completed` など）へ移らない。停止状態の間の移動（`suspended → unknown` など）と取消系への遷移は対象外（共通述語 G-RUN、§5.3）。

INV と SQL 述語と drill の対照は §18 にまとめる（実装ゲートの機械判定用）。

## 4. スキーマ設計（migration `010_execution_lease.sql`）

→ 2026-12-03 注記: Tier0 実装での実ファイルは `011_execution_lease.sql` と `012_execution_lease_owner.sql` の 2 つ（`010` は HR13 revoked）。design.md §7 の 2026-12-01 項末尾注記と整合。

既存の作法（`IF NOT EXISTS`、制約は名前付きで `DROP CONSTRAINT IF EXISTS` → `ADD CONSTRAINT` の対）に従う。下の DDL はすべての `ADD CONSTRAINT` に対応する DROP を併記してあり、再適用しても失敗しない。`executions` 表は**作らない**（D5。CTO が撤回し、能力の欠落もない。DI の条件 (a)〜(d) は将来の追加条件として記録する）。

### 4.1 strata_turns の拡張（Tier0〜1）

```sql
ALTER TABLE strata_turns
  ADD COLUMN IF NOT EXISTS lease_epoch BIGINT NOT NULL DEFAULT 1 CHECK (lease_epoch >= 1),
  ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ,          -- 過期判定の唯一の根拠（DB 時計）
  ADD COLUMN IF NOT EXISTS attempt_deadline TIMESTAMPTZ,     -- heartbeat でも越えられない絶対上限
  ADD COLUMN IF NOT EXISTS effect_class TEXT NOT NULL DEFAULT 'external_write'
    CHECK (effect_class IN ('read', 'external_write')),      -- 語彙は tool_definitions.side_effect と同一
  ADD COLUMN IF NOT EXISTS reclaim_count INTEGER NOT NULL DEFAULT 0 CHECK (reclaim_count >= 0);

-- 既存行の移行（既存行はすべて提案のみのチャット turn = read）
UPDATE strata_turns SET lease_until = claimed_at + lease_seconds * INTERVAL '1 second',
       heartbeat_at = claimed_at, attempt_deadline = claimed_at + lease_seconds * INTERVAL '1 second',
       effect_class = 'read'
 WHERE lease_until IS NULL;

ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_state_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_state_check
  CHECK (state IN ('in_progress', 'completed', 'failed', 'superseded', 'in_doubt', 'abandoned'));
ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_lease_seconds_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_lease_seconds_check
  CHECK (lease_seconds > 0 AND lease_seconds <= 3600);
ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_lease_cols_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_lease_cols_check
  CHECK (state <> 'in_progress' OR (lease_until IS NOT NULL AND attempt_deadline IS NOT NULL AND heartbeat_at IS NOT NULL));
ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_deadline_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_deadline_check
  CHECK (lease_until IS NULL OR attempt_deadline IS NULL OR lease_until <= attempt_deadline);
CREATE INDEX IF NOT EXISTS strata_turns_lease_open ON strata_turns(lease_until) WHERE state = 'in_progress';
```

`lease_seconds` は意味を変え、「1 回の延長幅 L」として残す。`effect_class` の列既定値は fail-closed の `external_write` とし、chat turn の claim ではコードが `'read'` を**明示的に**宣言する（未宣言は external_write に倒れる）。

### 4.2 agent_slots の拡張（slot 単位の停止。Tier1）

```sql
ALTER TABLE agent_slots
  ADD COLUMN IF NOT EXISTS halt_reason TEXT CHECK (halt_reason IN ('ops_halt', 'circuit_breaker', 'in_doubt_dwell')),
  ADD COLUMN IF NOT EXISTS halted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS halted_by TEXT;       -- 人間 ID または 'system'。users 表は無いので TEXT のみ
ALTER TABLE agent_slots DROP CONSTRAINT IF EXISTS agent_slots_halt_check;
ALTER TABLE agent_slots ADD CONSTRAINT agent_slots_halt_check
  CHECK ((halt_reason IS NULL) = (halted_at IS NULL) AND (halted_at IS NULL) = (halted_by IS NULL));
ALTER TABLE agent_slots DROP CONSTRAINT IF EXISTS agent_slots_halt_enabled_check;
ALTER TABLE agent_slots ADD CONSTRAINT agent_slots_halt_enabled_check
  CHECK (halt_reason IS NULL OR NOT enabled);    -- halt 中は enabled に戻せない（unhalt 経由を DB で強制）
```

halt は `enabled=false` と `halt_reason` を同じ txn で設定する。unhalt は `halt_reason`／`halted_at`／`halted_by` を NULL に戻し、`enabled=true` にする操作を同じ UPDATE で行う。既存の slot 管理 API が halt 中の slot を `enabled=true` にしようとすると `agent_slots_halt_enabled_check` 違反で失敗する（意図どおり。unhalt を迂回させない）。driver は既存の `sl.enabled` 判定（claim、commit 前、heartbeat）でそのまま停止する。unhalt は ops コマンドからだけ行う。

### 4.3 effect_intents（外部作用の現在状態。1 作用 1 行。Tier2）

```sql
CREATE TABLE IF NOT EXISTS effect_intents (
  tool_call_id TEXT PRIMARY KEY REFERENCES tool_calls(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  idempotency_key TEXT NOT NULL UNIQUE,     -- = tool_call_id。epoch を跨いで不変。外部へは 'agentstack:{tool_call_id}'
  origin_turn_id TEXT REFERENCES strata_turns(id),
  origin_turn_epoch BIGINT,                 -- 提案元 turn の epoch（追跡用。fence には使わない）
  current_epoch BIGINT NOT NULL DEFAULT 0 CHECK (current_epoch >= 0),  -- dispatch ごとに +1（0 = 未 dispatch）
  current_attempt_id BIGINT,                -- → execution_attempts(id)（循環を避けるため FK は 4.4 の後で付与）
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'dispatched', 'applied', 'rejected', 'in_doubt', 'not_applied')),
  approval_id TEXT NOT NULL REFERENCES tool_approvals(id),
  heartbeat_at TIMESTAMPTZ,
  lease_until TIMESTAMPTZ,
  attempt_deadline TIMESTAMPTZ,
  resolution_reason TEXT,
  reconciled_by TEXT,                       -- 人間 ID（users 表なし。tool_approvals.human_actor_id と同型）
  reconciled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (idempotency_key = tool_call_id),
  CHECK (state <> 'dispatched' OR (lease_until IS NOT NULL AND attempt_deadline IS NOT NULL AND current_epoch >= 1)),
  CHECK (state <> 'not_applied' OR reconciled_by IS NOT NULL)   -- 照合の結論は人間だけが付ける
);
CREATE INDEX IF NOT EXISTS effect_intents_open ON effect_intents(lease_until) WHERE state = 'dispatched';

ALTER TABLE tool_definitions
  ADD COLUMN IF NOT EXISTS external_idempotency TEXT NOT NULL DEFAULT 'none'
    CHECK (external_idempotency IN ('none', 'idempotency_key', 'state_query'));
ALTER TABLE tool_calls DROP CONSTRAINT IF EXISTS tool_calls_state_check;
ALTER TABLE tool_calls ADD CONSTRAINT tool_calls_state_check
  CHECK (state IN ('approval_pending', 'executing', 'rejected', 'succeeded', 'failed', 'outcome_unknown', 'not_applied'));
```

**PK の結論。** PK は `tool_call_id` 単独とし、上書きしてよいのは「現在状態」の列だけにする。試行の履歴は追記専用の `execution_attempts` の `UNIQUE (unit_kind, unit_ref, attempt_seq)` に残す。ESC の「PK を (tool_call_id, epoch) に」という案はこれで同等に満たせるので不採用とし、現在状態の参照を単純に保つ。

**idempotency_key。** `'{tool_call_id}'` に固定し、epoch は含めない（DI 案の `:epoch` 付きは不採用）。epoch を含めると、再 dispatch のたびに外部系から見て別の要求になり、冪等性が壊れる。

**状態の写像（tool_calls）。** `dispatched→executing`、`applied→succeeded`、`rejected→failed`、`in_doubt→outcome_unknown`、`not_applied→not_applied`。B7 の `'approved'` 参照は削除し、`'executing'` を正式な値にする。

**適用範囲。** 現行の mock Tool（`mock_ticket_update`）は単一 txn で原子的なので、Tier2 の実装までは effect_intents を経由しない（Issue #11 の結論どおり）。実外部 Tool を導入するときは effect_intents の経路が**必須**になる。outbox の claim txn の中で外部系を呼ぶことは禁止する。

### 4.4 execution_attempts（追記専用の試行台帳。turn と intent の共通。Tier1）

```sql
CREATE TABLE IF NOT EXISTS execution_attempts (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  unit_kind TEXT NOT NULL CHECK (unit_kind IN ('strata_turn', 'effect_intent')),
  unit_ref TEXT NOT NULL,                   -- strata_turns.id または tool_call_id
  attempt_seq BIGINT NOT NULL,              -- = その単位の lease_epoch / current_epoch（同じ採番源）
  claim_token TEXT NOT NULL,
  worker_id TEXT NOT NULL,                  -- host:pid:boot_id
  effect_class TEXT NOT NULL CHECK (effect_class IN ('read', 'external_write')),
  transition_actor TEXT NOT NULL CHECK (transition_actor IN ('auto', 'human', 'system')),  -- 開始の主体
  actor_id TEXT,
  prev_attempt_id BIGINT REFERENCES execution_attempts(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  heartbeat_at TIMESTAMPTZ,                 -- 終了時に strata_turns / effect_intents から写す（実装裁量）
  ended_at TIMESTAMPTZ,
  end_state TEXT CHECK (end_state IN ('completed', 'failed', 'lost_claim', 'timed_out', 'in_doubt', 'abandoned', 'superseded')),
  end_reason TEXT,
  end_actor TEXT CHECK (end_actor IN ('auto', 'human', 'system')),
  external_dispatched BOOLEAN NOT NULL DEFAULT FALSE,  -- 送信前の commit が完了 = 送信された可能性あり
  provider_request_id TEXT,
  request_key TEXT,                         -- 送った Idempotency-Key（§5.1。観測事実として 1 回だけ設定）
  observed_usage JSONB,                     -- 観測できなければ NULL（0 で埋めない）
  observed_at TIMESTAMPTZ,
  billed BOOLEAN NOT NULL DEFAULT FALSE,    -- usage_records に計上済みか
  UNIQUE (unit_kind, unit_ref, attempt_seq),
  CHECK ((ended_at IS NULL) = (end_state IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS execution_attempts_one_open
  ON execution_attempts(unit_kind, unit_ref) WHERE ended_at IS NULL;
ALTER TABLE effect_intents DROP CONSTRAINT IF EXISTS effect_intents_attempt_fk;
ALTER TABLE effect_intents ADD CONSTRAINT effect_intents_attempt_fk
  FOREIGN KEY (current_attempt_id) REFERENCES execution_attempts(id);
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS attempt_id BIGINT REFERENCES execution_attempts(id);
```

**規律（トリガで強制する）。**
- `DELETE` は禁止。
- `end_*` は `ended_at IS NULL` のときに 1 回だけ設定できる。
- `observed_usage`、`provider_request_id`、`request_key`、`observed_at` は NULL から非 NULL へ 1 回だけ設定できる。
- `billed` は false から true へ 1 回だけ変更できる。

**行の作成と終了の主体。**
- 行の INSERT は、claim／reclaim／retry／dispatch と同じ txn で行う。
- 行を閉じるのは勝者（reclaim、sweeper、commit）か ops コマンドである。ゾンビは自分の attempt を閉じられない。

**観測書き込みの例外（INV-1 の唯一の例外。CTO ゲートで確認する）。** fence に敗れた driver も、自分の attempt 行に**観測事実だけ**は書いてよい。

```sql
UPDATE execution_attempts SET observed_usage = $u, provider_request_id = $r,
       request_key = COALESCE(request_key, $k), observed_at = clock_timestamp()
 WHERE id = $attempt_id AND claim_token = $token AND observed_usage IS NULL AND billed = FALSE;
```

状態（end_*、billed）と usage_records には一切触れない。目的は L3 の「支出を少なく報告しない」を満たすことにある。これが無いと、奪取された試行が実際に使った token が台帳から消える。

## 5. 実行シーケンスと正典 SQL

記号：`$L` は延長幅（秒、整数。`AGENTSTACK_STRATA_LEASE_SECONDS`）、`$C` は絶対上限（秒、小数可。`AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS / 1000.0`）、`$e` は保持している epoch、`$auto` は `AGENTSTACK_STRATA_AUTO_RECLAIM` の値。設定キーと単位は §8 で定義する。

### 5.1 正常系：claim → heartbeat → commit

```mermaid
sequenceDiagram
  participant D as driver
  participant DB as Postgres
  participant P as Provider
  D->>DB: claim txn（advisory lock → INSERT turn epoch=1 → INSERT attempt）
  D->>P: chat（Idempotency-Key={session_id}:{turn}:{input_digest}、AbortController）
  loop 毎 H 秒（fetch の await と並行）
    D->>DB: heartbeat UPDATE（0 行なら abort）
  end
  P-->>D: 応答
  D->>DB: commit txn（advisory lock → fence FOR UPDATE → heartbeat 停止 → 書き込み → attempt 終了）
```

**候補の選定（既存クエリの置き換え。Tier0）。** 既存の `open_turn`／`open_state` の FILTER と `HAVING` を次に置き換え、JS 側の過期判定（`Date.now()`、:155 付近）は削除する（B1・INV-5）。

```sql
SELECT se.id AS session_id, COALESCE(MAX(t.turn), 0) + 1 AS next_turn,
       MAX(t.turn)  FILTER (WHERE t.state NOT IN ('completed', 'abandoned')) AS open_turn,
       MAX(t.state) FILTER (WHERE t.state NOT IN ('completed', 'abandoned')) AS open_state
  FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
  LEFT JOIN strata_turns t ON t.session_id = se.id
 WHERE se.released_at IS NULL AND se.state = 'running'
   AND sl.enabled AND sl.provider = 'strata_onprem' AND sl.mode = 'live'
 GROUP BY se.id
HAVING COUNT(*) FILTER (WHERE t.state IN ('completed', 'failed', 'superseded', 'abandoned')) < $maxTurns
   AND COUNT(*) FILTER (WHERE t.state = 'in_doubt') = 0                      -- in_doubt の session は候補にしない
   AND COUNT(*) FILTER (WHERE t.state = 'in_progress' AND NOT (             -- in_progress は「自動 reclaim できる」ときだけ候補
         $auto = 'read' AND t.effect_class = 'read'
         AND t.lease_until < clock_timestamp() AND t.reclaim_count < $turn_cap)) = 0
   AND (COUNT(*) FILTER (WHERE t.state = 'in_progress') = 0
        OR COALESCE(SUM(t.reclaim_count), 0) < $session_cap)
 ORDER BY MIN(se.started_at)
 LIMIT 1;
```

- 進めない session（in_doubt が残る、lease が有効な in_progress、cap に達した in_progress、`$auto='off'` や external_write の過期 in_progress）は候補から外れる。そのため `LIMIT 1` で同じ session が毎 tick 選ばれて他の live session が止まることはない（FI-E02a／E02b の assert）。cap 到達や off による過期 in_progress は、Tier1 以降は sweeper（§5.3）が in_doubt に倒す。Tier0 では in_progress のまま残り、診断クエリ（§14）に過期として現れる。
- `open_state` に応じて分岐する：`in_progress` → 自動 reclaim（§5.2）、`failed`／`superseded` → retry claim（§5.5 末尾）、NULL → 新規 turn。

**claim（新規 turn）。** 候補の選定後、同じ txn で次を実行する。

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));   -- commit と直列化（B4 の上限評価を安全にする）
INSERT INTO strata_turns (id, session_id, turn, state, claim_token, lease_epoch, claimed_at, lease_seconds,
                          heartbeat_at, lease_until, attempt_deadline, effect_class, model)
VALUES ($id, $1, $2, 'in_progress', $token, 1, clock_timestamp(), $L, clock_timestamp(),
        clock_timestamp() + make_interval(secs => $L), clock_timestamp() + make_interval(secs => $C), $class, $model)
  -- $class: chat turn はコードが 'read' を明示的に渡す（列既定 external_write に頼らない）
ON CONFLICT (session_id, turn) DO NOTHING RETURNING lease_epoch;
INSERT INTO execution_attempts (session_id, unit_kind, unit_ref, attempt_seq, claim_token, worker_id, effect_class, transition_actor)
VALUES ($1, 'strata_turn', $id, 1, $token, $worker, $class, 'auto') RETURNING id;
```

**claim 直後の slot live 再確認。** 既存コード（:185〜196）は不一致のとき `reason='slot_not_live_at_claim'` を UPDATE して COMMIT するが、新設計ではこれを **throw → ROLLBACK** に変える（新規・reclaim・retry のすべての claim 経路で同じ）。turn の INSERT／epoch の加算／attempt の INSERT はすべて巻き戻り、Provider を呼んでいない in_progress turn と開いた attempt が残らない（残すと `$auto='off'` では in_doubt → 人間対応という無用な経路に入る）。不一致の記録は、ROLLBACK 後に別 txn で `session_events` `runtime_claim_aborted_slot_not_live` を 1 件書くだけにする。

**Provider への Idempotency-Key（Tier1）。** `{session_id}:{turn}:{input_digest}` とする。
- `input_digest` の対象は、Provider に**実際に送る要求本文の全体**とする。`strataChat` が組み立てる本文（src/contracts/strata-client.ts:63〜66）の `model`、`messages`、`stream`、`tools`（RUNTIME_TOOLS）、`tool_choice` をすべて含め、一部だけを対象にしない。
- 正規化は RFC 8785（JSON Canonicalization Scheme、JCS）に従う。オブジェクトのキーを再帰的にソートし、空白を入れず、数値と文字列を JCS の規則で直列化し、UTF-8 のバイト列にする。その sha256 の先頭 16 桁（小文字 hex）を `input_digest` とする。正規化と digest の計算は 1 つの関数にまとめ、送信する本文オブジェクトそのものから計算する（digest の対象と送る本文がずれないようにする）。
- 本文が 1 バイトでも変わればキーも変わるので、「同一キー・別本文」は構成上起こらず、それによる 409／422 も生じない。人間の回答を経た retry（回答が `messages` に加わる）、デプロイによる `tools` 定義の変更、model の変更は、いずれもキーを変える。古い応答キャッシュが返る誤りも起きない。
- 自動 reclaim では、入力が同一なら同一キーになり得る（冪等対応の Provider は前回の結果を返せる）。ただし `buildTranscript` は tool_calls の現在の状態と結果、届いた回答を読み直すため、reclaim の時点で入力が同一とは限らない。キーが変わっても冪等にならないだけで、扱いは at-least-once（Provider の計算の重複。R-03）にとどまり安全側である。設計はキーの同一性に依存しない。
- 送ったキーは attempt の `request_key` に記録する（勝者は commit で、敗者は §4.4 の観測書き込みで）。この規則を CX-01 の合格条件に含める。

**heartbeat。** driver 内の独立タイマーで実行する。各回の前に JS 側で kill switch を確認する。

```sql
UPDATE strata_turns t SET heartbeat_at = clock_timestamp(),
       lease_until = LEAST(clock_timestamp() + make_interval(secs => $L), t.attempt_deadline)
  FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
 WHERE t.session_id = $1 AND t.turn = $2 AND t.state = 'in_progress' AND t.lease_epoch = $e
   AND t.lease_until > clock_timestamp()
   AND se.id = t.session_id AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'
RETURNING t.lease_until;
```

次のいずれかの場合は、その時点で `AbortController.abort()` を呼び、試行を終える（renew の失敗は即停止）。
- 0 行
- DB エラー
- kill switch が発動中

DB には何も書かない。attempt は勝者か sweeper が閉じる。

**heartbeat タイマーの停止。** 次の 2 か所で止める。
- commit 側の fence が成功した時点（実行中だった heartbeat の結果は無視する）。
- `strataTick` の `finally`（必ず実行）。commit／failTurn が fence 以外の理由（lock／statement timeout、接続断、例外）で失敗した場合も、ここでタイマーが止まる。止まった後は延長されないので、lease は最長 L 秒で過期し、reclaim か sweeper の判定に入る（C まで延長され続けることはない）。

**commit fence と settle。** 既存の commit txn の token 再確認（:385）を、次の述語に**置き換える**。

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
SELECT 1 FROM strata_turns
 WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND lease_epoch = $e
   AND lease_until > clock_timestamp()
 FOR UPDATE;                                   -- 0 行 → throw TurnFailure('fence_rejected') → ROLLBACK
-- 以降、slot live の確認、Tool 提案、settle、usage、events はすべてこの後に置く（INV-1）
UPDATE strata_turns SET state = $state, …, updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND lease_epoch = $e;   -- settleTurn
INSERT INTO usage_records (session_id, metric, quantity, source, evidence, attempt_id) VALUES (…, $attempt_id);
UPDATE execution_attempts SET ended_at = clock_timestamp(), end_state = 'completed', end_actor = 'auto',
       observed_usage = COALESCE(observed_usage, $u), provider_request_id = COALESCE(provider_request_id, $r),
       billed = (EXISTS (SELECT 1 FROM usage_records WHERE attempt_id = $attempt_id))
 WHERE id = $attempt_id AND ended_at IS NULL;
```

- `slot_not_live_before_commit` による superseded も、この fence の後で同じ述語を使って行う。
- **failTurn** も同じ fence（advisory lock → `FOR UPDATE`、epoch と lease の述語）を通してから、settle、usage、openQuestion を実行する。fence に敗れた場合は、§4.4 の観測書き込みだけを行って終了する。
- settle の後に `strata_turns.interaction_id` を更新する UPDATE（:345 付近）も、`lease_epoch=$e` を条件にする。

**fence に敗れた commit の記録。** ROLLBACK の後に別の txn で `session_events` `runtime_commit_rejected` を 1 件書く（FI-E01 の assert 対象）。台帳の状態には触れない。

### 5.2 lease 過期：read かつ自動 reclaim が ON の場合 — 確定（PO ユーザー確認完了 2026-12-03。U1=B）

`AGENTSTACK_STRATA_AUTO_RECLAIM=read` のときだけ有効になる。既定値は `off`（U1=B により確定した規定。ON 化は §16 の再評価条件を満たした後の設定変更）。

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
UPDATE strata_turns SET lease_epoch = lease_epoch + 1, claim_token = $new, claimed_at = clock_timestamp(),
       heartbeat_at = clock_timestamp(), lease_until = clock_timestamp() + make_interval(secs => $L),
       attempt_deadline = clock_timestamp() + make_interval(secs => $C), reclaim_count = reclaim_count + 1,
       updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND effect_class = 'read'
   AND lease_until < clock_timestamp() AND reclaim_count < $turn_cap                       -- 2
   AND (SELECT COALESCE(SUM(reclaim_count), 0) FROM strata_turns WHERE session_id = $1) < $session_cap  -- 4
RETURNING lease_epoch;
```

同じ txn で、次の 4 つも実行する。
1. 旧 attempt を閉じる。
   - 旧 `lease_until >= attempt_deadline` なら `end_state='timed_out'`、それ以外は `'lost_claim'`。
   - `end_actor='auto'`。
2. 新しい attempt を INSERT する（`attempt_seq` = 新 epoch、`prev_attempt_id` = 旧 attempt）。
3. `session_events` `runtime_turn_reclaimed` を書く（既存のまま）。
4. `audit_events` `strata_turn_reclaimed` を書く（§14）。

0 行だった場合（cap 到達、external_write、kill switch 発動中で呼ばれない）は reclaim せず、§5.3 の sweeper に任せる。

### 5.3 lease 過期：自動 reclaim の対象外 → in_doubt（sweeper）

対象は、external_write の turn、`AUTO_RECLAIM=off`、cap 到達のいずれかである。sweeper は strata driver の main loop で tick ごとに実行する。**kill switch の発動中は実行しない**。

```sql
SELECT t.session_id, t.turn, t.lease_epoch FROM strata_turns t
  JOIN sessions se ON se.id = t.session_id JOIN agent_slots sl ON sl.slot_number = se.slot_number
 WHERE t.state = 'in_progress' AND t.lease_until < clock_timestamp()
   AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'
   AND NOT ($auto = 'read' AND t.effect_class = 'read' AND t.reclaim_count < $turn_cap
            AND (SELECT COALESCE(SUM(reclaim_count),0) FROM strata_turns x WHERE x.session_id = t.session_id) < $session_cap)
 LIMIT 20;
-- 各行について、個別の txn で次を実行する
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
UPDATE strata_turns SET state = 'in_doubt', reason = $reason, updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND lease_epoch = $e
   AND lease_until < clock_timestamp()
RETURNING effect_class;          -- epoch は上げない（状態の変化そのものが fence になる）
UPDATE execution_attempts SET ended_at = clock_timestamp(), end_state = 'in_doubt', end_reason = $reason, end_actor = 'system'
 WHERE unit_kind = 'strata_turn' AND unit_ref = $id AND attempt_seq = $e AND ended_at IS NULL;
UPDATE sessions SET state = CASE WHEN $class = 'external_write' OR state = 'unknown' THEN 'unknown' ELSE 'suspended' END,
       version = version + 1, last_synced_at = clock_timestamp()
 WHERE id = $1 AND released_at IS NULL
   AND state NOT IN ('cancel_requested', 'cancelled', 'completed', 'failed');   -- running 以外（waiting_* 等）も対象
-- audit 'strata_turn_in_doubt'、session_events 'runtime_turn_in_doubt'、alarm
```

`$reason` は `lease_expired_external_write`、`lease_expired_auto_reclaim_off`、`reclaim_cap_turn`、`reclaim_cap_session` のいずれか。

session の遷移先は次の 2 つに分ける。
- external_write の場合は `'unknown'`（P14 の「外部作用不明」と同じ意味）。
- read の場合は `'suspended'`（作用は無いが、人間の判断を待つ）。

slot が halt 中（`sl.enabled=false`）の過期行は sweeper の対象外で、in_progress のまま残る（unhalt 後の最初の tick で reclaim か in_doubt に倒れる。診断クエリの「保持中 lease」に過期として現れる）。

question interaction は出さない。in_doubt の解消は、すべて §5.5 の ops コマンドという単一の人間ゲートを通す。

sweeper は session が `running` 以外（稼働上限警告で `waiting_approval`、question で `waiting_input` など）でも遷移させる。開いている interaction はそのまま残り、人間の回答・判断は記録・適用されるが、session の state は G-RUN により `unknown`／`suspended` に留まる。resume 後に driver と `enforceUsageLimits` が状態を再評価する（上限超過なら警告が再度出る）。

**共通述語 G-RUN（INV-9。Tier1）。** 対象は、session の state を `unknown`／`suspended` から**非停止状態**（`unknown`、`suspended`、`cancel_requested`、`cancelled` のいずれでもない状態。`running`、`blocked`、`waiting_input`、`waiting_approval`、`completed` など）へ移す UPDATE である。これらにはすべて次の断片を付ける。断片は 1 か所（domain の共通関数）で定義し、各経路はそれを呼ぶ。

次は G-RUN の**対象外**で、断片を付けない。
- 遷移先が `unknown`／`suspended` の UPDATE（停止状態の間の移動）。本節の sweeper の CASE による `suspended → unknown`、§5.6 の intent sweeper による `→ unknown`、§5.5 の abandon による `→ suspended` がこれにあたる。
- 取消系（`cancel_requested`、`cancelled`）への遷移。人間の取消の判断を in_doubt で止めない（下記「取消と in_doubt の残存」）。

断片自身も `$target` が停止状態または取消系なら素通しにするので、対象外の経路が誤って共通関数を呼んでも正当な遷移は止まらない。

```sql
-- G-RUN：in_doubt が残る間は unknown／suspended から非停止状態へ動かさない
--   （遷移先が停止状態＝unknown／suspended のもの、取消系への遷移は対象外）
AND (sessions.state NOT IN ('unknown', 'suspended')
     OR $target IN ('unknown', 'suspended', 'cancel_requested', 'cancelled')
     OR (NOT EXISTS (SELECT 1 FROM strata_turns   x WHERE x.session_id = sessions.id AND x.state = 'in_doubt')
         AND NOT EXISTS (SELECT 1 FROM effect_intents y WHERE y.session_id = sessions.id AND y.state = 'in_doubt')))
```

適用する経路（非停止状態へ移す経路。漏れなく）と、ミューテーションで赤になる assert（§18.1）は次のとおり。
- `worker/process.ts` の `processOne` の汎用分岐（:150 付近。answer／budget／介入の反映で `nextSessionState` を書く UPDATE）→ FI-E02b-1
- 同じく `toolOutcome` 分岐（:121 付近）→ FI-E02b-2
- 既存の reconcile route（`src/app/api/v1/tool-calls/[id]/reconcile/route.ts:27`。`unknown → running`）→ FI-E02b-3
- `ops session resume`（§5.5）→ FI-E02b-4
- `ops turn resume`（§5.5。turn を閉じた後の session の UPDATE）→ FI-I03-2（Tier2。in_doubt の intent が残る状態でしか区別できないため）

Tier1 の時点では `effect_intents` がまだ無いので、断片の intent 側の `NOT EXISTS` は Tier2 の migration と同じ PR で共通関数に加える（共通関数が 1 か所なので、各経路の変更は要らない）。

G-RUN で 0 行になった場合も command は通常どおり完了させ（人間の判断は適用済み）、`session_events` に「in_doubt 残存のため state を保留」を 1 件書く。

**取消と in_doubt の残存（意図した挙動・要注意）。** complete API（取消）は、in_doubt の strata turn や intent が残っていても受け付ける。G-RUN は取消系を対象外とし、完了保留の `hasUnreconciledTool`（`worker/process.ts:303`）は `tool_calls.state='outcome_unknown'` しか見ないためである。取消が完了すると session は解放されて slot も空くが、in_doubt の turn／intent は閉じないまま残る（sweeper は `released_at IS NULL` しか見ない）。人間の取消を in_doubt で止めないための意図した挙動だが、external_write の in_doubt では、外部作用の適否が未確定のまま slot が次の session に使われる。そのため次の 2 つを必須にする。
- §14 の診断クエリ「解放済み・取消済み session に残る in_doubt」と、その alarm で目立つ形で出す。
- runbook §8（§13）の手順で、照合のうえ `ops intent reconcile` または `ops turn abandon` で閉じる。

### 5.4 ゾンビ commit の拒否（F6・F7）

| ケース | 経過 | fence の結果 |
|---|---|---|
| 奪取なし（F6） | driver A が hang したまま L を超える。誰も触らない | A の commit fence で `lease_until > clock_timestamp()` が偽になり 0 行 → ROLLBACK、`runtime_commit_rejected` を 1 件。台帳の増分は 0（FI-E01） |
| 奪取済み（F7） | B が reclaim して epoch=2 にした後、A（epoch=1）が commit | epoch 不一致で 0 行。B の commit は成功する（FI-L01／L02） |
| abandon 済み（F7） | 人間が abandon して epoch+1、state=abandoned にした後、A が commit | state と epoch がともに不一致（FI-A01） |
| 線形化点の後に過期 | A の fence 成功後、COMMIT までの間に lease_until を過ぎる | A は正常に commit する。sweeper と reclaim は行ロックを待ち、解放後に 0 行になる |

### 5.5 人間の ops コマンド：abandon／resume／retry

すべての ops コマンドに共通する規則は次のとおり。
- domain 関数として実装する。Approver 権限の管理 API と CLI ラッパーは、同じ関数を呼ぶ。
- 監査は関数の内部で必ず出す。
- 手書きの UPDATE は禁止する。
- 実行中でも使えるように、kill switch の影響は受けない（人間の判断 API は止めない、既存の方針どおり）。

**abandon**（`ops turn abandon <session> <turn> --reason`）。対象状態は `in_progress`、`in_doubt`、`failed`、`superseded`。

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
UPDATE strata_turns SET state = 'abandoned', lease_epoch = lease_epoch + 1, reason = $reason, updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state IN ('in_progress', 'in_doubt', 'failed', 'superseded')
RETURNING lease_epoch - 1 AS old_epoch, lease_epoch AS new_epoch;
-- 開いている attempt があれば end_state='abandoned'、end_actor='human'
-- sessions: running|unknown|suspended|waiting_input → 'suspended'
-- audit 'strata_turn_abandoned'：ops の domain 関数が必ず発行する
--   actor_id=実行した人間の ID、actor_role='approver'、details.actor='human'、details.via='ops_domain_fn'、
--   details に old/new epoch・理由・lease 経過秒（主体の表記規則は §14）
```

- abandoned は終端状態で、`HAVING` に数える。次の turn は新しい番号で始まる。
- slot は止めない。止まるのは当該 turn だけである。
- session をどう進めるかは、人間が `ops session resume`（running へ戻す。in_doubt が残っていれば拒否）か、既存の完結／取消で決める。

**resume**（`ops turn resume <session> <turn> --attest-no-external-effect --reason`）。対象状態は `in_doubt`。

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
UPDATE strata_turns SET state = 'superseded', lease_epoch = lease_epoch + 1, reason = 'resumed_by_human', updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state = 'in_doubt' RETURNING lease_epoch;
UPDATE sessions SET state = 'running', version = version + 1
 WHERE id = $1 AND state IN ('unknown', 'suspended') AND released_at IS NULL
   -- G-RUN（§5.3）を $target='running' で展開した形（intent 側の NOT EXISTS は Tier2 から）
   AND NOT EXISTS (SELECT 1 FROM strata_turns WHERE session_id = $1 AND state = 'in_doubt')
   AND NOT EXISTS (SELECT 1 FROM effect_intents WHERE session_id = $1 AND state = 'in_doubt');
-- audit 'strata_turn_resumed'（attest の有無・理由・old/new epoch）
```

external_write の turn では、`--attest-no-external-effect`（人間による確認の宣誓）を必須にする。resume した後は、既存の claim 経路が superseded の turn を再 claim する。

**retry claim（failed／superseded → in_progress）。** 既存の経路（question への回答後や slot の live 復帰後に、同じ turn を再実行する）にも epoch を適用する。

```sql
UPDATE strata_turns SET state = 'in_progress', lease_epoch = lease_epoch + 1, claim_token = $new, claimed_at = clock_timestamp(),
       heartbeat_at = clock_timestamp(), lease_until = clock_timestamp() + make_interval(secs => $L),
       attempt_deadline = clock_timestamp() + make_interval(secs => $C), effect_class = $class, updated_at = clock_timestamp()
 WHERE session_id = $1 AND turn = $2 AND state IN ('failed', 'superseded') RETURNING lease_epoch;
```

この経路は `reclaim_count` を加算しない。人間の判断を経た再試行であり、自動 reclaim ではないためである。resume の後は、resume 自体（+1）とこの再 claim（+1）で epoch が 2 進む。採番は単調で一意なので、2 段に分かれることに問題はない。

### 5.6 外部作用：intent → dispatch → receipt（Tier2）

```mermaid
sequenceDiagram
  participant H as 人間（承認）
  participant W as worker
  participant DB as Postgres
  participant X as 外部系
  H->>DB: 承認 allow（tool_approvals ＋ effect_intents pending を同一 txn で）
  W->>DB: txn A：dispatch claim（承認の有効性 → consume → pending→dispatched、epoch+1 → attempt）
  W->>X: 要求（Idempotency-Key: agentstack:{tool_call_id}）
  loop 毎 H 秒
    W->>DB: intent heartbeat（0 行なら abort）
  end
  X-->>W: receipt
  W->>DB: txn B：fence → applied | rejected、tool_calls 確定、attempt 終了
```

**txn A（送信前の commit。consume は送信直前の最後の手順に置き、それより前に送信を準備する段階を作らない）。**

```sql
SELECT pg_advisory_xact_lock(hashtextextended($session, 0));
UPDATE tool_approvals ta SET consumed_at = clock_timestamp()
 WHERE ta.id = $approval AND ta.tool_call_id = $tc AND ta.decision = 'allow' AND ta.consumed_at IS NULL
   AND ta.expires_at > clock_timestamp() AND ta.action_digest = $recomputed_digest
   /* #61 実装後: AND ta.revoked_at IS NULL */
RETURNING ta.id;                                           -- 0 行 → tool_calls 'failed'、session 'blocked'（FI-L09/L09b）
UPDATE effect_intents SET state = 'dispatched', current_epoch = current_epoch + 1, heartbeat_at = clock_timestamp(),
       lease_until = clock_timestamp() + make_interval(secs => $L), attempt_deadline = clock_timestamp() + make_interval(secs => $C),
       updated_at = clock_timestamp()
 WHERE tool_call_id = $tc AND state = 'pending' RETURNING current_epoch;
-- execution_attempts INSERT（unit_kind='effect_intent'、attempt_seq=current_epoch、external_dispatched=TRUE、effect_class='external_write'）
-- effect_intents.current_attempt_id を更新、tool_calls.state 'approval_pending' → 'executing'
```

**heartbeat（intent）。** strata_turns と同じ形で、述語は `state='dispatched' AND current_epoch=$e AND lease_until > clock_timestamp()` にする。

承認期限は heartbeat では見ない。consume 済みの承認は取り消せず、送信の開始後は止められないためである。承認期限が実際に効くのは txn A の consume で、期限切れなら作用 0・支出 0 で session を blocked にする（FI-L09c）。

**txn B（receipt）。**

```sql
SELECT 1 FROM effect_intents WHERE tool_call_id = $tc AND state = 'dispatched' AND current_epoch = $e
   AND lease_until > clock_timestamp() FOR UPDATE;          -- 0 行 → 観測書き込みのみ（§4.4）
UPDATE effect_intents SET state = $applied_or_rejected, resolution_reason = $why, updated_at = clock_timestamp()
 WHERE tool_call_id = $tc AND state = 'dispatched' AND current_epoch = $e;
-- tool_calls → succeeded|failed、attempt end_state='completed'|'failed'
```

**intent の sweeper。** `state='dispatched' AND lease_until < clock_timestamp()` の行は、次のように処理する。
- intent を `in_doubt` にし、tool_calls を `outcome_unknown` にする。
- session を `unknown` にする（P14 と同じ）。
- attempt を `end_state='in_doubt'` で閉じる。
- alarm を出す。

自動再送はしない（AT06・P14）。

**in_doubt の解消（人間のみ。既存の reconcile route を拡張する）。** 照合の結論ごとに次のように処理する。どの場合も `reconciled_by=人間 ID` を記録し、`current_epoch+1` で遅着の receipt を封じる。

| 照合の結論 | 処理 |
|---|---|
| 外部系で適用が確認できた | `applied`（tool_calls は succeeded） |
| 適用されていないことが確認できた | `not_applied`（**終端**）。作用が必要なら P14 のとおり新しい tool_call として再提案する |
| どちらとも確認できない | in_doubt のまま。dwell の上限（§8）で alarm を再度出す |

**同一キーでの再 dispatch**（`ops intent redispatch`）は、in_doubt からだけ、`tool_definitions.external_idempotency='idempotency_key'` の Tool に限り、Approver の操作で `dispatched` に戻す（epoch+1、キーは不変）。これは U2-A の条件である — 確定（PO ユーザー確認完了 2026-12-03。U2=A）。

### 5.7 reclaim 上限 → slot の circuit breaker

```sql
-- in_doubt への遷移を commit するたびに評価する（同じ txn の後段）
SELECT COUNT(*) FROM execution_attempts a JOIN sessions se ON se.id = a.session_id
 WHERE se.slot_number = $slot AND a.end_state = 'in_doubt' AND a.ended_at > clock_timestamp() - INTERVAL '60 minutes';
-- 3 以上なら次を実行
UPDATE agent_slots SET enabled = FALSE, halt_reason = 'circuit_breaker', halted_at = clock_timestamp(), halted_by = 'system',
       version = version + 1
 WHERE slot_number = $slot AND halt_reason IS NULL;
-- audit 'slot_circuit_breaker_tripped'、alarm
```

- 作動した後は、その slot の claim、reclaim、heartbeat、dispatch がすべて `sl.enabled` 判定で止まる。heartbeat が止まるので、進行中の fetch も中断される。
- 解除は `ops slot unhalt --reason`（Approver、監査付き）からだけ行う。自動では復帰しない。
- **dwell の上限**：in_doubt のまま 4 時間を超えた turn・intent が出たら、alarm を再度出し、その slot を `halt_reason='in_doubt_dwell'` で停止する。

## 6. 状態機械

```mermaid
stateDiagram-v2
  [*] --> in_progress: claim（epoch=1）
  in_progress --> completed: commit（fenced）
  in_progress --> failed: failTurn（fenced）
  in_progress --> superseded: slot 非 live（fenced）
  in_progress --> in_progress: 自動 reclaim（read・ON・cap 内、+1）
  in_progress --> in_doubt: sweeper（lease 過期・対象外）
  failed --> in_progress: 人間の回答後の retry（+1）
  superseded --> in_progress: retry（+1）
  in_doubt --> superseded: ops resume（+1）
  in_progress --> abandoned: ops abandon（+1）
  in_doubt --> abandoned: ops abandon（+1）
  failed --> abandoned: ops abandon（+1）
  superseded --> abandoned: ops abandon（+1）
  completed --> [*]
  abandoned --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> pending: 承認 allow
  pending --> dispatched: txn A（consume、epoch+1）
  dispatched --> applied: receipt（fenced）
  dispatched --> rejected: receipt（fenced）
  dispatched --> in_doubt: sweeper（lease 過期）
  in_doubt --> applied: 人間の照合（+1）
  in_doubt --> not_applied: 人間の照合（+1）
  in_doubt --> dispatched: ops redispatch（同一キー・冪等 Tool のみ、+1）
  applied --> [*]
  rejected --> [*]
  not_applied --> [*]
```

**slot。** 状態は `enabled=true`（halt_reason が NULL）と `enabled=false`（halt_reason が ops_halt／circuit_breaker／in_doubt_dwell）の 2 つ。halt は自動でも手動でも起こり得るが、unhalt は人間だけが行う。

**session（既存の値を流用する）。**
- 取消・終了以外の状態（`running`、`waiting_*` など）から sweeper によって、external_write なら `unknown`、read なら `suspended` へ移る（既に `unknown` なら `unknown` のまま）。
- abandon によって `suspended` へ移る。
- `unknown`／`suspended` から非停止状態へは、in_doubt が 0 件のときだけ動かせる（G-RUN、INV-9）。停止状態の間の移動（sweeper の `suspended → unknown`、abandon の `→ suspended`）は G-RUN の対象外。`running` へ戻す経路は §5.3 の 5 経路（`ops turn resume`、`ops session resume`、reconcile、`processOne` 汎用分岐、`toolOutcome` 分岐）。取消系への遷移は G-RUN の対象外。

## 7. reclaim 方針 — 確定（PO ユーザー確認完了 2026-12-03。U1=B）

U1 の答えにかかわらず変わらない部分（PO が確定）：

1. **クラスは claim の時点で永続的に宣言する**（`strata_turns.effect_class`）。reclaim の時点で推測してはならない。列の既定値は `external_write`（fail-closed）とする。
2. `read` と宣言できるのは、「Provider への chat 呼び出しで、driver が Tool を実行せず提案するだけ」の turn に限る。Tool の実行は、人間の承認を経て別の単位（effect_intents／outbox）で行う。read という性質はこのコード構造で担保する。さらに CX-09（Provider 側にサーバーサイドの Tool や副作用が無いこと）の実証を、自動 reclaim を有効にする条件とする。
3. external_write の lease 過期は、in_doubt と alarm で扱い、自動 reclaim はしない（4 名のレッドライン）。
4. kill switch の発動中は reclaim を止める。reclaim はすべて監査に残す。cap と breaker は必須とする（§5.7、§8）。

**設定切替。** `AGENTSTACK_STRATA_AUTO_RECLAIM=off|read`。不正な値なら起動時に throw する。

| U1 | 設定 | 挙動 |
|---|---|---|
| A | `off` に固定（`read` の指定は起動時に拒否） | 全クラスで過期 → in_doubt。S3／S4 の期待値を「reclaim ではなく in_doubt」に書き換える |
| **B（確定）** | 既定 `off`。CX-09 と G3 の reclaim 訓練に合格し、その記録が g3-evidence.md に載ってから `read` | 合格までは A と同じ。合格後は read を自動で回復（1 turn あたり 2 回まで） |
| C | 初日から `read` | B の合格条件を外したもの（PO は非推奨） |

`off` のときも、S1〜S9 の偽バックエンド訓練は `read` 設定で常設し続ける。こうしておくと、ON にした時点で回帰していないことを示せる。FI-I04 と FI-I05 は両方の設定で回す。

## 8. lease の寸法、heartbeat、timeout の初期値

**設定キーと単位。**

| 記号 | キー | 単位 | 既定（chat turn） |
|---|---|---|---|
| provider_timeout | `AGENTSTACK_STRATA_TIMEOUT_MS`（既存） | ms | 30000 |
| H | `AGENTSTACK_STRATA_HEARTBEAT_MS`（新） | ms | 10000 |
| L | `AGENTSTACK_STRATA_LEASE_SECONDS`（既存。意味を「延長幅」に変更） | s（整数。`strata_turns.lease_seconds` に保存） | 40（現行 120 から変更） |
| C | `AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS`（新） | ms | 150000 |
| tick_deadline | `AGENTSTACK_STRATA_TICK_DEADLINE_MS`（新。§10 の watchdog） | ms | 180000 |

**式（設計式と起動時検証は同一）。** 起動時に次のすべてを検証し、違反したら throw する（0、負の値、等号の境界を単体テストで確認する）。
1. `0 < L×1000 ≤ 3600000`（`strata_turns_lease_seconds_check` と一致）
2. `0 < H` かつ `4H ≤ L×1000`（heartbeat が 1 回の延長幅の中で 4 回試みられる）
3. `L×1000 ≤ C`（違反すると claim の INSERT が `strata_turns_deadline_check` に毎 tick 違反するため、起動時に拒否する）
4. `C ≥ 4 × provider_timeout + 30000`
5. `tick_deadline ≥ C + 30000`

既存の `timeout < lease` 検証は、上の 4 に置き換える（4 は `timeout < C` を含む）。

**縮退寸法の例外（drill 専用）。** 偽バックエンドの drill は寸法を縮めて決定性と実行時間を確保するため、式 4 を満たさない（下表の drill 行：4×1s+30s=34s > 6s）。`AGENTSTACK_ENABLE_TEST_HOOKS=1`（§9。live では起動不能）のときに限り、式 4 を `provider_timeout < C` に緩める。式 1〜3・5 は drill でも緩めない。

| クラス・用途 | provider_timeout | H（heartbeat） | L（延長幅） | C（絶対上限） | warn | alarm |
|---|---|---|---|---|---|---|
| **Limited preview の chat turn（read）** | 30s（現行どおり） | 10s | 40s（既定の 120s から変更） | 150s | heartbeat の遅れ > 2H（20s） | lease 過期 |
| 長い read（将来） | 120s | 15s | 60s | 510s | > 30s | lease 過期 |
| external_write の intent | Tool 定義ごと | 10s | 40s | Tool 定義ごと（式を満たすこと） | > 20s | 過期で即 in_doubt |
| drill（偽バックエンド。縮退寸法の例外） | 1s | 0.5s（500ms） | 2s | 6s | — | — |

| 上限・閾値（Limited preview の初期値） | 値 |
|---|---|
| turn ごとの自動 reclaim の上限 `$turn_cap` | 2（1 turn あたり最大 3 試行） |
| session ごとの自動 reclaim 累計の上限 `$session_cap` | 4（`SUM(reclaim_count)`。`maxTurns` の迂回を塞ぐ） |
| slot の breaker | 直近 60 分に in_doubt の attempt が 3 件 |
| in_doubt の dwell 上限 | 4 時間（alarm の再発出と slot の halt） |

**見直し方法。** 初期値は CX-02 の実測（Provider latency の p99）が出る前の仮の値である。次の 2 つの時点で見直し、結果を本書と g3-evidence.md に記録する。
- G3 の実終端訓練の後：`L ≥ 2 × p99`、`C ≥ 4 × p99_timeout + 30s` を満たすように再設定する。
- Limited preview の 2 週間後：reclaim の発生頻度と breaker の誤作動件数をもとに、cap と breaker の閾値を見直す。

## 9. テストフックとフォールト注入の gate（PH9 入口の前提・D9）

- `AGENTSTACK_*_TEST_*`（`AGENTSTACK_WORKER_TEST_HANG_MS`、`…_HANG_AFTER_APPLY_MS`、`AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS` など）は、`AGENTSTACK_ENABLE_TEST_HOOKS=1` のときだけ読む。それ以外のときにフックの env が設定されていたら、起動時に throw する（無視ではなく拒否）。
- `ENABLE_TEST_HOOKS=1` のときは、次の場合に起動を拒否する。
  - Strata の `BASE_URL` が loopback 以外
  - `NODE_ENV=production`
- API の `faultInjection` は、`ENABLE_TEST_HOOKS` が無ければ `'none'` 以外を 400 で返す。live slot の session では常に 400 とする。
- 起動時に、test hooks の有効／無効を log と audit に 1 件残す。

## 10. outbox を lease 化しない方針とハングへの対処（D6・全会一致）

**結論。** outbox は lease 化しない。今は存在しない「processing の残骸 → 奪取 → 二重処理」という経路を新たに作ってしまうためである。ハングは整合性の問題ではなく**可用性の問題**であり、lease では解決しない。design.md §7（2026-11-27）の「lease 導入はこのケースも同時に解消する」は誤りとして訂正する。

**対処の中身。**
- **worker 用の DB プール**（API 用とは別の値）に次を設定する：`statement_timeout=15s`、`lock_timeout=5s`（advisory lock の待ちにも効く）、`idle_in_transaction_session_timeout=30s`。
- **migration は timeout の対象外とする。** worker と strata driver は現在、同じプールで `ensureDatabase`（migration の advisory lock と DDL）を実行している（`src/server/db.ts:10`・`:58`、`worker/index.ts:7`、`worker/strata-runtime.ts:589`）。このまま timeout を掛けると、API と同時に起動したとき migration lock の待ちが 5s を超えて起動に失敗し得る。そこで `ensureDatabase` は timeout を設定しないプール外の専用接続（`pg.Client`）で実行し、完了して接続を閉じた後に timeout 付きの worker プールを作る（timeout は プールの `options`／`connect` 時の `SET` で付け、migration 用接続には付けない）。既存の drill のハング（4s）は上限内に収まる。上限を超えるハングを扱う drill は、上限を明示した専用設定で実行する。
- **watchdog（2 層構成）。**
  1. **プロセス内**：tick ごとの deadline timer を置き、超過したら `process.exit(非 0)` する。値は outbox 専用 worker が 60s、strata driver（outbox と同じプロセス）が `C+30s=180s`。async の停滞だけを検知でき、event loop の同期ブロックは検知できない。
  2. **プロセス外**：worker が tick ごとに `last_tick_at` をファイルに書く。コンテナの `HEALTHCHECK` がそれを判定し、オーケストレーターの restart 方針が再起動する。素の Docker Compose は unhealthy なコンテナを自動では再起動しないので、その構成では人間の対応（runbook §7）になる。これは残余リスク R-02 として扱う。
- 終了してもロールバックされるので安全（単一 txn の構造）。INV-2（processing=0）を全 drill で assert する。

**残余リスク。** ハングした worker が担当するコマンドは、watchdog が終了させるまで（最大で約 60〜180s ＋ 再起動の時間）止まる。カーネルの凍結や VM の停止は、人間が対応するまで止まったままになる（U3）。

## 11. PH9 入口条件チェックリスト

PH9 に入る前に、次のすべてが満たされていること（試験は main で緑、起票系項目は Issue 起票済みで可）。ここでいう PH9 入口とは、Strata worker による live turn の**常用実行**の入口である。指示書の PH9 状態「実装・検証完了（完了扱い保留）」とは別概念で、指示書 Q02 系の「入口」概念とも同じではない。既存の一発 probe（2026-11-28・PR #49/#50）や #40 の実環境 drill は本チェックリストの対象外。本チェックリストを指示書のゲート条件へ反映するか否かは CTO 承認事項で未実施。

- [ ] B1：過期判定を DB 時計だけにする（JS の `Date.now()` 判定を削除）＋ FI-C01／C01b
- [ ] B2：commit、settle、failTurn の fence を epoch ＋ lease の有効性へ置き換える（§5.1）＋ FI-E01
- [ ] B4：`maxTurns` の迂回を修正する（turn／session の cap、候補クエリの置き換え §5.1、HAVING に abandoned を追加、`enforceTurnLimit` も同じ、`AGENTSTACK_STRATA_AUTO_RECLAIM` の設定解析）＋ FI-E02a（Tier0 部分：cap 到達で reclaim UPDATE が 0 行、session が候補から外れ他 session が進む、HAVING が abandoned を数える）。in_doubt への遷移と breaker を含む全体（FI-E02b）は Tier1 で検証する
- [ ] B5：テストフックの env gate とフォールト注入 API の拒否（§9）＋ FI-G01
- [ ] B8：worker プールの timeout 群（§10）＋ FI-T01
- [ ] B6：P12 の実装 Issue を**起票済み**であること（4h、`approval_ttl_minutes`、期限の判定を DB 時計に）。実装の完了は「実外部 Tool の live 化」の前提
- [ ] migration 010 の Tier0 部分（§4.1 の列と CHECK。→ 実ファイルは 011・012。§4 冒頭注記参照）と、runtimeConfig／lease_seconds の境界の単体テスト
- [ ] FI-L09、FI-L10 が緑
- [x] Issue #36 の設計に対する**意思決定者承認**（U1〜U3 を暫定値のまま入口に進めることの可否を含む。承認前は live turn の常用実行を行わない） → 2026-12-03 承認完了（PO。Issue #36 の承認記録コメントに記録）
- [x] U1〜U3 のユーザー確認の状況を記録していること。PH9 入口は暫定値のままでよいが、**Limited preview の入口では確認完了が必須**（下記） → 2026-12-03 確認完了（PO が B/A/A を確定。Issue #36 の承認記録コメントに記録）

本チェックリストが PH9 入口条件の正である。design.md §7（2026-12-01 の項）は本節を要約して参照する。

**Limited preview（chat の live）の入口**＝Tier1 の全部が緑であること、加えて次の 3 点。
- [ ] runbook §7〜§9 の実ファイルへの反映
- [ ] ops コマンドの実装
- [x] **U1〜U3 のユーザー確認完了**（暫定値のまま Limited preview に進まない。回答が PO 推奨と異なる場合は、§7・§16 の切替で反映し、影響する drill を再実行してから進む） → 2026-12-03 確認完了（B/A/A 確定。回答は PO 推奨と一致したため切替・drill 再実行は不要）

**実外部 Tool の live の入口**＝Tier2 の全部が緑であること、加えて次の 3 点。
- [ ] #61 revoked
- [ ] P12 の実装の完了
- [ ] U2 の条件（§16）

## 12. 試験計画（D11）

**原則。**
- **mock の緑は G3 の証拠ではない。**
- sleep で待つ非決定的なテストは不合格とする。決定性は crafted な行（DB 時計と JS 時計で判定が分かれる行を作る）と縮退した寸法で確保する。
- 各 drill に「fence／ガードを外したときに壊れる assert」を 1 行添える（ミューテーション規約）。

**red-first の扱い。** main に skip を置くことも、CI を常時赤にすることも禁止する。実装 PR の中で「先に赤の commit（CI ログを PR 本文に引用）→ 修正の commit で緑」の順に示し、緑になってからマージする。

**着地順（順序依存。Tier の順に並べる）。** Tier0：FI-T01 → FI-C01 → FI-E01 ‖ FI-G01（G01 は独立に並行可）→ FI-E02a。Tier1：FI-L01／L02 → FI-L07 → FI-L11 → FI-A01／A02 → FI-I04／05 → FI-E02b（sweeper・breaker・ops が揃ってから）。Tier2：FI-I01 → FI-I02 → FI-I03。

**FI-E02 の 2 段化。** QA の FI-E02 は、Tier0 で検証できる部分（E02a）と、Tier1 の sweeper／breaker／ops が無いと緑にできない部分（E02b）に分ける。下記の数え方では、E02a と E02b を合わせて 1 本（FI-E02）と数える。

**drill の本数の数え方。** 下表の個別 ID は 28 ある。QA 定義の「drill 23 本」は、次の 5 つを除いて数えたものである。
- FI-E02a と FI-E02b は 2 段で 1 本（FI-E02）
- FI-C01b は FI-C01 に、FI-A02 は FI-A01 に付属
- FI-L09d は単体テスト（drill ではない）
- FI-L03' は全 drill に共通の assert

23 本の内訳：FI-T01、C01、E01、E02、G01、L01、L02、L04、L05、L06、L07、L08、L09、L09b、L09c、L10、L11、A01、I01、I02、I03、I04、I05。QA 交叉レビューの内訳「既存 11 本＋新規 12 本」は、既存の FI-L03 を共通 assert の FI-L03' に置き換えたため、正しくは「既存 10 本＋新規 13 本」である（合計の 23 本は変わらない）。実装ゲートの機械照合は、個別 ID 28 本（と §18.1 の sub-assert）のすべてについて行う。sub-assert の採番に FI-E02b-5 の欠番がある（当該 assert は FI-I03-2 へ移したため）。FI-I03-1 は FI-I03 本体の assert を暗黙に指す。照合は §18.1 の一覧を正とする。

| Tier | 段階の条件 | drill（配置） |
|---|---|---|
| **0** | PH9 入口前（前提バグの修正と同じ PR） | FI-T01、FI-C01(+b)、FI-E01、FI-E02a（lease-fencing-check）。FI-G01（test:kill の軽量版）。FI-L09（workflow-check）。FI-L10（strata S13）。runtimeConfig と lease_seconds の CHECK 境界（単体） |
| **1** | chat の Limited preview の前 | FI-L01、L02、L05、L06、L11（strata S10〜S15）。FI-L04、L07、E02b、A01、A02（lease-fencing-check）。FI-L08（kill-switch-check）。FI-I04、I05（lease-fencing-check、§7 の両設定）。FI-L03'（全 drill 共通の assert） |
| **2** | 実外部 Tool の live の前 | FI-I01 → I02 → I03（execution-intent-check）。FI-L09b、L09c（workflow-check）。FI-L09d（単体、P12 の実装後） |
| **3** | G3・人間立会い・実終端 | CX-01〜CX-09。Tier1 の reclaim／fence 系（FI-L01、L02、E01、I04、I05）を実終端で再実施 |

**Tier0 実装 PR の意味同一性の照合範囲。** 本書の正典 SQL（§5.1、§5.2）は、Tier1 の `execution_attempts` があることを前提に書いてある。Tier0 の実装 PR（§17-2）は、次の部分集合について正典と意味が同一であることを照合する。CTO ゲートは、除外した部分を Tier0 の指摘対象にしない。
- **一致を要する（Tier0）**：§4.1 の列・CHECK・index・既存行の移行。候補クエリ（§5.1）の全文。claim の advisory lock と `INSERT strata_turns`（`lease_epoch`、`heartbeat_at`、`lease_until`、`attempt_deadline`、`effect_class` の明示的な宣言）。claim 直後の slot 再確認の throw → ROLLBACK。commit／settle／failTurn の fence 述語（advisory lock → `lease_epoch = $e AND lease_until > clock_timestamp()` の `FOR UPDATE`）と、書き込みをすべてその後に置く順序（INV-1）。`interaction_id` 更新の epoch 条件。reclaim UPDATE（§5.2）の WHERE 句と SET 句、`$auto` の既定 off。`runtime_commit_rejected` と `runtime_turn_reclaimed` の session_events。
- **照合から除く（Tier1 以降で照合）**：`execution_attempts` の INSERT／UPDATE のすべて（claim、commit、reclaim の手順 1・2、§4.4 の観測書き込み）、`usage_records.attempt_id`、`billed`、`request_key` と Idempotency-Key の送出、heartbeat（§5.1）、sweeper と G-RUN（§5.3）、`agent_slots` の halt と breaker、§14 の audit_events。
- Tier0 には heartbeat が無いので、lease は claim 時の L 秒で固定になる。Provider の応答が L を超えると commit は fence に敗れて ROLLBACK される（fail-closed。初期値は L＝40s、timeout＝30s なので通常は起きない）。
- 除いた部分は、Tier1 の PR で正典の全文と照合する。

| ID | 検証内容（主な assert） | fence を外すと |
|---|---|---|
| FI-T01 | advisory lock を握ったまま A がハング → B は timeout で有界にエラーとなり、A を kill した後に B が完了。他の session の進捗が 0 にならない | B が無期限に待ち、CI が凍る |
| FI-C01／C01b | JS 時計では未過期・DB 時計では過期となる crafted 行で、判定が DB 側だけで行われる（誤奪取 0）。renew の失敗で即停止 | 誤奪取が 1 件以上 |
| FI-E01 | 第 2 driver を起動しないまま、ゾンビが commit を試みる → 台帳の増分 0、`runtime_commit_rejected` 1 件 | ゾンビの commit が成功 |
| FI-E02a（Tier0） | `$auto='read'` で reclaim を強制し続けても `reclaim_count` は 2 で止まり（reclaim UPDATE が 0 行）、それ以後の Provider 呼び出しの増分は 0。その session は候補から外れ、同じ slot の他の live session の turn が進む。crafted の abandoned 行が HAVING と `enforceTurnLimit` の両方で数えられる。sub-assert：-1 候補からの除外と他 session の進行、-2 reclaim 関数の直接呼びで 0 行、-3 HAVING と `enforceTurnLimit` を別々に（§18.1） | 無限に reclaim／他 session が停止 |
| FI-E02b（Tier1） | E02a の続きで、cap に達した turn が sweeper により in_doubt になる（`reason='reclaim_cap_turn'`）。`waiting_approval` の session でも `suspended` に倒れ、answer／budget の反映後も G-RUN により running に戻らない（INV-9）。breaker は人間の解除コマンドでだけ戻る。sub-assert -1〜-4、-6 は G-RUN の経路ごと・候補クエリの in_doubt 条件（§18.1） | in_doubt のまま running に戻る／breaker が自動復帰 |
| FI-G01 | テストフックの env と `ENABLE_TEST_HOOKS` 無しの組み合わせで起動を拒否する。API の faultInjection は 400 で、副作用 0 | 本番でフックに到達できる |
| FI-L01／L02 | 古い epoch での commit が拒否される（第 2 driver を実起動）。settle は 1 件だけ | 二重 commit |
| FI-L04 | ハングを診断クエリで検知でき、watchdog または §7 の手順で退避できる | 検知不能 |
| FI-L05 | Provider の呼び出し回数 ＝ attempt の件数。billed=false の観測分を突合できる（INV-3） | 支出が過少に報告される |
| FI-L06 | 奪取した側が正常に完了し、`runtime_turn_reclaimed` がちょうど 1 件 | 証拠が欠ける |
| FI-L07 | heartbeat 中の正当な driver は 2 本の並走 driver に奪われない。token は不動 | 誤奪取 |
| FI-L08 | kill switch の発動中は reclaim と sweeper が 0。in-flight の turn は commit 前に破棄される | 発動中に状態が変化する |
| FI-L09／09b／09c | 承認の期限切れ（`expires_at` を過去に UPDATE する、期限値に依存しない書き方）で consume が 0 行 → failed／blocked、作用 0、自動再要求 0、それ以後の Provider・外部呼び出しの増分 0 | 期限切れでも実行される |
| FI-L09d | 期限は既定 240 分で、定義版で上書きできる（単体） | — |
| FI-L10 | Provider が無応答 → failed／`provider_timeout`、question 1 件、呼び出し 1 回（自動再試行しない） | 自動再試行 |
| FI-L11 | 2 本の driver が同時に reclaim → reclaim event 1 件、呼び出し 1 回 | reclaim storm |
| FI-A01／A02 | abandon で epoch+1、ops domain 関数が発行した人間主体の監査（`actor_role='approver'`、`details.actor='human'`、`details.via='ops_domain_fn'`）、それ以後の commit の拒否、slot は止まらない。すべての遷移に監査行が対応する | 遅着の commit が成功／監査漏れ |
| FI-I01 | intent の作成中に crash → 原子性、dispatch の増分 0 | 半端な状態が残る |
| FI-I02 | 再 dispatch しても冪等キーが完全に一致し、epoch だけが +1 | キーが変わる |
| FI-I03 | dispatch 直後に kill → in_doubt のまま。自動 applied と自動 redispatch は 0、`reconciled_by` は人間だけ。sub-assert -2：in_doubt の intent が残る間は、`ops turn resume` の後も session が `suspended` のまま（G-RUN、§18.1） | 自動で閉じる／intent を残したまま running に戻る |
| FI-I04／I05 | external_write は奪取されず in_doubt になる。read は（ON のとき）奪取が維持される。sub-assert（I04）：-1 過期した external_write の session があっても同じ slot の他 session が進む、-2 過期した external_write の crafted 行に reclaim 関数を直接呼ぶと 0 行（§18.1） | クラスが無視される |
| FI-L03' | `outbox.status='processing'` は常に 0（INV-2） | — |

| CX（G3・実終端） | 内容 |
|---|---|
| CX-01 | Provider が冪等キー（`{session_id}:{turn}:{input_digest}`、§5.1）に対応しているか。合格条件：同一の本文（JCS で正規化した後）の再送で同一キー・同一結果が返る。人間の回答を経た retry や `tools` 定義の変更ではキーが変わり、新しい応答が返る。`request_key` が attempt に記録される。自動 reclaim でのキーの同一は合格条件にしない（入力が変われば変わり得る。§5.1） |
| CX-02 | latency の p99（§8 の再設定の根拠）と時計の skew |
| CX-03 | 429 などで reclaim storm が起きないか |
| CX-04 | finish_reason と usage の形 |
| CX-05 | 長い turn と lease の関係 |
| CX-06 | 子エージェントの検知 |
| CX-07 | キーの失効とローテーション |
| CX-08 | 実 Tool の receipt 照合（state_query） |
| **CX-09** | Provider 側にサーバーサイドの Tool や副作用が無いこと（read 宣言の前提、U1-B の ON 条件） |

**新しい script 2 本と CI。**
- `scripts/lease-fencing-check.ts`（FI-T01、C01(b)、E01、E02a、E02b、A01／A02、L07、L04、I04、I05）
- `scripts/execution-intent-check.ts`（FI-I01〜I03。intent が自動 reclaim されないこと＝INV-7 の intent 側は FI-I03 で確かめる。FI-I04／I05 は turn 側だけで、lease-fencing-check が担う）

それぞれ独立した DB を使い、子プロセスは `fault-injection-child.ts` の方式を流用する。CI の増分は各 +2〜3 分で、`timeout-minutes: 30` の内側に収める。

**drill の記録の書式（再現できる証拠の単位）。** 次の項目をそろえる。
- コマンドの全文、env（秘匿値は伏せる）
- migration の版、git SHA
- 日時、ホスト、観察者
- 各 assert の実際の観測値の抜粋
- 恒久的な保存先

子プロセスのログは `/tmp` ではなく、CI の artifact かリポジトリ内の除外ディレクトリに保存する。

## 13. runbook 手順の草案（実ファイルへの反映は別 Issue）

**§7 ハングした worker。** プロセスの停止を abandon より前に置く。そうしないと、ハング中のプロセスが外部呼び出しを続け得る。

1. 診断する：§14 の診断クエリで、該当 turn／intent の epoch、heartbeat の遅れ、reclaim_count、他の session の待ち状況を記録する。
2. 対象プロセスを `kill <PID>` で止める。global の kill switch はハングには効かず、env の変更には再起動が要る。slot だけを止めたい場合は `ops slot halt`。
3. attempt 台帳で外部作用の有無を確認する（`external_dispatched`、`provider_request_id`）。不明なら先に進まない。
4. `ops turn abandon`、または sweeper による in_doubt を待つ。
5. 外部作用が無いと確認できた場合だけ `ops turn resume --attest-no-external-effect` を実行する。
6. usage（billed=false の観測分を含む）と、外部の請求・作用件数を突合する。差異は残余リスク台帳に転記する。

**§8 abandon／resume／halt／breaker の解除。** 次の supported コマンドだけを使い、手書きの SQL は禁止する。
- `ops turn abandon|resume`
- `ops session resume`
- `ops slot halt|unhalt`
- `ops intent reconcile|redispatch`

**取消・解放済み session に残る in_doubt（最初に確認する）。** 取消は in_doubt が残っていても受け付けられ、slot は次の session に使われ得る（§5.3「取消と in_doubt の残存」）。§14 の診断クエリ「解放済み・取消済み session に残る in_doubt」が 1 件以上なら、dwell の alarm を待たずに処理する。
1. 行の `session_id` で対象を特定する（slot 番号で探さない。slot は既に別の session が使っている可能性がある）。
2. intent（external_write）は、外部系で receipt や状態を照合し、`ops intent reconcile <tool_call> --outcome applied|not_applied --reason` で閉じる。外部作用の有無を確かめられない間は閉じない。
3. turn は `ops turn abandon <session> <turn> --reason` で閉じる。
4. 照合の結果（外部作用があったか）を、取消した利用者に伝える。

どれも Approver 権限を要し、理由の入力を必須とし、監査は ops の domain 関数が出す（`actor_role='approver'`、`details.actor='human'`、`details.via='ops_domain_fn'`）。breaker の解除前に、原因（Provider 障害、クラスの誤宣言など）を記録する。

**§9 question の再投入。** 現行 §6 の「失効 question からの復帰」の手書き SQL を、`ops question reissue <interaction> --reason` に置き換える。expires_at だけを延長し、version は上げず、監査（`strata_interaction_reissued`）は ops の domain 関数が、実行した人間を主体として出す（`actor_role='approver'`、`details.actor='human'`、`details.via='ops_domain_fn'`）。コマンドが実装されるまでは §6 を残し、「非推奨・監査漏れの危険」と注記する。

## 14. 可観測性の最小セット（D13）

**audit_events（必須の action）。** すべてに `details` として old_epoch、new_epoch、`claim_token` の sha256 先頭 12 桁、lease の経過秒、attempt_seq、理由を持たせる。session_events（人間向け）も現行どおり併記する。

**主体の表記規則（3 つの軸を区別する）。**

| 軸 | 列 | 値 |
|---|---|---|
| 遷移の主体 | `details.actor` | `auto`（driver の自動処理）／`system`（sweeper・breaker・起動処理）／`human`（人間の操作） |
| 記録者のロール | `audit_events.actor_role`／`actor_id` | 自動・system は既存どおり `actor_role='system'`、`actor_id='worker'`。人間は `actor_role='approver'`（ops は Approver 権限、§13）、`actor_id`＝人間の ID |
| 発行経路 | `details.via` | `driver`／`sweeper`／`ops_domain_fn`（ops の domain 関数。管理 API と CLI はこれを呼ぶ）／`startup` |

| action | `details.actor` | `actor_role` | `details.via` |
|---|---|---|---|
| `strata_turn_reclaimed` | auto | system | driver |
| `strata_turn_in_doubt`、`strata_reclaim_cap_reached` | system | system | sweeper |
| `strata_turn_abandoned`、`strata_turn_resumed` | human | approver | ops_domain_fn |
| `slot_circuit_breaker_tripped` | system | system | sweeper |
| `slot_halted`、`slot_unhalted` | human | approver | ops_domain_fn |
| `effect_intent_in_doubt` | system | system | sweeper |
| `effect_intent_reconciled`、`effect_intent_redispatched` | human | approver | ops_domain_fn |
| `strata_interaction_reissued` | human | approver | ops_domain_fn |
| `test_hooks_enabled` | system | system | startup |

dwell 上限による halt（§5.7）は `slot_halted` を `details.actor='system'`、`actor_role='system'`、`details.via='sweeper'`、`halt_reason='in_doubt_dwell'` で記録する。

**診断クエリ（health が 200 を返してもハングを見抜くため、DB 側から監視する）。**

```sql
-- 保持中の lease と、最も古い heartbeat の遅れ
SELECT count(*), max(clock_timestamp() - heartbeat_at) FROM strata_turns WHERE state = 'in_progress';
-- in_doubt の件数と最長の滞留時間
SELECT count(*), max(clock_timestamp() - updated_at) FROM strata_turns WHERE state = 'in_doubt';
-- 計上していないが観測した支出（L3）と、支出不明の件数
SELECT count(*) FILTER (WHERE observed_usage IS NOT NULL) AS unbilled_observed,
       count(*) FILTER (WHERE observed_usage IS NULL)     AS spend_unknown
  FROM execution_attempts WHERE billed = FALSE AND unit_kind = 'strata_turn' AND ended_at IS NOT NULL;
-- 解放済み・取消済みの session に残る in_doubt（0 件が正常。1 件以上で alarm、runbook §8）
SELECT 'turn' AS kind, t.session_id, t.turn::text AS ref, se.state, se.released_at
  FROM strata_turns t JOIN sessions se ON se.id = t.session_id
 WHERE t.state = 'in_doubt' AND (se.released_at IS NOT NULL OR se.state IN ('cancel_requested', 'cancelled'))
UNION ALL
SELECT 'intent', y.session_id, y.tool_call_id, se.state, se.released_at
  FROM effect_intents y JOIN sessions se ON se.id = y.session_id
 WHERE y.state = 'in_doubt' AND (se.released_at IS NOT NULL OR se.state IN ('cancel_requested', 'cancelled'));
-- INV-3 の違反（0 件でなければならない）
SELECT u.id FROM usage_records u LEFT JOIN execution_attempts a ON a.id = u.attempt_id
 WHERE u.source = 'strata_runtime' AND u.metric LIKE 'tokens_%' AND u.occurred_at > '<010 適用時刻>'
   AND (a.id IS NULL OR a.billed = FALSE);
```

in_doubt で receipt が NULL のものは、「支出 0」ではなく「**支出不明**」と表示する。

**worker の /health。** 既存の `running`／`killSwitch` に次の項目を足す。
- `testHooks`、`autoReclaim`
- `lastTickAt`
- `heldLeases`、`maxHeartbeatLagSec`
- `inDoubtCount`
- `breakerSlots`
- `watchdogRestarts`

**alarm。** 起点は次の 7 つ。24/7 の paging は必須にしない — 確定（PO ユーザー確認完了 2026-12-03。U3=A）。
- heartbeat の遅れ > 2H
- lease の過期
- in_doubt の発生
- cap への到達
- breaker の作動
- dwell 4h
- 解放済み・取消済み session に残る in_doubt（発生した時点で通知する。dwell を待たない）

alarm は発生から 5 分以内に届けることを目標にする。G3 のときに、通知が実際に人間に届くことを確認する。

## 15. 残余リスク台帳

| ID | リスク | 受容主体 | 再評価の条件 |
|---|---|---|---|
| R-01 | ハングした worker が担当コマンドを止める（約 60〜180s ＋ 再起動。watchdog で抜けられない停止は人間の対応まで続く）— 確定（PO 2026-12-03。U3=A） | PO（確認完了） | U3 の確定時（→ 2026-12-03 確定＝A。推奨一致のため設計変更小。preview で停止が月 2 回を超えたときは技術条件として維持） |
| R-02 | 素の Docker Compose では unhealthy なコンテナが自動で再起動されない | PO | ステージング／本番の PaaS を選定したとき（DR-DEPLOY-01） |
| R-03 | read の自動 reclaim により、Provider の計算が重複する（1 turn あたり最大 3 回分、オンプレは時間の記録のみ）— 確定（PO 2026-12-03。U1=B） | PO | クラウド LLM の接続時（#69 の予算と連動）、CX-01 の結果 |
| R-04 | クラスの誤宣言（read の呼び出しに隠れた副作用がある） | CTO | CX-09 の結果、Provider を変更したとき |
| R-05 | 冪等キーも状態照会 API も無い外部系で、二重作用が起こり得る（U2-A では live にしないことで回避）— 確定（PO 2026-12-03。U2=A） | PO（確認完了） | U2 の確定時（→ 2026-12-03 確定＝A。推奨一致のため設計変更小。新しい Tool を導入ときは技術条件として維持） |
| R-06 | 人間による照合の誤り（not_applied の判断ミスで二重作用が起こる） | PO | in_doubt の照合件数の実績 |
| R-07 | lease の過期で、正当な遅い応答を失う（fail-closed） | CTO | CX-02 の p99 |
| R-08 | GC や VM の一時停止が L を超えると、reclaim または in_doubt が起こる | CTO | CX-02、CX-05 |
| R-09 | 閾値が厳しすぎて、breaker が誤作動する（可用性が下がる） | PO | preview の 2 週間後の見直し |
| R-10 | P12 の実装までは、本番の承認期限が 1h のまま（安全側） | PO | P12 の Issue の完了 |
| R-11 | ops コマンドが実装されるまで、runbook と実体がずれる（§6 の手書き SQL が残る） | ESC | Tier1 の出口 |
| R-12 | paging の経路が実際に届くかは未実証 | ESC | G3 での確認 |

## 16. ユーザー判断待ち（U1〜U3）の現状

→ **2026-12-03 更新**: U1〜U3 のユーザー確認完了（PO が B/A/A を確定。Issue #36 の承認記録コメント 2026-12-03T08:20:09Z）。下表の「暫定値」は確定値となり、切替の手段と再評価の条件は技術条件として維持する。

| ID | 暫定値 | 切替の手段 | 再評価の条件 |
|---|---|---|---|
| U1 | B — 確定（PO ユーザー確認完了 2026-12-03） | `AGENTSTACK_STRATA_AUTO_RECLAIM`（A=off 固定、C=初日から read） | ユーザーの回答、CX-09 と G3 の reclaim 訓練の結果 |
| U2 | A — 確定（PO ユーザー確認完了 2026-12-03） | `tool_definitions.external_idempotency` が `'none'` の Tool を live の能力表から外す（B は外さず人間照合の運用、C は外部 Tool の live を全面禁止） | ユーザーの回答、CX-01／CX-08 の結果 |
| U3 | A — 確定（PO ユーザー確認完了 2026-12-03） | 運用体制の宣言（B は冗長化とオンコール、C は全専門家と PO が否定） | ユーザーの回答、Limited preview の計画を承認するとき |

## 17. 別 Issue にするもの

1. **P12 の承認期限の実装**：`agent_definition_versions.approval_ttl_minutes`（既定 240）を追加する。`tool_approvals.expires_at` と interaction の期限を別の列にする。期限の判定を DB 時計で行う。FI-L09d を加える。PH9 入口で「起票済み」であることが条件、実外部 Tool の live 化で「完了」が条件。
2. **#36 の実装 Tier0**：§11 の B1、B2、B4、B5、B8、migration 010 の §4.1（→ 実ファイルは 011・012。§4 冒頭注記参照）、候補クエリの置き換え（§5.1）、claim 直後の slot 再確認の ROLLBACK 化、`AGENTSTACK_STRATA_AUTO_RECLAIM` の設定解析（既定 off）、§8 の起動時検証、migration 用接続の分離（§10）、FI-T01、C01、E01、G01、E02a。
3. **#36 の実装 Tier1**：heartbeat（`strataTick` の finally での停止を含む）、sweeper、G-RUN の非停止状態へ移す全経路への適用（§5.3。intent 側の述語は Tier2）、cap と breaker、`execution_attempts`、`agent_slots` の halt、ops コマンド（abandon／resume／halt／unhalt／question reissue）、reconcile route の条件追加、health と診断。
4. **#36 の実装 Tier2**：`effect_intents`、`tool_definitions.external_idempotency`、`tool_calls` の `executing`（B7 の正規化）、txn A／B、intent の sweeper、reconcile と redispatch の拡張。
5. **#61 revoked**：実外部 Tool を live にするための前提ゲート（chat の preview の前提にはしない）。
6. **watchdog**：プロセス内の tick deadline、プロセス外の `last_tick_at` と HEALTHCHECK、restart 方針。
7. **runbook の実ファイル更新**：§7〜§9 の反映、§6 を非推奨と注記。
8. **g3-evidence.md の更新**：「mock の緑は G3 の証拠ではない」を示す境界の 2 行と、CX-09 の行を追加する。
（旧 9 の「design.md §7（2026-11-27 Issue #11 の項）の訂正」は、本 PR で対応済みのため別 Issue にしない。該当文の末尾に「→ 2026-12-01 の項で訂正」の注記を付け、2026-12-01 の項に訂正内容を記載した。）

## 18. 不変条件 × SQL 述語 × drill の対照表（実装ゲートの機械判定用）

実装 PR の CTO／QA ゲートでは、各行について「述語が正典の位置にあること」と「drill が緑で、ミューテーション（述語を外す）で赤になること」を確認する。列「正典の位置」は本書の節を指す。

| INV | 守るための SQL 述語・制約（要旨） | 正典の位置 | drill（Tier） |
|---|---|---|---|
| INV-1 fence 後にだけ書く | `SELECT 1 FROM strata_turns WHERE session_id=$1 AND turn=$2 AND state='in_progress' AND lease_epoch=$e AND lease_until > clock_timestamp() FOR UPDATE`（advisory lock の後）。settle／interaction_id 更新は `lease_epoch=$e` 付き | §5.1 | FI-E01（0）、FI-L01／L02（1）、FI-A01（1） |
| INV-1 の例外（観測書き込み） | `UPDATE execution_attempts … WHERE id=$attempt_id AND claim_token=$token AND observed_usage IS NULL AND billed=FALSE` | §4.4 | FI-L05（1） |
| INV-1（intent） | `… FROM effect_intents WHERE tool_call_id=$tc AND state='dispatched' AND current_epoch=$e AND lease_until > clock_timestamp() FOR UPDATE` | §5.6 txn B | FI-I02、I03（2） |
| INV-2 processing=0 | `SELECT count(*) FROM outbox WHERE status='processing'` = 0 | §3 | FI-L03'（全 drill） |
| INV-3 billed と usage の一致 | §14 の INV-3 違反クエリが 0 行。commit で `billed = EXISTS (usage_records WHERE attempt_id=…)` | §5.1、§14 | FI-L05（1） |
| INV-4 in_doubt を閉じるのは人間 | `CHECK (state <> 'not_applied' OR reconciled_by IS NOT NULL)`。in_doubt からの遷移 SQL は ops の domain 関数にだけ存在する | §4.3、§5.5、§5.6 | FI-I03（2）、FI-A02（1） |
| INV-5 DB 時計だけ | 候補クエリ・reclaim・sweeper の `lease_until < clock_timestamp()`。JS の `Date.now()` 判定が無いこと | §5.1、§5.2、§5.3 | FI-C01／C01b（0） |
| INV-6 reclaim の有界性 | `reclaim_count < $turn_cap AND (SELECT COALESCE(SUM(reclaim_count),0) …) < $session_cap`（reclaim UPDATE と候補クエリの両方） | §5.1、§5.2 | FI-E02a-1〜3（0）、FI-E02b（1）、FI-L11（1）。位置ごとは §18.1 |
| INV-7 external_write は自動 reclaim しない | 候補クエリと reclaim UPDATE の `effect_class='read'`、列既定 `'external_write'`、intent には自動 redispatch の経路が無いこと | §4.1、§5.1、§5.2、§5.6 | FI-I04-1／-2、I05（1）、FI-I03（2）。位置ごとは §18.1 |
| INV-8 kill switch 中は状態不変 | sweeper と reclaim を kill switch 発動中に呼ばない（JS 側の検査）。heartbeat も発動中は abort | §5.1、§5.3 | FI-L08（1） |
| INV-9 in_doubt が残る間は戻らない | 候補クエリの `COUNT(*) FILTER (WHERE t.state='in_doubt') = 0`、G-RUN 断片（非停止状態へ移す 5 経路。停止状態の間の移動と取消系は対象外） | §5.1、§5.3 | FI-E02b-1〜4、-6（1）、FI-I03-2（2）。位置ごとは §18.1 |
| 補：試行は単位ごとに同時 1 本 | `UNIQUE INDEX execution_attempts_one_open … WHERE ended_at IS NULL` | §4.4 | FI-L11（1）、FI-L05（1） |
| 補：冪等キーは epoch で変わらない | `CHECK (idempotency_key = tool_call_id)` | §4.3 | FI-I02（2） |
| 補：承認の消費 | `ta.expires_at > clock_timestamp() AND ta.consumed_at IS NULL AND ta.action_digest = $recomputed_digest` | §5.6 txn A | FI-L09／L09b／L09c（0／2） |
| 補：halt 中は enabled に戻らない | `CHECK (halt_reason IS NULL OR NOT enabled)` | §4.2 | FI-E02b（1） |
| 補：lease は絶対上限を越えない | `CHECK (lease_until <= attempt_deadline)`、heartbeat の `LEAST(…, attempt_deadline)`、起動時検証 3（`L ≤ C`） | §4.1、§5.1、§8 | 単体（§8 の起動時検証と CHECK の境界。Tier0） |

### 18.1 多層防御のミューテーション対応表

同じ不変条件を複数の位置で守っている述語は、1 か所だけ外しても既存の drill が緑のままになり得る。実装ゲートでは次の表の「外す位置」を **1 か所ずつ** 外し（同時に複数は外さない）、「赤になる assert」が実際に赤になることを確認する。表に無い位置を足した PR は、同じ形式で行を足す。

| 不変条件 | 外す位置 | 赤になる assert（drill、Tier） | 赤になる理由・注記 |
|---|---|---|---|
| INV-6 | 候補クエリの in_progress 条件の `reclaim_count < $turn_cap`、および `SUM(reclaim_count) < $session_cap` | FI-E02a-1（0）：cap に達した session が候補から外れ、同じ slot の他 session の turn が進む | 候補に残ると `LIMIT 1` で毎 tick 選ばれ、reclaim UPDATE が 0 行で null を返すので、他 session が進まない |
| INV-6 | reclaim UPDATE（§5.2）の `reclaim_count < $turn_cap` と session 累計の副問い合わせ | FI-E02a-2（0）：cap に達した crafted 行に、候補クエリを通さず reclaim 関数を直接呼ぶ → 0 行、epoch 不変、Provider 呼び出し 0 | 通常の tick では候補クエリが先に除外するので、reclaim UPDATE の cap には届かない。直接呼びでだけ検出できる |
| INV-6 | 候補クエリ HAVING の `'abandoned'`、`enforceTurnLimit` の `'abandoned'`（2 か所） | FI-E02a-3（0）：crafted の abandoned 行を含めて `maxTurns` に達した session が候補にならないこと、`enforceTurnLimit` が上限到達と判定すること、を別々の assert にする | 1 つの assert で両方を見ると、片方を外しても緑のままになる |
| INV-1／INV-6 | reclaim UPDATE の `state = 'in_progress' AND lease_until < clock_timestamp()`（行ロック後の再評価） | FI-L11（1）：2 本の driver が同じ候補を同時に選んでも、reclaim event は 1 件、Provider 呼び出しは 1 回 | 先に reclaim した側が `lease_until` を未来にするので、後の側は再評価で 0 行になる。FI-L11 は cap の除去を検出しない（後の側は cap に届く前に 0 行になる）。cap は FI-E02a-2 が担う |
| INV-7 | 候補クエリの in_progress 条件の `t.effect_class = 'read'` | FI-I04-1（1）：過期した external_write の turn を持つ session があっても、同じ slot の他 session の turn が進む | 候補に残ると、reclaim UPDATE が 0 行で他 session が止まる。in_doubt への遷移（sweeper）だけを見る assert では検出できない |
| INV-7 | reclaim UPDATE の `effect_class = 'read'` | FI-I04-2（1）：過期した external_write の crafted 行に reclaim 関数を直接呼ぶ → 0 行、epoch 不変 | 候補クエリが先に除外するので、直接呼びでだけ検出できる |
| INV-7（intent） | intent の sweeper（§5.6）が `in_doubt` 以外へ倒す、または自動で再 dispatch する変更 | FI-I03（2）：自動 applied と自動 redispatch が 0 | intent には自動 reclaim の経路そのものを置かない |
| INV-9 | 候補クエリの `COUNT(*) FILTER (WHERE t.state = 'in_doubt') = 0` | FI-E02b-6（1）：in_doubt の turn を持つ `running` の crafted session があっても、同じ slot の他 session の turn が進む | 毎 tick 選ばれて retry UPDATE が 0 行になり、他 session が止まる |
| INV-9（G-RUN） | `processOne` の汎用分岐 | FI-E02b-1（1）：`waiting_approval` で sweeper により `suspended` になった session に answer／budget を反映しても `suspended` のまま | 現行の E02b の本体 |
| INV-9（G-RUN） | `toolOutcome` 分岐 | FI-E02b-2（1）：in_doubt の turn が残る `unknown` の session に Tool の結果が届いても `unknown` のまま | — |
| INV-9（G-RUN） | reconcile route | FI-E02b-3（1）：in_doubt の turn が残る session の `outcome_unknown` の tool_call を reconcile すると、tool_call 側の照合は記録されるが、session は `unknown` のまま | route は既存の check script と同じ呼び方で叩く（domain 関数だけを呼ぶと、route からの呼び出し漏れを検出できない） |
| INV-9（G-RUN） | `ops session resume` | FI-E02b-4（1）：in_doubt が残る session の resume は 0 行で、`session_events` に保留が 1 件書かれる | — |
| INV-9（G-RUN） | `ops turn resume` の後の session の UPDATE | FI-I03-2（2）：in_doubt の intent が残る session で turn を resume しても `suspended` のまま | Tier1 では turn を閉じれば in_doubt が 0 件になるので区別できない。intent が入る Tier2 で検出する |
| INV-9（G-RUN） | 共通関数の `$target` 素通し（停止状態・取消系） | 単体（1）：in_doubt が残る session について、共通関数に `$target` = `unknown`／`suspended`／`cancelled` を渡すと素通し、`running` を渡すと 0 行 | 対象外の経路は共通関数を呼ばないので、drill では検出できない。経路が誤って呼んだ場合の保険で、単体テストで確認する |
