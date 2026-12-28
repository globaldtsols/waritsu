# Waritsu（和律）ロールバックランブック

作成日: 2026-11-27（PH10 準備・CTO 模擬協議）
対象: Docker Compose / クラウド PaaS 共通の手動運用手順。
本ランブックは **テンプレート** であり、実環境（ステージング/本番）での実行は G3 ゲート時の人間承認を要する（設計方針 §実行基盤）。

## 1. キルスイッチ（セッション開始停止）

もっとも影響の小さい可逆的な止血手段。**自動進行のみを止める**ため、既有人間操作（承認・回答・閲覧）は引き続き可能。

### 発動

`.env.local`（gitignore 済み）に `AGENTSTACK_KILL_SWITCH=1` を設定してから、コンテナを作り直します。コンテナの環境変数は**作成時に読み込まれる**ため、シェルへのインライン指定（`AGENTSTACK_KILL_SWITCH=1 docker compose up ...`）はコンテナへ伝わりません。

```bash
docker compose up -d --force-recreate app worker
# API（Next.js）側: 新規タスク起動 API が 503 になる
# ワーカー側: claim（自動進行）が停止し、保留中のコマンドはそのまま保持される
```

- 環境変数は **呼び出しごとに読み取る**ため、理論上はアプリ内リセットでも切替可能だが、運用上はコンテナ再生成で確実に適用する。
- `--force-recreate` は再作成完了まで数秒だけ旧コンテナが有効な過渡窓があるため、再生成完了後に状態確認（`docker compose ps`。Podman＋外部 compose プロバイダの場合は STATUS 列に health 注記が出ないため、`podman inspect --format '{{.Name}} {{.State.Health.Status}}' <container>` で health を確認する。container 名は `podman compose ps` の NAME 列を使う。app / worker はともに `start_period: 30s` のため再生成直後は最大 30 秒程度 `health: starting` が続くが失敗ではない）を行い、期待状態に至らなければ再実行する。
- ワーカーのヘルスエンドポイント（`/health`、既定 `127.0.0.1:3101`・`WORKER_HEALTH_PORT`）は **コンテナ内部のみでホスト公開しない**ため、コンテナ内から確認する:
  ```bash
  docker compose exec worker node -e "fetch('http://127.0.0.1:3101/health').then(r=>r.text()).then(console.log)"
  # 発動中: {"running":"claiming_halted","killSwitch":true,"mode":"mock"}（HTTP 503）
  ```

### 効果の確認

1. ワーカー `/health`（上の `docker compose exec worker`）で `running` が `claiming_halted`・`killSwitch: true`（HTTP 503）になること。
2. 新規セッション起動 API が 503 を返すこと。
3. 保留中の `commands` / `outbox` が `pending` のまま変化しないこと（`scripts/kill-switch-check.ts` が CI で毎回検証）。
4. `/health/live`（worker: 3101・driver: 3102）と Web の `/api/health` は kill switch 発動中も **常に 200**（`{"status":"live"}`・Issue #159(f)）。「プロセス生存」と「claim 停止」を分離して判定する。Container Apps は exec probe 非対応のため、liveness にはこれらを使い、停止状態の判定は `/health`（503）と kill switch 状態で行う。

### 503 応答の切り分け（2026-12-07 追記・#85）

kill switch 発動の 503 と認証・セッション系の 503 を混同しないための切り分け表（監視の基本線は §6: TCP 接続不能＝プロセス停止、HTTP 503＝アプリ生存済み）。

| 症状 | 原因 | 対応 |
|---|---|---|
| タスク起動 API が 503 | kill switch 発動（本節） | 上記「発動／解除」の手順で状態確認・解除判断 |
| 管理者ログイン API が 503「Admin sign-in is not configured」 | 前提環境変数不足（`AGENTSTACK_EMERGENCY_LOGIN_ENABLED`・管理者認証情報・`AGENTSTACK_SESSION_SECRET`・`AGENTSTACK_ADMIN_TOTP_SECRET`） | サーバーログの `[auth] login prerequisites missing` に欠損の変数名が記録される。runbook-idp-setup.md §3 の事前準備を確認 |
| 管理者ログイン API が 503「Sign-in is temporarily unavailable」 | セッションレジストリ（`auth_sessions`）への登録失敗（DB 障害） | サーバーログの `[auth] session registration failed` を確認し、DB の稼働状態を調べる |
| API リクエストが 503「Session verification is temporarily unavailable」 | proxy がレジストリに到達できない（DB 障害） | サーバーログの `[proxy] session registry check failed` を確認。DB 復旧で自動復帰する（Cookie は消去されない） |

