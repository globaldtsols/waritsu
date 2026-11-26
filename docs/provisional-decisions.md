# 仮実装・判断待ち一覧（2026-10-19 作成、2026-11-26 更新）

設計書の未決事項（Q01〜Q06）を正式決定せず、M2/M2-Hをローカルモックで実行可能にするために置いた仮の判断を記録する。いずれも人間の承認で確定・変更する。実Provider接続、課金、本番公開は行っていない。

| ID | 対象 | 仮実装の内容 | 判断が必要な点 | 関連 |
|---|---|---|---|---|
| P01 | UC02の業務操作 | 承認付きToolは`mock_ticket_update`（模擬チケット`DEMO-101/102`の状態・コメント更新）1種のみ。DB内の`mock_tickets`だけを更新し外部送信しない | 実際の対象システム、操作、副作用、実操作か模擬操作か | Q01 |
| P02 | runtime | 共通契約は`src/contracts/agent-adapter.ts`の能力表のみ。MockAdapterはworker内処理のまま。mock以外は全能力`unverified`、Gensparkは`unsupported`で起動不可 | 初期runtimeと方式、契約試験の合格基準 | Q02 |
| P03 | Session/Runと版 | Session起動時に有効なAgent定義版・モデル・入力成果物版（Taskの開発要件版）をSessionへ固定。Runテーブルは作らない | Session/Run分離、定義版・成果物版の正式な関係 | Q03 |
| P04 | 成果物の構造 | 企画・業務要求・開発要件を`summary`/`items`/`assumptions`の共通JSONで保存。要求ID（BR-1、REQ-1等）は本文中の文字列で、構造化IDは未実装 | 3.2の各項目（出典、受入条件、優先順位等）をどこまで構造化するか | 3.2 |
| P05 | 草案生成 | 執行役・PdM・PMの草案は入力を埋め込んだ定型テンプレート（モックAI）。AI呼出しはせず、枠の予約・予算消費もしない | 執行役入力に枠1の排他・予算を適用する方式 | 9.4/Q02 |
| P06 | 承認順序 | 承認できるのは成果物の最新版かつ`draft`のみ。上流版が全て承認済みでなければ下流を承認不可 | 承認者の権限分離（業務要求と開発要件で承認者を分けるか） | Q04 |
| P07 | 上流変更 | 新しい版を追加すると旧版を`superseded`、下流版を再帰的に`upstream_changed`、それらを参照するTask（完了以外）を`blocked`にする。新版の親は各上流の最新版へ付け替える。稼働中Sessionへはイベント通知のみで自動停止しない | 稼働中Sessionの停止要求・隔離の方式、ブロックTaskの再開/破棄手順 | 3.1/AT17 |
| P08 | Task生成 | PMモックは承認済み開発要件1版から「実装（engineer）」「検証（reviewer、実装に依存）」の2Taskを生成。同じ版からの再生成は拒否 | Task分解の粒度、PdMによる割当確定API（`/tasks/{id}/assign`）の要否 | 3.1 |
| P09 | 枠割当 | `assignee_role`があるTaskは同じroleの枠だけ、無いTask（既存デモ）は最小番号の空き枠へ割当。mode=`mock`の枠のみ対象。そのroleのmock枠が無い場合（初期設定の`reviewer`は枠5が`genspark_manual`）は、空いているmock枠でそのroleのAgent定義版を使って実行。2026-11-26: フォールバックで割当されたTaskにはUIへ「割当 {role}・仮方針P09（Q02・Q04未決）」チップを表示、監査イベントへ役割不一致（roleMatched=false）とキュー保持理由（役割枠が埋まっている/空きmock枠なし）を記録するよう追記 | role固定か、空き枠への柔軟割当か。manual枠でTaskを実行する経路を設けるか | 2.1/Q02/Q04 |
| P10 | 既存デモTask | 要件版を持たない既存デモTaskは承認ゲートなしで開始可能（M1回帰維持のため） | 実運用で要件版なしTaskを禁止するか | M2 |
| P11 | レビュー | Session終了でTaskは`review_pending`。Approverが合格→`completed`、差戻し→`changes_requested`（再開始可能）。検証結果は`task_reviews`に保存し、検証成果物（Artifact）としては未保存 | 検証結果を成果物版として扱うか、評価ケース（AT27）の形式 | AT18/AT27 |
| P12 | Tool承認 | 承認は既存の権限判断API（`/interactions/{id}/decisions`）で受け、tool・版・引数から作る`actionDigest`に束縛。実行時に再計算し不一致・期限切れ・再利用なら実行しない | 承認の有効期限（現在1時間）、引数変更時の再承認UI | AT25 |
| P13 | 上限 | Tool呼出し回数上限をAgent定義版の`max_tool_calls`で強制（engineer v1は3回）。時間・費用・トークン上限は未実装 | 上限値と測定条件、時間/費用上限の強制点 | Q05/AT26 |
| P14 | 結果不明 | 模擬Toolは`faultInjection: outcome_unknown`で「反映済みだが応答喪失」を再現。Sessionは`unknown`・予約維持・自動再送なし。Tool実行と同じトランザクションでTool callごとの適用記録（`mock_ticket_applications`）を残し、Approverの照合はこの記録で`succeeded`/`not_applied`を確定。未照合の結果不明Toolが残るSessionは終了できない | 実runtimeでの照合手段、未反映時の再提案フロー | AT06 |
| P15 | Agent定義の有効化 | 定義版の作成（draft）と有効化（Approverのみ、roleごとにactive 1件）をAPIで提供。UIは未実装。稼働中Sessionの固定版は変えない | 定義変更の承認者、rollback手順、UIの要否 | HR01/HR11/AT23 |
| P16 | 認証 | 全APIは既存のローカル固定Approverで実行。AI自己承認は「承認APIが人間actorのみ受け付ける」ことで防ぐ前提 | 実認証・RBAC・プロジェクトACL | Q04/NFR01 |
| P17 | 冪等性 | 新規APIは`workflow_requests`（actor + Idempotency-Key + payload hash）で再送を同じ結果に、別本文を409にする。成果物判断は`artifact_decisions`で同等に管理 | 冪等キーの保持期間 | 7.1 |
| P18 | 開発用設定 | Playwrightのdev serverを`--hostname 127.0.0.1`で起動（Next.js 16のdev資源のcross-origin遮断対策）。初期seedのイベント重複防止をユニーク索引からNOT EXISTSへ変更。2026-11-26: `E2E_BROWSER_CHANNEL`を追加し、Chromiumダウンロードが停滞する環境ではローカルChromeでE2E実行（CI側Chromiumでの実行は未検証） | なし（技術的修正）。CIでのChromium検証は #7 | Q06/#7 |
| P19 | SSEカーソル | 2026-11-26: `/api/v1/events`は`Last-Event-ID`未添付の初回接続を最新以降から開始（全履歴再生禁止）。有効なカーソルのみ差分追っかけ、空・不正値は最新開始にフォールバック | カーソルの保持期間、再接続時の再購読方針、クライアント側復元（未実装。現行UIは update 毎の full GET で補う暫定手段で、#10 との境界）、AT11未解決要求の復元は未実績 | AT10/AT11/#10 |
| P20 | 手動ハンドオフ競合 | 2026-11-26: 「見えている稿」と「書き込める版」を1つの値として同期（`src/domain/manual-handoff-sync.ts`純関数）。競合時はサーバー稿をread-only提示し「取り込む」／「自分の稿を保持」。破棄は`dismissedVersion`として記録し同一サーバー版の間のみ沈黙、破棄後の保存409では破棄を解いてpreviewを再表面化。取り込み/保存成功で稿と版が同時に前進 | 競合UIの方針（自分の稿保持が妥当か、統合編集が要るか）、409原因文言の分離（#15） | 6.配信モデル/#15 |

## 未実装のまま残したもの（2026-11-26現在、Issue参照）

- 子エージェント検知・隔離（必須シナリオ10、AT13）：検知対象の実runtimeがないため未実装。mockの`child_agents`能力は`unsupported`。→ #8（PH9）
- Knowledge/Memory（HR02/HR06、AT24）、Skill（HR04）、モデルfallback（HR05後半）：Later/条件付きのため無効。
- 予算上限の実測・停止（AT20/AT26の費用部分）：利用量は引き続き「未取得」表示。→ #12（PH8）
- SSE再接続時のクライアント側差分復元（AT10/AT11、サーバー側カーソルはP19で実装済み）→ #10。モーダルクローズ時の草稿保持→ #9。
- ワーカー強制停止の障害注入（AT07系）→ #11（PH7）。同時利用者のブラウザー競合は手動ハンドオフの2ウィンドウ競合1シナリオのみE2Eカバー済み（`tests/e2e/manual-handoff.spec.ts`、2026-11-26）。回答・承認・Task開始のブラウザーレベル同時競合は未検証（APIレベルの単一書き手は `interaction-check` で検証済み）。
- CIワークフロー未構築（検証の自動実行が環境依存）→ #7（PH6）。
