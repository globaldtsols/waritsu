# アーキテクチャ

## 現在の構成

- Next.js App Router: ダッシュボード、ローカル開発認証、内部API。
- PostgreSQL 16: スロット、セッション、予約、InteractionRequest、Command、Outbox、公開イベント、監査イベントを永続化。
- Node.jsワーカー: モックセッション用outbox命令を処理。slot 5の手動ハンドオフは外部送信せず別APIで記録する。
- SSE: DBに保存されたSessionEventを通知。切断時は15秒ごとのAPI再取得で補完。
- Vitest: ドメイン条件。PostgreSQL統合チェックとPlaywright E2Eも用意。

## 5枠と予約

`agent_slots.slot_number`は1〜5のCHECK制約を持つ。`slot_reservations`には枠単位の部分ユニークインデックスを置き、`released_at IS NULL`の予約は1件だけに制限する。状態が`waiting_input`、`waiting_approval`、`unknown`、`cancel_requested`でも、予約の終了根拠が記録されるまでは占有を維持する。

Task開始はトランザクション内で空き枠をロックし、Session・予約・Command・Outbox・監査を保存する。満枠の場合はTaskをqueuedのままにする。セッション終了要求だけでは枠を解放せず、モックワーカーが`termination_evidence`、`released_at`、予約解放を記録してから再利用可能にする。

## Interactionと配信

質問回答と権限/予算判断は別API・別Command種別。要求レコードを行ロックし、要求version/state/期限を確認してからCommand、Outbox、監査を同一トランザクションで作成する。Idempotency-Keyは操作者単位でpayload hashと一意にする。モックワーカーは同一sessionの処理にPostgreSQL advisory lockを使い、処理観測を`delivered_observed`として記録する。

これはモック内部の処理保証であり、未知の外部POSTに対するexactly-once保証ではない。外部サービス送信や課金操作は実装していない。

手動ハンドオフは版付きの返信案と保存・コピー・反映自己申告を別操作としてDB/監査へ追記する。clipboard操作の記録や利用者の申告は外部反映の証拠ではなく、APIのdelivery stateは常に`not_sent`。manual sessionの終了をアプリから確定せず、予約を解放しない。

## スキーマと認証

`db/schema.sql`を`001_initial_schema`、手動ハンドオフを`002_manual_handoffs`として追跡し、PostgreSQL advisory lock下で適用する。将来の変更はversionを増やしたmigrationとして追加する。初期データは固定デモIDへのINSERTで、既存データを上書きしない。

`MOCK_AUTH_ENABLED=true`は非production環境でのみ受け付ける。ローカル開発ユーザーはApprover権限を持ち、Entra ID/実RBACの代替ではない。productionでは全ローカル認証APIを拒否する。監査イベントはアプリから追記し、ダッシュボードと`GET /api/v1/audit-events`で閲覧できる。

## 運用境界

単一組織・ローカル利用を対象とする。DBテーブルにマルチテナント分離はない。公開ネットワークへの配置、実接続、有料API、Entra認証、本番デプロイには使用しない。