### 解除

```bash
# .env.local から AGENTSTACK_KILL_SWITCH を外す（または 0 に設定）
docker compose up -d --force-recreate app worker
```

解除後、保留コマンドは自動で再処理され、タスクは `queued → starting` に再開する（kill-switch-check の手順 3・4 が検証）。

> **スコープ注意**: 本節の `docker compose up -d --force-recreate` が対象するのは compose サービス（app / worker / postgres）のみ。Strata live ランタイム driver（§6・`npm run worker:strata`）は独立起動で compose の管理外のため、本節の再生成ではカバーされない。kill switch の状態を driver へ反映するには、当該プロセスを別途停止・再起動する必要がある。

## 2. アプリリリースのロールバック

前提: マイグレーションは **フォワードオンリー**（設計 PH10 / D16）。旧バージョンへの戻しはコードのみ。

1. 原因の PR を特定し、`git revert <merge-commit>` を行った PR を作成（force push 禁止）。
2. CI（typecheck / unit / integration / build / e2e / 各 check）の緑を確認してマージ。
3. 旧 DB スキーマは新しいカラム・テーブルの追加のみが想定されるため、ロールバック後のアプリは既存カラムの無視で動作する。**データdestructive なリネーム・drop を行う場合はマイグレーションレビューで禁止する。**
4. ロールバック後: ヘルスチェック → 保留コマンドの再処理確認 → 直近セッション 1 件の動作確認。

Azure CD デプロイ（staging／production）のロールバックは、deploy.yml へ**直前のイメージ digest を指定して再適用する**ことが基本（IaC ランブックと同じ「宣言的な再適用」）。設計と手順の詳細は [design-cd-pipeline.md](design-cd-pipeline.md) §6 を参照。**実環境での実行は未実施**（Azure 環境セットアップ待ち。実施証跡は同 §6 に記録予定）。

## 3. エージェント定義のロールバック（P15）

エージェント定義はバージョン管理されており、旧バージョンを再アクティブにするだけでロールバックできる（実装は P15 本則、実環境運用はこのランブックに紐づく）。

1. ダッシュボード（または API）で該当エージェントの現行バージョンを停止。
2. 直近の健全なバージョンを再アクティブ。
3. 新セッションには旧バージョンが適用されることを確認。実行中セッションは継続中のため影響を評価（必要なら当該セッションのみ強制完了）。

## 4. データロールバック

- **原則行わない。** セッション・usage は監査証跡であり、削除ではなく状態遷移（released/cancelled）で扱う。
- 誤投入データの隔離が必要な場合は隔離テーブル（#36 で起案済み、PH6 §4 方針）へ移す運用とし、物理削除は本番では禁止。

## 5. ロールバック後検証チェックリスト

- [ ] ワーカー `/health`（`docker compose exec worker` 経由）が期待状態（キルスイッチ解除済みなら `running: true`・`killSwitch: false`）
- [ ] `/health/live` が 200（プロセス生存・kill switch 発動中も 200 のまま）で、`/health` の状態（503＝キルスイッチ発動中）と整合
- [ ] 保留コマンドが再処理され `delivered_observed` になる
- [ ] ダッシュボードのセッション一覧が正常表示
- [ ] 人間承認・回答 API が応答する
- [ ] usage 台帳に二重計上がないこと（ロールバック中の再処理で発生しうるため確認）

## 6. Strata live ランタイム driver の運用（#40・2026-12-01 追加）

2026-12-27 追随: Access トークン失効・ローテーション手順は廃止。Azure エンドポイントは未公開化（公開経路なし）。手順本文は歴史的記録として残す。

`worker/strata-runtime.ts` は Strata（live 枠）Session の turn を進行する driver。
**モックのワーカー（worker/index.ts）とは独立起動**で、live 枠（`agent_slots.mode='live' AND provider='strata_onprem'`）のみを対象にする。

