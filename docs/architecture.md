# アーキテクチャ

要件の正本は[要件・開発指示書](copilot-dashboard-development.md)。本書は現状と目標設計を分けて説明する。2026-10-19の改訂は文書のみで、ハーネス実装や実接続の完了を意味しない。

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

## 目標構成：汎用ハーネス（未実装）

開発支援と承認付き業務フローを共通の実行制御で扱う。StudioのGitHub Copilot harnessを直接取り込むと決めたものではない。既存SDK/runtimeの再利用とホスト型エージェント接続を比較し、最初は1つのruntimeを選定する（正本Q02）。推論ループ・sandbox・コネクタ群の全面自作は前提にしない。

| 境界 | agentstackの責任 | SDK/runtime・接続先の責任と確認事項 |
|---|---|---|
| 定義とコンテキスト | Agent定義版、入力成果物版、知識ACL、許可Tool/Skill、使用モデルを固定 | 対応形式・コンテキスト制限・出典の返却 |
| 実行ループ | 起動前の枠/承認/予算検査、反復/時間上限の方針、待機と復旧 | モデル呼出し・ツール反復の実行主体は方式選定。中断・再開・終了根拠の契約が必要 |
| ツール操作 | 入出力schema、副作用分類、許可と人間承認、引数digest、資格情報参照 | ツール実行、権限とsandboxの強制。ホスト型でも強制点を特定できなければ対応能力を有効化しない |
| 状態と配信 | Command/Outbox、観測の正規化、相関、結果不明時の照合方針 | 外部ID・受理証跡・イベント順序・履歴・再送契約。架空のAPIで補完しない |
| 成果物と評価 | 版・依存・人間承認、要件との追跡、検証証跡と採否 | 出力とTool結果の返却。実行終了は成果物合格を意味しない |
| Memoryと運用 | 保存範囲・ACL・保持/削除方針、監査、モデル/利用量の観測 | 実際の保存場所、削除能力、データ送出先、利用量の単位と遅延を確認 |

承認を迂回する外部Tool実行経路を残したまま「agentstackで制御済み」と扱わない。上限や承認を実runtime側で強制できない場合は、対応機能を無効にするか、制約を明記して採用判断を差し戻す。

## 概念データの関係（要件案）

- AgentSlotは最大5枠。Taskは承認済みArtifactVersionと受入条件を参照し、空き枠の予約後に実行へ進む。
- AgentDefinitionVersionはInstructions、モデル設定、許可Tool定義、採用するSkill版、Knowledge参照を持つ。実行はその版と入力版を固定する。
- Sessionは現実装の実行管理単位。別のRunを導入するかはQ03で決定する。複数会話やRunを内部に作って5枠・未解放予約の上限を回避しない。
- InteractionRequestに対するCommandは要求ID/版を参照する。Approvalは人間identity、対象操作digest、要求版、入力成果物版、期限と紐付ける。
- ArtifactVersionは親版と要件IDを追跡し、検証結果は対象版と実行済み試験の証跡を参照する。
- SessionEvent、AuditEvent、UsageObservationはTask/実行/Command/Toolの相関と観測元・時刻を持つ。秘密値と不要な機密情報は記録しない。

これはテーブル追加済みの説明ではない。詳細カーディナリティ、外部IDの一意性、Memory保存方式、組織/プロジェクト分離、migrationはQ03/04の解消後に設計する。

## 状態・障害と復旧の境界（目標）

| 契機 | 状態・制御 | 予約/採否・復旧条件 |
|---|---|---|
| 起動前 | Task queued、承認/能力/予算/枠を検査 | 予約とSession/Command/Outboxを原子的に作成してから起動 |
| 質問/承認要求 | waiting_input / waiting_approval | 枠保持。要求版・期限・本人権限を検証し、配信観測後に状態を照合 |
| 承認拒否/期限切れ | 許可対象の操作を実行しない | 外部実行が停止したと決めつけない。runtime契約に従って停止/介入 |
| POST応答喪失 | Command outcome_unknown、実行状態も必要に応じunknown | 枠保持。履歴・受理証跡で照合。安全な根拠なしに再送しない |
| 停止要求/接続断 | cancel_requested / unknown、最後の観測は保持 | 要求/切断だけで解放せず、終了根拠を確認 |
| 上流成果物変更 | 下流Taskをblocked、旧承認を無効化 | 可能なら停止要求。停止不能なら隔離し成果物採用を禁止 |
| 終了観測 | 終了根拠を記録して実行を終了 | 予約解放は根拠付き。Taskはreview_pending、検証・人間判断は別 |
| ワーカー再起動/古いイベント | DBと接続先を照合し、重複排除・逆転防止 | ロック切れで再起動せず、不明な外部POSTを新workerが繰返さない |

完全な状態遷移表・許可操作・API別対応はQ03で確定し、上表をそのまま全runtimeへ適用可能とは扱わない。

## 段階導入

R0で要件と未決事項を整理し、人間承認を得る。M1回帰/E2E合格後、M2で成果物・承認基盤、M2-HでモックToolと共通ハーネス契約を検証する。実認証・隔離を準備したうえでM3の承認済み契約試験を行い、証拠のある能力だけを有効化する。M4で運用採用を判断する。段階の追加を既存の安全ゲート省略に使わない。