### driver の起動

```bash
# .env.local に AGENTSTACK_STRATA_BASE_URL / AGENTSTACK_STRATA_API_KEY / AGENTSTACK_STRATA_MODEL が必要（未設定なら起動時 throw=fail-closed）
npm run worker:strata
# 任意: AGENTSTACK_STRATA_TIMEOUT_MS(既定30000) / AGENTSTACK_STRATA_MAX_TURNS(既定8) / AGENTSTACK_STRATA_LEASE_SECONDS(既定40)
#       AGENTSTACK_STRATA_HEARTBEAT_MS(既定10000) / AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS(既定150000) / AGENTSTACK_STRATA_TICK_DEADLINE_MS(既定180000)
# 起動時検証（設計 §8 の 5 式、違反で throw。L=LEASE_SECONDS×1000 / T=TIMEOUT_MS / A=ATTEMPT_DEADLINE_MS / K=TICK_DEADLINE_MS）:
#   0 < L <= 3600000 / 4*HEARTBEAT_MS <= L / A >= L / A >= 4*T+30000（test hooks 時のみ T < A に緩和）/ K >= A+30000
# 注意: **T と L の関係は起動検証しない**（heartbeat による lease 延長は Tier1 未実装）。
#   Provider 応答が lease（既定 40 秒）を超えると、正当な唯一 driver の commit までも fence に
#   拒否され得る（台帳増分ゼロ・Provider 課金だけ発生）。この fence 拒否の痕跡が
#   runtime_commit_rejected（fence 専用の監査イベント）。commit txn が DB エラーで死ぬ経路は
#   別イベント runtime_commit_db_error を参照（下の監視節）。
```

- turn の台帳は `strata_turns`（migration 009）。Provider 呼び出しは DB トランザクション外、commit は lease fence 付き: advisory lock の下で `state='in_progress' AND lease_epoch 一致 AND lease 有効（DB 時計）` を `FOR UPDATE` で確認（設計 §5.1）。lease takeover で二重 commit しない。`claim_token` は監査専用識別子。
- driver は Tool を**提案するだけで承認しない**（HR13）。承認は人間が decisions API 経由でのみ行う。
- kill switch 発動中は claim 停止・既存 in_progress turn は commit 前に破棄（turn は in_progress のまま残る）。
  自動復帰は `AGENTSTACK_STRATA_AUTO_RECLAIM=read` の設定時のみ、read effect の lease 過期分を他 driver が
  reclaim して進む。**既定（off）では自動復帰しない**：driver は該当 turn について
  `session_events.event_type='runtime_lease_expired_awaiting_human'` を 1 件だけ立てて人間判断を待つ
  （自動で再度 Provider を叩かないのが意図）。判断後は下記の診断 SQL で対象を特定し、人間が
  `abandoned` 化または AUTO_RECLAIM=read での継続を選ぶ。`abandoned` 化の ops コマンド（ph9 設計 §5.5）は
  **Tier1 未実装** — 実装までは下記の「暫定 abandon 手順」で監査を残して行う（監査なしの手書き UPDATE は禁止）。
- driver の `/health`（既定 127.0.0.1:3102、`STRATA_HEALTH_PORT`）と mock worker の `/health`
  （既定 127.0.0.1:3101、`WORKER_HEALTH_PORT`）は kill switch 発動中は **503** を返す
  （プロセス存活と claim 停止を監視区別できる。worker 503 はエスカレーションエンジニア・レビュー指摘で対称化、drill S6c）。
  別枠で同ポートの `/health/live` は kill switch 発動中も常に 200（liveness・Issue #159(f)）。
  待ち受けアドレスは `AGENTSTACK_HEALTH_BIND_ADDRESS`（既定 127.0.0.1）で Container Apps の
  probe 向けに `0.0.0.0` へ変更できる。Web 側の liveness は `/api/health`。

### driver / ワーカーの停止と監視

- **能動的 exit 経路が 2 つある**: ① strata driver の watchdog が 1 tick の超過（既定
  `TICK_DEADLINE_MS=180000`、strata-runtime.ts §10）で `exit(1)`、② 未捕捉例外（strata driver は
  tick 内で吸収するが、worker/index.ts もループ本体 try/catch で継続優先）。いずれも**プロセスが
  自発的にいなくなる**経路で、kill switch でも 503 でもない。
- 監視の区別: **TCP 接続不能＝プロセス停止**、**HTTP 503＝kill switch 発動**。3101（モック worker、
  `WORKER_HEALTH_PORT`）/3102（driver）の両ポートをこの 2 状態で分離したアラートにすること。
- **停止中は claim も announce も走らない**（`runtime_lease_expired_awaiting_human` は tick 内で
  発行される）。API とダッシュボードが生きていても live/モックの進行は無言で止まっている。
- 常駐は supervisor が管理する: ローカル構成では repo の `docker-compose.yml` が app/worker に
  `restart: unless-stopped` と healthcheck を設定済み。クラウド（Container Apps 等）では
  プラットフォームの restart ポリシーが supervisor となる。
- Postgres 側の `lock_timeout`（5 秒・`55P03`）と `statement_timeout`（15 秒・`57014`）による失敗は
  **有界の通常失敗**で、lease fence の異常でも `runtime_commit_rejected` とは無関係。ここを
  fence 不具合と誤読して監査なしの手書き `strata_turns` UPDATE を走らせないこと（上の暫定手順を使う）。
- **commit txn が DB エラーで死ぬ経路（Provider 応答確定＝課金発生済み）**は
  `session_events.event_type='runtime_commit_db_error'` がちょうど 1 行残る（error code と
  「観測 usage …（台帳未計上）」付き・drill FI-C02）。**failTurn txn が死ぬ経路も**
  `runtime_fail_turn_db_error` として対に痕跡を残す（drill FI-C03）。自動再試行はしない
  （turn は in_progress のまま、loop は backoff を続ける）。運用上の注意:
  ① イベントの summary は「**台帳増分未確認**」— COMMIT 応答喪失（サーバ側ではコミット済み）の
  in-doubt 窓があるため、**必ず診断 SQL（下記）で `strata_turns`/`usage_records` の実状態を確認
  してから**再実行・abandon を判断すること（確認なしの再実行は Provider 二重課金・Tool 提案
  二重登録を招き得る）。② code が SQLSTATE 以外（`ECONNRESET` 等や非 DB 注記付き）の場合は
  Postgres ではなくアプリ/プール側の異常を疑うこと。③ **usage_records に該当 row が無いことを
  「Provider 未実行」の証拠にしないこと** — commit 前に殺される窓（DB エラー・watchdog exit(1)・
  SIGKILL・**kill switch 破棄**）では台帳は空のまま Provider 側だけ課金され得る。kill switch 破棄は
  台帳痕跡がなく、driver stdout に観測 usage 付きで 1 行出るだけ（log rotation で消え得る）。
  課金突合の正は Provider 側の請求であり、この窓を含む請求突合訓練を本番投入前に推奨する
  （プロセス外からの SIGKILL では runtime_commit_db_error も残らない点に注意）。

### lease 過期 turn の診断 SQL

```sql
-- 自動復帰不可で滞留中の turn（人間待ちイベントの対応対象）。lease_owner は最後に lease を
-- 握った driver プロセス識別子（host:pid:uuid・診断専用）。
SELECT t.session_id, t.turn, t.lease_epoch, t.lease_until, t.reclaim_count, t.lease_owner,
       t.effect_class
  FROM strata_turns t
 WHERE t.state = 'in_progress' AND t.lease_until < clock_timestamp()
 ORDER BY t.lease_until;

SELECT session_id, summary FROM session_events
 WHERE event_type = 'runtime_lease_expired_awaiting_human' ORDER BY created_at DESC LIMIT 20;
```

### lease 過期 turn の暫定 abandon 手順（ops turn abandon は Tier1 未実装）

ph9 設計 §5.5 が想定する（design.md §7・2026-12-01 記録の 538 行「人間が ops コマンドで abandon／resume／retry を決める手順」も同一手順を参照）
 ops コマンドは**未実装**で、実装は Limited preview の条件にも数えられている（design.md:555）。
実装までのあいだは下記の暫定手順で **監査を必ず残す**（監査なしの手書き UPDATE は `docs/ph9-execution-lease-fencing-design.md` §13 の hand-written SQL 禁止に反する）。
session を続行しない場合は、あわせて通常の終了（cancel）手順で枠（`slot_reservations`）も解放する。

```sql
-- 対象は上記診断 SQL で特定し、3 か所のプレースホルダを置換する。
-- UPDATE が 0 行なら他プロセスが既に状態を変えたことなので COMMIT せず診断をやり直す。
BEGIN;
UPDATE strata_turns
   SET state = 'abandoned', lease_epoch = lease_epoch + 1,
       reason = 'provisional abandon by <実施者ID>: <理由>', updated_at = NOW()
 WHERE session_id = '<session ID>' AND turn = <turn 番号> AND state = 'in_progress'
 RETURNING lease_epoch;
INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
VALUES ('<実施者ID>', 'human', 'strata_turn_abandoned', '<session ID>',
        '{"turn": <turn 番号>, "reason": "<理由>", "provisional": true}'::jsonb);
COMMIT;
```

- **本手順だけでは session は停止しない**。対象 turn が消えるだけで session は `running` のままなので、
  driver は次 turn を進め Provider を呼び続ける（設計の abandon が伴う `sessions → suspended` は
  ph9 設計 §5.5 の ops domain 関数実装まで行わない）。Provider 呼び出し自体を止めたい場合は
  cancel（枠解放）または kill switch を併用すること。
- `lease_epoch + 1` で、古い lease を握ったままの zombie driver の commit を fence が拒否する（設計 §5.1）。
- action 名 `strata_turn_abandoned` は**本 runbook が暫定定義したラベル**（ops コマンド実装時に正本名へ差し替える）。

### 枠の live/manual への切替え（事前承認・監査必須）

```sql
-- 対象枠の旧予約が解放済みであることを確認してから
UPDATE agent_slots SET mode = 'live', provider = 'strata_onprem' WHERE slot_number = 4;  -- 承認済み Strata 割当枠に限る
INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
VALUES ('<承認者ID>', 'approver', 'slot_mode_switched', '4',
        '{"reason": "G3 実ランタイムゲート実施", "approved_by": "<承認者>", "period": "<実施期間>"}'::jsonb);
```

戻す場合は `mode` を `'mock'`（または `'manual'`）に戻し同様に `slot_mode_switched` を監査する。live 枠は起動 API の枠選択で**モック枠優先**なので、live 転用は明示的な枠指定（当該枠しかない場合）に限定される。

### リハーサル（偽バックエンド・G3 証拠ではない）

```bash
npm run test:runtime:strata
```

偽 OpenAI 互換サーバーに対して S1〜S9 を実行（自動承認しない／commit 前 SIGKILL で無 commit→reclaim exactly-once／lease fencing／turn 上限停止／kill switch 追従／並列 tool_calls は先頭のみ提案し残りを破棄／finish_reason 欠落は失敗扱い／応答中の lease takeover は commit 前フェンスで台帳を書かない）。**緑でも G3 の実環境実施に代えられない。**

### 実環境での訓練手順（人間立会い・G3 実施）

1. 上記で live 枠へ切替え（監査付き）。
2. 実終端の環境変数で `npm run worker:strata` を起動し、テスト Task を 1 件開始。
3. Tool 提案が自動実行されないこと（ダッシュボードで承認待ち確認）→ 人間承認して実行。このとき勝った driver が提案した turn 番号と承認された Tool・応答本文の対応を 1 件確認する（takeover 後も提案と人間の判断がずれていないことの証跡）。
4. driver プロセスを `kill -9` → 台帳が commit 前で止まり lease 過期後に reclaim されることを `strata_turns` / `session_events` で確認。
5. `AGENTSTACK_KILL_SWITCH=1` で driver・起動 API が止まり、解除で再開することを確認。
6. 実施記録（日時・SHA・run・観察者）を Issue #40 に添付し、残存リスクの PO 承認を取得。

残余リスク注記: 起動時の `timeout < lease` 検証は provider 二重叩きの窗口を**縮小**するだけで消去ではない
（fetch 完了後の commit 遅延で lease は依然過期しうる）。provider 二重叩きは at-least-once の残余リスク
として PO 承認説明に明記すること。

### 失効 question からの復帰（operator 手順）

driver が開く question（失敗 turn・turn 上限・終了宣言保留）の有効期限は 72 時間。
過期すると answers API は 410 を返し、そのままでは session は `waiting_input` から復帰できない
（完結/取消で捨てるしかなくなる）。週末跨ぎの Provider 障害などでは下記の再投入手順で復帰する。

```sql
-- 1) 失効した open question を確認
SELECT id, session_id, title, expires_at FROM interaction_requests
 WHERE kind = 'question' AND state = 'open' AND expires_at <= NOW();

-- 2) 有効期限だけ延長する（version は上げない: answers API が
--    expectedVersion == version を照合するため、再回答可能にするのは expires_at のみ）
UPDATE interaction_requests
   SET expires_at = NOW() + INTERVAL '3 days'
 WHERE id = '<上の interaction id>' AND kind = 'question' AND state = 'open';

-- 3) 再投入したことが追跡できるように監査する
INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
VALUES ('<operator ID>', 'operator', 'strata_interaction_reissued', '<interaction id>',
        '{"reason": "<失効復帰の理由>", "reissued_by": "<氏名>", "original_expires_at": "<元の expires_at>"}'::jsonb);
```

延長後は人間が通常どおり answers API で回答でき、同じ turn の再実行条件（回答の
`delivered_observed`）が満たされる。question を増やさず期限だけ延ばすため、エスカレーションの
重複は発生しない。

### Cloudflare Access サービス トークンの失効・ローテーション（operator 手順・#40 決定①・**廃止・歴史的記録**）

> 2026-12-27 追随（PR #190・Change Plan v1.0）: 公開エンドポイントの Cloudflare Access クライアント認証は撤去され、API キーのみで認証する。以下は当時の手順の歴史的記録であり、現行の運用手順ではない。Access トークンの失効・ローテーションは発生しない。

Azure 展開エンドポイント（https://llm-harumi-01l.globaldtsols.com/）は Cloudflare Access 配下。
`AGENTSTACK_STRATA_ACCESS_CLIENT_ID` / `AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET`（両方同時設定が
必須。片方のみは driver 起動拒否=fail-closed、`worker/strata-runtime.ts` の startup 検証）で
`CF-Access-Client-Id` / `CF-Access-Client-Secret` ヘッダーを送る。設定は起動時一回読み込み。

**失効時の観測（切り分け手順）**: トークン失効・ローテーション漏れ時、Access は 302 でログインページに
リダイレクトし、fetch はその HTML を 200 で受け取るため JSON 解析に失敗する。この失敗は
`provider_network_error` に分類され、**ネットワーク障害と区別がつかない**。turn が一斉に
`provider_network_error` で失敗したら、まず DNS/Firewall ではなく Cloudflare Access のポリシーと
サービス トークンの有効性（Cloudflare ダッシュボード → Access → Service tokens）を確認すること。
状態の把握は上記「driver / ワーカーの停止と監視」節の監視手順も併用する。

**ローテーション手順**:
1. Cloudflare 側で新しいサービス トークンを作成する（旧トークンはすぐ無効化しない。先に無効化すると
   ギャップ障害が起きる）。
2. `.env.local` の `AGENTSTACK_STRATA_ACCESS_CLIENT_ID` と `AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET`
   を**両方同時に**新しい値で更新する。片方の**変数が空**のときは startup fail-closed で起動拒否される
   （`worker/strata-runtime.ts` の startup 検証）。なお片方だけ値を更新した状態（値の不一致）は
   startup では検出されず、driver は起動してランタイムの `provider_network_error` として顕在化する
   （切り分けは上記「失効時の観測」節）。
3. Strata driver を再起動する（「driver / ワーカーの停止と監視」節の手順）。
4. 起動後に `npm run test:contract:strata` を実行し、`cf_access_service_token_config` と
   `connectivity_auth` が PASS になることを確認する（トークン値はログ・出力に出ない）。
5. 動作確認後に Cloudflare 側で旧トークンを無効化する。

注: ローカル エンドポイント（http://tinaba3:8080/v1）は Bearer API キー認証で Access を通らない。
（2026-12-27 撤去追随: Access 撤去後は公開エンドポイントにも Access トークン変数は設定せず、平文 HTTP 経由で
オンプレ側へヘッダーを送信しない。）
