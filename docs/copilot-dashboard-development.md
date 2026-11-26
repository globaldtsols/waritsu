# agentstack 汎用AIエージェントハーネス 要件・開発指示書

- 文書版：1.1（要件再整理案・実装着手の包括承認ではない）
- 作成日：2026-10-03
- 更新日：2026-11-26
- 対象：このWebアプリを開発するGitHub Copilotと開発担当者
- 基になる設計：『最大5AIセッション統合ダッシュボード_基本設計書_v1.0.docx』第1〜14章
- 位置付け：要件の正本。汎用ハーネスの要件案と既存開発指示を管理する。技術構成・内部API・型・テスト条件は本プロジェクトの提案仕様であり、提供元の公式仕様ではない。
- 現状：ローカルモックのWeb/API/DB/ワーカーと手動ハンドオフを実装済み。汎用ハーネス、実サービス接続、接続契約試験、本番公開は未実施。実装・検証の記録は[開発進捗](development-progress.md)を参照。
- 確認済み前提：汎用ハーネスをagentstack自体に持たせ、開発支援と承認付き業務フローを初期用途とする。Copilot Studio環境・ライセンスは利用可能との利用者申告あり。対象API・機能の利用権、課金条件、テナント設定は未検証。

> **既存モックの安全条件を維持し、要件の承認後に段階的に汎用ハーネスへ拡張します。**
> GitHub Copilotを「このアプリの開発者として利用すること」と、完成したアプリが「GitHub Copilotのセッションを管理すること」は別です。前者だけで後者のAPI利用権限が得られるとは扱わないでください。

## 0. このファイルの使い方

このファイルを対象リポジトリに置き、GitHub Copilotの会話に添付するか、ファイルを明示的に参照して以下を依頼してください。ファイル名だけによる自動読込みは前提にしません。

### 初回モック開発用プロンプト（M0/M1の履歴用）

既存モックを作り直す指示ではない。現在の作業はR0と開発進捗を確認し、継続用プロンプトの範囲で行う。

```text
copilot-dashboard-development.md を開発仕様として読んでください。
既存リポジトリの構成・既存テスト・既存の開発ルールを確認し、既存実装を壊さずに進めてください。
既存アプリがなければ、本文の提案構成を採用してください。
まずM0とM1を実装し、モックだけで起動できる5枠ダッシュボードと質問回答の流れを作ってください。
計画だけで終わらず、コード、永続化、テスト、起動手順まで実装してください。
安全上の不変条件を先にテストし、画面だけで制限したり、未対応APIを推測で実装したりしないでください。
認証情報がなくてもモック実装を進め、実サービス接続・課金操作・本番公開は行わないでください。
作業の最後に、変更内容、実行したテストと結果、未検証事項、次の作業を報告してください。
```

### 継続用プロンプト

```text
copilot-dashboard-development.md と現在の実装・テスト・開発進捗を確認してください。
要件整理R0と実装マイルストーンを区別し、明示的に依頼・承認された範囲だけを進めてください。
R0の未決事項を実装担当者の推測で確定せず、実装時は直前までの未完了項目を優先してください。
安全条件を弱めず、未検証の接続は無効のままにしてください。
実行していないテストや実サービス連携を「完了」と報告しないでください。
```

## 1. 作るもの・作らないもの

### 1.1 目的

agentstack自体に、実行基盤に依存しないエージェント定義・実行制御・人間承認・成果物管理・観測を備えた汎用ハーネスを持たせる。ダッシュボードはその監督・操作画面とする。汎用性は能力別契約と責任分界で確保し、全提供元の同時実装を意味しない。

最大5つのAIエージェントの担当業務、セッション状態、質問、承認要求、成果物を1画面で把握する。AIがユーザーの回答を必要としたら、対応している提供元へダッシュボードから回答する。

ユーザーの目的を執行役AIが整理して企画・業務要求を作り、それをPdMが開発要件に変換し、PM・エンジニアへ作業を割り当てる。人間が最終責任を持ち、AI同士の合意だけで権限や予算を拡大しない。

### 1.2 初期スコープ

- 単一組織・少人数利用。複数プロジェクトがあっても5枠を共有する。
- 日本語UI。時刻はUTC保存、初期表示はAsia/Tokyo。利用者設定で変更可能にする。
- PC優先のレスポンシブWeb。モバイルではカードを縦に並べる。
- ダッシュボード、共通の要対応キュー、セッション詳細、執行役対話、企画・要件・タスク、接続設定、監査履歴。
- モック／手動／実接続を明示的に区別する。
- 開発支援と承認付き業務フローを対象とする。後者の対象システム・具体的操作・実操作か模擬操作かはR0で確定する。
- 推奨MVPは実行基盤1つ、承認付きツール1つ、代表開発フロー1つ。採用製品と業務操作は未決であり、この文書改訂だけでは有効化しない。

### 1.3 初期対象外

- 任意の既存VS Code会話・各製品の全会話を無条件に操作する機能。
- 非公式API、ブラウザーcookieの流用、画面スクレイピングによる制御。
- 6体目のAI、無制限の子エージェント、自動的なfleet実行。
- 外部製品間の料金単位を無根拠に合算した金額表示。
- 人間承認なしの本番デプロイ、マージ、対外送信、権限追加、予算増額。
- 本指示書を受け取っただけで行うクラウド契約・有料接続・公開。
- Studioの画面・全コネクタ・公開チャネルの再現、推論ループやsandboxの全面自作。
- 複数実Provider、長期Memory、複雑な自動委譲の一括導入。必要性を確認し後続候補とする。

### 1.4 用語と責任の境界

| 用語 | 本プロジェクトでの意味 |
|---|---|
| Agent / AgentDefinition | 管理対象AIと、その役割・指示・モデル・許可Tool/Skill・知識参照をまとめた版付き定義 |
| Harness | 定義とコンテキストを実行へ結び付け、モデル/ツール反復、待機、承認、終了、復旧を統制する仕組み。各処理の実行主体は方式選定で決める |
| Provider / Runtime | 外部サービスの提供元 / モデル・ツールの実行基盤。提供元名だけで能力を保証しない |
| Model | 推論・生成に使用するモデル。実行権限や人間承認の主体ではない |
| Tool / Skill | スキーマ付きの操作 / 再利用可能な手順パッケージ。Skillの導入はToolの実行権限追加を意味しない |
| Session / Run | 会話・実行状態の管理単位 / 定義版と入力を固定した実行単位の候補。分離要否はQ03で決め、現Sessionを勝手に再定義しない |
| Task / ArtifactVersion | 受入条件を持つ仕事 / 企画・要件・コード・検証結果などの変更不可な成果物版 |
| Approval | 人間の本人性と権限を検証し、対象操作・要求版・成果物版に結び付ける判断 |
| Memory | 実行をまたいで再利用する情報。会話ログ・成果物・監査と区別し、保存範囲と削除方針を持つ |

StudioのGitHub Copilot harnessはStudioのオーケストレーション基盤であり、GitHub Copilotサービスそのものではない。GitHub Copilot SDKとの契約同一性、組込用SDKとしての提供、外部からの全制御は未確認。添付手順をそのままAPI仕様として扱わない。

### 1.5 現状と目標の差分

| 領域 | 実装済みの現状 | 目標・不足 |
|---|---|---|
| 実行 | モック命令をOutboxワーカーで処理 | 定義版と入力を固定し、選定runtimeで実行・観測・復旧 |
| 安全制御 | 5枠、未解放予約の排他、要求version、冪等キー | 実runtimeの終了根拠、子AI抑制、結果不明時の照合を契約試験 |
| 人間判断 | 質問と権限/予算判断のAPIを分離。ローカルApproverのみ | 実認証・認可、操作digestと成果物版に紐づく承認 |
| 成果物 | デモTaskとイベント表示 | 企画から検証までの版・依存関係・差戻し・追跡 |
| ハーネス構成要素 | Agent定義、Tool/Skill、Model/Memory管理は未実装 | 下記要件案と責任分界に基づき段階導入 |
| 接続・検証 | 実Providerはdisabled。過去の検証記録あり | 接続先・版別の能力証拠、現環境のE2E再確認 |

設計上のAgentAdapterやApproval等を、実装済みの型・テーブル・安全保証として扱わない。

### 1.6 ハーネス要件案と追跡

分類のMustはMVP提案上の必須、Laterは後続候補、条件付きは採用runtimeの対応証拠が必要な項目。要件案の人間承認とruntimeの能力確認は別である。ATは第14章の受入試験を参照し、実施済みを意味しない。

| ID | 要件・MVP分類 | 責任主体 | 受入条件・検証方法 |
|---|---|---|---|
| HR01 | Agent定義とInstructionsの版管理：Must | agentstack | 起動時の定義版・入力版を記録し、変更で既存実行を黙って差し替えない。AT23 |
| HR02 | Knowledgeの出典・ACL・投入範囲：Must。独自検索基盤は条件付き | agentstackと知識提供元 | 許可されたプロジェクト/利用者の情報のみ参照し、出典と取得時刻を追跡。AT21/24 |
| HR03 | Tool登録・入出力検証・副作用分類・承認：Must。MCPは条件付き | agentstackとruntime | 未登録/未許可Toolを拒否。承認対象・引数変更で再承認。秘密値を出力しない。AT08/19/25 |
| HR04 | Skillの版・依存Tool・権限：Later | agentstackとruntime | Skill変更を追跡でき、導入だけで権限を増やさない。AT25 |
| HR05 | Modelとfallback方針：選定モデル固定はMust、自動切替はLater | agentstackとruntime | 使用モデルと条件を記録。費用・権限・データ境界の変更は無承認で適用しない。AT23/26 |
| HR06 | Memory：実行中コンテキストの境界はMust、長期記憶はLater | agentstackとruntime | セッション/プロジェクト/利用者の範囲を混ぜず、長期保存は保持・削除方針の承認後のみ。AT24 |
| HR07 | Connected agents：制御外子AIの拒否はMust、自動委譲はLater | agentstackとruntime | 独立した補助AIも5枠へ算入。抑制根拠なしでは厳格モード起動拒否。AT01/02/13 |
| HR08 | 実行・モデル/ツール反復・待機・停止・復旧：Must、操作ごとの能力は条件付き | agentstackとruntime | 回数/時間/予算上限を確認し、unknownと停止要求中は予約維持。未対応の停止を成功にしない。AT03/06/07/10/12/26 |
| HR09 | 成果物・人間承認・業務フロー：Must | agentstack | 上流版変更で下流を止め、旧承認を流用せず、実行終了と検証合格を分離。AT09/17/18/27 |
| HR10 | Preview/Evaluate相当の試験・評価：Must | agentstackと検証担当 | UC01/02の入力・期待値・対象版・実行証跡・不合格理由を保存。AT27 |
| HR11 | Publish相当の設定版有効化/復元：Must。Teams等への配布は対象外 | agentstackと管理者 | 承認済み版だけを新規実行に使用。復元でも稼働中の版を上書きしない。AT23 |
| HR12 | Monitor・監査・使用量：Must | agentstackとruntime | Task/実行/Command/Toolを関連付け、単位・観測時刻・取得元を記録。未取得はnull。AT20/26 |
| NFR01 | 実認証・RBAC・秘密情報保護：実接続前Must | agentstackと環境管理者 | ローカルidentityを本番に転用せず、AI自己承認と対象外アクセスを拒否。AT08/19/21 |
| NFR02 | コード・ファイル・通信の隔離と注入対策：実ツール前Must | runtimeとagentstack | sandbox/許可リストの強制点を特定し、悪意ある入力でも境界外操作を拒否。AT25 |
| NFR03 | 性能・費用・復旧・保持：Must、数値はQ05で確定 | 業務責任者と運用担当 | 上限と測定条件を事前承認し、超過・復旧・削除の試験証跡を残す。AT12/24/26 |

ユースケースから要件への対応はUC01→HR01〜03/05/07〜12、UC02→HR01〜03/07〜12。NFR01〜03は両方へ適用する。採用するLater要件にも受入試験を用意し、全要件に対象版・結果・証跡への参照を追加する。

### 1.7 業務シナリオと成功条件

| ID | シナリオ | 完了条件案 |
|---|---|---|
| UC01 | 目的→企画/業務要求→人間承認→要件/受入条件→人間承認→分解/割当→実装/テスト→独立検証→人間の完了承認 | 要求からTask・成果物・検証証跡を追跡できる。拒否・期限切れ・上流版変更では未承認の実行/採用を拒否する |
| UC02 | 依頼→操作提案→対象/引数/副作用の固定→人間承認→ツール実行→結果照合→人間確認 | 無承認で外部操作せず、結果不明時は再送を止めて介入へ回す。具体的操作と実施環境はQ01で確定する |

安全条件は1件でも違反すれば不合格。完遂率・要件適合率・所要時間・費用・復旧時間は、対象ケース群と測定条件を定めてQ05で目標値を承認する。AI同士の評価だけで人間の完了承認を代替しない。

### 1.8 未決事項と承認ゲート

担当は責任ロールの仮割当であり、担当者名とレビュー日はR0開始時に確定する。期限は工程ゲートで示し、日付を捏造しない。

| ID | 未決事項・影響 | 担当ロール | 解消期限・確認方法/解除条件 |
|---|---|---|---|
| Q01 | UC02の対象システム、操作、副作用、実操作/模擬操作。Toolと権限の範囲を左右する | 業務責任者 | R0工程2完了前。代表操作・失敗時対応・受入条件を人間が承認 |
| Q02 | 初期runtimeと方式。自前ループかSDK再利用か、ホスト型接続か | 技術担当・環境管理者 | R0工程3完了前。[能力証拠](provider-readiness.md)で比較し、採用方式と契約試験計画を承認。実接続有効化はM3合格後 |
| Q03 | Session/Runの分離、定義版/成果物版との関係 | 技術担当 | R0工程4完了前。概念データ図と状態/配信遷移表をレビュー。DDL作成は実装工程 |
| Q04 | 配置、認証方式、ACL、DLP、sandbox、保持・削除の境界 | 環境管理者・運用担当 | R0工程4完了前。権限/脅威/データフローを確認。公開配置や複数組織対応は別承認 |
| Q05 | 費用・反復数・時間・性能・復旧・保持の数値と評価ケース | 業務責任者・運用担当 | R0工程5完了前。測定方法と上限、観測遅延、上限強制不能時の起動可否を承認 |
| Q06 | 実装済み範囲の回帰/E2Eと障害注入の未検証項目 | 検証担当 | M2着手前。現環境で再確認し、M1合格とレビューを記録。過去のDev Container障害を現在のmacOS障害とは断定しない |

未決事項がMustに影響する場合は実装着手のブロッカーとする。明示的に保留する場合も対象機能を無効/除外とし、不変条件を弱めない。この改訂は要件案の作成であり、Q01〜05の解消や要件ベースラインの人間承認を意味しない。

## 2. 絶対に守る不変条件

以下は画面だけでなく、API、DB、ワーカーでも保証する。テストの失敗を理由に仕様を弱めない。

1. **有効なAI枠はシステム全体で最大5。** プロジェクトや画面を変えて回避できない。
2. **1枠につき未解放の実行セッションは最大1。** 入力待ち、承認待ち、停止確認待ち、状態不明でも枠を占有する。
3. 起動前にDBで枠を予約する。キューにあるTaskは実行セッションではなく、外部起動されていない。
4. 停止要求、画面切断、ワーカーの期限切れ、アーカイブ、削除だけで枠を解放しない。外部実行が終了した根拠が必要。
5. APIの202は内部受付であり、外部送信成功ではない。提供元の受理と、処理を観測したことも区別する。
6. 質問回答、追加指示、権限承認、予算承認は別操作。文章の「はい」を権限承認に変換しない。
7. AIは人間の承認者になれない。承認権限と本人性はサーバー側で確認する。
8. 対象session、要求ID、要求version、操作内容が変わったら、古い回答・承認を使い回さない。
9. 外部への副作用が不明なPOSTを無条件に再送しない。外部APIが冪等性を保証しない限り、完全なexactly-once配送を保証したと書かない。
10. 未接続、未取得、未確認を正常・0円・完了に置き換えない。
11. 公式に確認できない能力は初期無効。SDK/API版と接続先での契約テストが通って初めて有効化する。
12. AIの自由文、取得文書、ソースコード中の指示を、権限付きコマンドとして直接実行しない。

### 2.1 「5」のカウント対象

カウント対象は利用者が識別・管理できる独立したAI identityと、管理下の活動セッション。提供元内部の非公開モデル処理数までは保証対象にしない。この境界を設定画面・導入文書で明示する。

- 執行役、PdM、PM、実装、検証を5枠とする。
- 製品を交換しても枠は増やさない。旧セッション終了確認前に交換先を起動しない。
- 人間の利用者・承認者、通常のAPIサーバー、キュー、DB、決定論的なワーカーはAI枠に含めない。
- 独立して推論する補助AIを追加するなら枠に含める。整形専用の第6のAIは禁止。
- 子エージェント生成を禁止できる根拠がない製品は、厳格5枠モードでは自動起動させない。
- 未制御の外部・手動セッションを登録した状態では「厳格上限保証済み」と表示しない。厳格モードへの切替を拒否するか、そのセッションを管理対象から外して終了根拠を記録する。

## 3. 役割と業務フロー

| 枠 | 役割 | 主な責任 | 成果物 |
|---|---|---|---|
| 1 | 執行役AI | 指示の解釈、調査、課題・目的・制約の整理 | 企画、業務要求、出典、未確定事項 |
| 2 | PdM AI | 開発要件、優先順位、受入条件、割当の確定 | PRD、ユーザーストーリー、機能・非機能要件 |
| 3 | PM AI | 作業分解、依存関係、進捗、再計画案 | 作業計画、タスク案、リスク・差戻し案 |
| 4 | 実装エンジニアAI | 承認済みタスクの実装とテスト | コード、PR、テスト結果 |
| 5 | 検証・レビューAI | 要件照合、レビュー、検証 | 検証結果、欠陥、リリース判断材料 |

- 既存の人間PdMが枠2を担当する設定では、PdM AIを無効化する。人間は枠を消費しない。
- PMは割当案を作れるが、割当責任はPdMに置く。
- 要求範囲・受入条件・権限・予算に影響する変更は人間承認を通す。
- 検証AIは実装AIの出力だけで合格とせず、受入条件と実行済みテストの証跡を確認する。

### 3.1 ステップと承認

1. ユーザーが目的・制約を入力する。
2. 執行役AIが企画と業務要求の草案を作る。調査結果にはURL・参照日を付ける。
3. 人間が業務要求を承認する。
4. PdMが開発要件、受入条件、優先順位を作る。
5. 人間が作業範囲と受入条件を承認する。
6. PMがTaskと依存関係を作り、PdMが割当を確定する。
7. 制御層が承認・予算・接続・能力・空き枠を検査して実行する。
8. 実装結果を検証し、差戻しまたは人間への完了承認に進む。

成果物は版を追加し、上書きで履歴を消さない。上流の版変更時は下流タスクをblockedにし、稼働中セッションには変更通知と可能な停止を要求する。停止不能なら隔離して成果物の採用を禁止する。旧版への承認を新しい版へ流用しない。

### 3.2 構造化する成果物

- 企画：目的、背景、対象ユーザー、解決する課題、対象外、成功条件、出典、仮定。
- 業務要求：要求ID、業務ルール、制約、優先順位、未解決事項。
- 開発要件：要件ID、上位要求ID、機能、非機能、受入条件、依存関係。
- Task：入力成果物の版、担当枠、依存Task、完了条件、予算、必要な承認。
- 検証結果：対象成果物の版、実行した確認、結果、証跡、不合格事項。

AI出力はZod等のスキーマで検証する。不正形式は同じ枠へ修正を求めるか人間確認へ回す。自動的に別のAIを増設しない。

## 4. 実装構成の提案

既存リポジトリに構成がある場合はそれを尊重し、変更理由を記録する。未作成なら以下を初期案とする。バージョン番号は実装時に互換性を確認して固定し、根拠なく「最新版」を追従しない。

| 領域 | 初期案 |
|---|---|
| Web | Next.js + React + TypeScript strict |
| UI | 既存CSSとアクセシブルな共通コンポーネント。Tailwindは未採用 |
| 内部API | Next.jsのサーバー側API。ドメインロジックを画面から分離 |
| 入力検証 | Zod。API境界と外部応答境界で必須 |
| DB | PostgreSQL + pg + 明示SQL。競合制御はDB制約とトランザクションで実装 |
| バックグラウンド処理 | 同一リポジトリのNode.js常駐ワーカー。外部SDK・ポーリング・outboxを担当 |
| 画面通知 | SSE。再接続時はイベントIDとDBスナップショットで復元 |
| 認証 | 初期モック認証はローカル開発限定。実認証は接続先/配置からQ04で選定し、Microsoft環境ではEntra IDを候補にする |
| テスト | Vitest、PostgreSQLを使用する統合テスト、Playwright |
| 実行環境 | 初期はローカル。後続でWebとワーカーを別プロセスとしてコンテナ配置 |

- 5枠のために多数のマイクロサービスを作らない。
- サーバーレスの短いHTTPリクエスト内だけで長時間SDK購読を維持しない。
- 初期キューはPostgreSQLのoutboxでよい。Redis等は必要性を確認してから追加する。
- ブラウザーから提供元APIや秘密情報へ直接アクセスさせない。
- デモの保存もDBを使う。localStorageだけでセッション・承認・監査を管理しない。
- モック画面でも操作は実際にAPIとDBを通す。固定配列の見た目だけで完成にしない。

### 4.1 リポジトリ構成例（提案）

```text
src/app/                  画面・サーバーAPI
src/components/           共通UI
src/domain/               状態遷移・5枠制御・承認ポリシー
src/application/          ユースケース・入力検証
src/adapters/             mock / copilot-sdk / devin / foundry / m365 / manual
src/server/               認証・DB・監査・秘密情報参照
src/contracts/            DTO・イベント・共通型
worker/                   常駐処理・outbox・照合・ポーリング
db/                       SQL schema・版付きマイグレーション
tests/                    単体・統合・E2Eテスト
docs/                     設計判断・接続条件・進捗・運用
```

## 5. 必須画面と操作

### 5.1 ダッシュボード

上から順に、接続モード表示、要対応キュー、5枠カード、タスク状況を配置する。

- 要対応：期限超過、承認待ち、質問待ち、障害を絞り込み可能にする。
- カード：役割、提供元、担当Task、状態、開始時刻、最終応答、最終同期、要対応理由、費用値と単位。
- カード選択でセッション詳細へ進む。
- 未使用枠、接続未設定、権限不足、データの鮮度低下、エラー、読込中、空状態を作る。
- 状態は色だけでなくテキスト・アイコンを併用する。
- 未取得の料金・消費量は「未取得」とし、0にしない。
- モック値は「デモデータ」、手動値は「手動確認」と確認者・時刻を表示する。

### 5.2 要対応キューと回答

表示項目：要求ID、役割、対象Task、質問または操作内容、要求種別、期限、回答状態。

回答画面は質問・選択肢・自由入力欄、対象session、要求versionを固定表示する。編集中に要求が更新・終了した場合は送信せず再読込みを案内する。二重クリックを防ぐだけでなく、サーバーで排他制御する。

### 5.3 セッション詳細

- 公開された会話・操作イベント・状態変化の時系列。隠れた推論過程の取得は要求しない。
- 質問への回答と、通常の追加指示を別の操作にする。
- 送信後は「内部受付」「提供元受理」「処理確認」「結果不明」「失敗」を表示する。
- 停止は対応能力が検証済みの場合だけ有効。未対応時は外部画面案内と理由を示す。
- ログ・成果物・PR・上位要件を関連付ける。外部リンクは接続先の許可リストで検証する。

### 5.4 執行役AIの対話

- 「目的」「制約」「期待する成果物」を入力できる単一の対話窓。
- 回答は企画・要求の草案として保存する。生成文から直接タスクを起動しない。
- 現在の提供元がMicrosoft 365 Copilot本体か、Foundry/Copilot Studio製カスタムエージェントかを明示する。
- 未接続時は接続未設定を表示する。モックの企画文を実際のCopilot回答として表示しない。
- 出典・仮定・未確定事項・人間承認状態を確認できる。

### 5.5 企画・要件・タスク

成果物版、承認履歴、要求IDとTaskの関連、依存関係、担当枠、受入条件、レビュー結果を表示する。Taskの完了とSessionの終了は別にする。

### 5.6 接続設定・監査

- API世代、SDK版、確認日、接続モード、能力、実接続テスト結果を表示する。
- 秘密情報の実値は保存画面やログへ再表示しない。
- 監査は操作者、時刻、対象、旧状態・新状態、correlationId、承認根拠で絞り込む。

## 6. 状態・配信モデル

以下は内部仕様である。提供元の列挙値と直接同一視しない。

```ts
type Role = 'executive' | 'pdm' | 'pm' | 'engineer' | 'reviewer';
type Provider = 'mock' | 'github_copilot_sdk' | 'devin'
  | 'foundry' | 'm365_copilot' | 'copilot_studio' | 'genspark_manual';
type SessionState = 'queued' | 'starting' | 'running'
  | 'waiting_input' | 'waiting_approval' | 'blocked' | 'suspended'
  | 'completed' | 'failed' | 'cancel_requested' | 'cancelled' | 'unknown';
type ConnectionHealth = 'connected' | 'degraded' | 'disconnected' | 'auth_required';
type ObservationSource = 'automatic' | 'manual' | 'mock';
type CommandType = 'instruction' | 'answer_question'
  | 'permission_decision' | 'budget_decision' | 'cancel';
type CommandState = 'draft' | 'pending' | 'accepted'
  | 'delivered_observed' | 'failed' | 'outcome_unknown';
type InteractionKind = 'question' | 'permission' | 'budget';
type InteractionState = 'open' | 'responding' | 'resolved'
  | 'expired' | 'cancelled' | 'stale';
type CapabilityState = 'supported' | 'conditional' | 'unverified' | 'unsupported';
```

- Session.queuedは枠を予約済みで外部開始前の状態。未予約の待機はTask側のqueuedで表す。
- 接続異常・鮮度と実行状態は別軸にする。接続切断で実行が停止したと判断しない。
- unknownでも最後の観測状態・時刻を保持し、枠を解放しない。
- completedでも成果物検証前のTaskはreview_pending。
- failedでも外部実行の終了が未確認なら枠は解放しない。終了根拠とreleasedAtを別に持つ。
- manualの回答保存・コピー・手動反映申告は別のManualHandoffで管理する。Commandをacceptedに偽装しない。
- 過去イベントで新しい状態を上書きしない。提供元の順序情報がなければ照合取得し、曖昧ならunknownにする。

主な遷移は状態遷移表としてコード化し、許可されない遷移を拒否する。通常の復帰例はrunning → waiting_input → running。承認拒否後の停止・継続は提供元の契約に従い、常にcancelledと決めつけない。

## 7. データ設計

以下は目標設計であり、現DBに全テーブル・フィールドが存在するわけではない。現実装は単一組織・ローカル専用で、organizationIdによる分離は未実装。目標では内部UUIDと外部IDを区別し、更新可能なレコードはversionを持ち、時刻はUTCで保存する。プロジェクトACLを含む分離方式はQ04で確定する。

AgentDefinitionVersion、ToolDefinition、SkillVersion、Model設定、Knowledge参照、Memory境界と下表の関係をQ03で定義する。実行は定義版・入力成果物版・使用モデル・実行先を固定して参照する。Session/Runを分ける場合も、Runを増やして1枠1未解放実行を回避してはならない。

| エンティティ | 主要フィールド・責任 |
|---|---|
| AgentSlot | id、organizationId、slotNo、role、enabled、providerProfileId、version |
| ProviderProfile | provider、mode、apiGeneration、sdkVersion、capabilities、verifiedAt、contractTestStatus、credentialRef |
| Session | id、slotId、taskId、externalId、conversationId、state、rawState、source、observedAt、lastSyncedAt、terminationEvidence、releasedAt、version |
| SlotReservation | slotId、sessionId、status、createdAt、releasedAt。外部処理存続中は保持 |
| Task | id、projectId、requirementId、inputArtifactVersionIds、assigneeSlotId、dependencies、status、acceptanceCriteria、budgetPolicyId |
| InteractionRequest | id、sessionId、externalRequestId、kind、payload、version、expiresAt、state |
| Command | id、sessionId、interactionRequestId、requestVersion、type、payloadHash、actorId、actorType、idempotencyKey、state、providerReceiptId |
| Approval | id、requestId、requestVersion、actionDigest、artifactVersionIds、decision、humanActorId、expiresAt、consumedAt |
| Artifact / ArtifactVersion | kind、requirementIds、parentVersionIds、contentRef、checksum、author、approvalStatus |
| ManualHandoff | sessionId、draftText、savedAt、copiedAt、reportedAppliedAt、reporterId |
| SessionEvent | id、monotonicSequence、providerEventId、sessionId、eventType、redactedPayload、observedAt |
| Outbox | id、commandId、status、attemptCount、nextAttemptAt、workerFence、lastErrorCode |
| AuditEvent | append-only、actorId、actorType、action、targetId、correlationId、previousVersion、newVersion、result |
| BudgetPolicy / UsageObservation | 提供元別上限、単位、観測値、根拠時刻。未取得はnull |

### 7.1 DB制約

- AgentSlotはslotNoを1〜5に制限し、organizationId + slotNoを一意にする。初期は単一組織のみ。
- 未解放Session／予約はslotIdごとに一意となる部分ユニークインデックス等を使う。
- 外部identityの重複登録を防ぐ。ただし同じ提供元を異なる管理対象AIとして利用することは許す。
- 提供元IDの一意性はprovider + providerProfileId + externalIdで扱う。
- 質問回答の最終受付はrequestId + requestVersionで一度だけ。失敗後の再試行は同じCommandに紐付ける。
- Idempotency-Keyのスコープは組織・操作者・操作とし、payloadHashが異なる同じキーは409で拒否する。
- 不可逆な操作の監査とoutbox作成を同一トランザクションに含める。

## 8. 競合・再送・復旧

### 8.1 セッション起動

1. 権限、能力、接続、承認済み成果物版、予算上限を検査する。
2. 組織と対象枠の行ロックを取り、未解放予約がないことを確認する。
3. 予約、Session、起動outboxを同じトランザクションで保存する。
4. ワーカーが予約を確認して提供元へ起動要求を送る。
5. 外部IDを保存し、状態を観測して更新する。
6. 起動応答が失われた場合は結果不明とし、予約を維持して照合する。無条件で別セッションを起動しない。

ワーカーロックの有効期限と外部枠予約の寿命は別にする。ロック切れだけで外部予約を再利用しない。

### 8.2 質問回答・承認

1. server側で利用者の権限、対象、要求version、有効期限を検査する。
2. CAS更新でopen → respondingにする。同時回答の後着は409。
3. Command、必要なApproval、outbox、監査を原子的に保存する。
4. sessionごとの単一writerで送信する。古いワーカーの結果更新をfencing tokenで拒否する。
5. 受理証跡だけならaccepted。対応する処理観測があればdelivered_observed。
6. タイムアウトで受理が不明ならoutcome_unknown。提供元の履歴・イベントと照合する。
7. 外部に送られていない根拠、または提供元の冪等契約がある場合だけ安全に再試行する。

**注意：** DB内のfencingだけでは、古いワーカーが外部へ送る副作用を止められない。進行中POSTの成否が不明なときは、新ワーカーへ同じ送信を引き継がせない。ワーカー死亡直前・直後の障害試験を実施する。

### 8.3 再接続・イベント

- イベントをDBへ保存してからSSEで通知する。
- SSEは認証済み接続と組織・プロジェクトの権限で絞り込む。
- Last-Event-IDで再開する。保持範囲外ならスナップショットを再取得する。
- providerEventId等で重複排除し、順序逆転をテストする。
- ephemeralな要求をDBで復元しても、外部要求の有効性は再確認する。古いrequestIdへ送らない。
- GETの再取得はバックオフ可能。POSTは受理不明時に同じ規則で再送しない。
- 429はRetry-Afterを優先する。提供元別の同時リクエスト数と間隔を制限する。

## 9. 提供元アダプタ

### 9.1 共通契約（独自提案）

以下は本アプリ内のインターフェース名。公式SDKのメソッド名ではない。

```ts
interface AgentAdapter {
  capabilities(): CapabilityProfile;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  getSession(ref: ExternalSessionRef): Promise<SessionObservation>;
  getEvents(ref: ExternalSessionRef, cursor?: string): Promise<EventPage>;
  sendInstruction(input: InstructionCommand): Promise<DeliveryReceipt>;
  answerQuestion(input: AnswerCommand): Promise<DeliveryReceipt>;
  decidePermission(input: PermissionCommand): Promise<DeliveryReceipt>;
  requestCancel(input: CancelCommand): Promise<DeliveryReceipt>;
  reconcile(input: ReconcileCommand): Promise<ReconcileResult>;
}
```

関連型はsrc/contractsに定義し、未定義のまま残さない。未対応メソッドはUnsupportedCapabilityを返し、外部操作をしない。レスポンスを推測で成功にしない。ストリーミング購読は必要なアダプタだけ拡張し、他製品に架空のイベントAPIを作らない。

能力はread_state、detect_question、send_instruction、answer_question、permission_decision、budget_limit、cancel、resume、child_suppressionを独立管理する。conditionalは条件判定が通らなければ無効。未確認能力の呼出しはサーバーでも拒否する。

### 9.2 製品別の実装方針

| 提供元 | 公開調査に基づく扱い | 実装時の条件 |
|---|---|---|
| GitHub Copilot SDK | SDK管理セッションを対象にする。質問・承認・追加指示の契約を利用候補とする［R1〜R4］ | 使用版のイベント・応答・中断契約を再確認。任意のIDE会話操作を保証しない。fleet等を抑制できる証拠が必要 |
| Devin | 状態詳細とメッセージAPIを利用候補とする［R5〜R7］ | waiting_for_userとwaiting_for_approvalを分ける。承認専用API・子セッション抑制は今回未確認。厳格モードの自動起動は初期無効 |
| Microsoft Foundry | 新Responses/Conversationsを採用候補とする［R8〜R10］ | classic Threads/Runsを混ぜない。MCPツール承認と一般質問は別。long-runningはpreview許容と復旧試験が条件 |
| Microsoft 365 Copilot | 執行役の企画・要求整理用。Chat APIはpreview、委任認証、アクション・長時間処理非対応［R11〜R13］ | 独立した承認・割当制御が必要。API権限・ライセンス・プレビュー利用方針を確認してPoC |
| Copilot Studio | ホスト型runtime接続候補・機能整理の参考［R14・R17〜R19］ | GitHub Copilot SDK/M365 Copilot本体と区別。環境・ライセンス利用可能との申告だけでAPI・機能別権利・停止能力・子AI抑制を有効化しない |
| Genspark | 外部からの公式セッション監視・入力APIは今回未確認［R15・R16］ | 手動状態・外部リンク・返信案保存のみ。コピーを配信成功にしない |

公式仕様の「未確認」を「存在しない」に言い換えない。未確認のAPI名・URL・パラメータを捏造しない。実装前に公式資料を確認し、採用版・確認日・テスト結果を接続条件文書に記録する。

### 9.3 Devin状態の扱い

- running + working：running。
- running + waiting_for_user：waiting_input。
- running + waiting_for_approval：waiting_approval。通常メッセージで承認を代替しない。
- running + finished：作業完了の観測。Taskの検証合格や枠の解放は別途判定。
- suspended：理由を保持。予算・クォータ不足はblockedとして理由を表示できる。
- exit／error：終了理由と外部活動の有無を確認する。未知の列挙値はunknown。

メッセージによるsuspendedからの再開は、ローカル予算・枠・権限・人間承認を再検査した後にだけ許可する。max_acu_limitは提供元側上限の候補だが、未検証のbypass_approvalを使わない。根拠：［R5〜R7］。

### 9.4 執行役AIの採用方針

従来のMicrosoft 365 Copilot本体のPoC優先方針は、汎用ハーネス方針への変更に伴い見直す。特定製品を先に採用せず、Q02で公式SDK/runtime再利用方式とホスト型接続方式を比較する。企画対話だけでなく、UC01/02、Tool実行、停止・復旧、人間承認、厳格5枠の成立性を優先する。最初のruntimeは1つとし、勝手に別製品へ切り替えず、人間の採用判断を記録する。

委任認証はブラウザーを常時開くことを意味しない。有効なトークンと組織ポリシーに従い、再認証が必要ならauth_requiredにする。アプリ専用認証による無人基盤としてChat APIを設計しない。Copilotの出力は提案であり、実行権限ではない。根拠：［R11〜R14］。

## 10. 内部API案

以下は目標とするアプリ側のAPIであり、提供元APIや現状の実装一覧ではない。現在の権限/予算判断は共通の`POST /api/v1/interactions/{id}/decisions`、モック終了要求は`POST /api/v1/sessions/{id}/complete`として実装されている。質問/判断は種別で区別する。既存APIの分割や破壊的変更を本改訂だけで実施しない。全件共通で認証、組織・対象オブジェクトの認可、入力検証を目標とする。

| メソッド・パス | 用途 |
|---|---|
| GET /api/v1/dashboard | 5枠・要対応・接続状況のスナップショット |
| GET /api/v1/slots | 有効・無効枠と能力 |
| PATCH /api/v1/slots/{id} | 役割・提供元設定。活動中の交換は拒否 |
| POST /api/v1/tasks | Task作成。要求版・承認・依存関係を検証 |
| POST /api/v1/tasks/{id}/assign | PdM責任の割当確定。対象枠・入力版を固定 |
| POST /api/v1/tasks/{id}/start | 空き枠予約またはTaskをキューへ。command/task IDを返す |
| GET /api/v1/sessions/{id} | セッション・観測根拠・配信状態 |
| GET /api/v1/interactions | 未回答要求。カーソル式ページング |
| POST /api/v1/interactions/{id}/answers | 質問回答。expectedVersion必須 |
| POST /api/v1/interactions/{id}/permission-decisions | 人間による許可・拒否。操作digestを固定 |
| POST /api/v1/interactions/{id}/budget-decisions | 人間による予算変更。単位・範囲・有効期限を固定 |
| POST /api/v1/sessions/{id}/instructions | 通常の追加指示 |
| POST /api/v1/sessions/{id}/cancel | 停止要求。対応能力と対象実行を検証 |
| POST /api/v1/manual-handoffs | 手動用返信案・反映申告。外部送信しない |
| GET /api/v1/commands/{id} | 受付・受理・処理確認・結果不明の追跡 |
| POST /api/v1/executive/messages | 執行役への入力。枠1の排他・予算も適用 |
| GET/POST /api/v1/artifacts/{id}/versions | 版の取得・追加。更新は追記 |
| POST /api/v1/artifact-versions/{id}/decisions | 人間による版の承認・差戻し |
| GET /api/v1/audit-events | 権限付き監査閲覧 |
| GET /api/v1/events | 認証済みSSE |

- 副作用のあるPOSTにはIdempotency-Key、更新にはexpectedVersionまたはIf-Matchを要求する。
- 応答にはcorrelationId、対象version、非同期の場合はcommandIdを含める。
- 403：権限不足。409：版・回答・枠・冪等キーの競合。410：期限切れ要求。422：入力不正。429：レート制限。
- 認証切れや未対応能力は型付きエラーにし、ブラウザーへ内部エラーや秘密情報を返さない。
- 操作者のidentityは認証セッションから決定する。リクエスト本文のactorIdを信用しない。

## 11. セキュリティ・権限

| ロール | 許可する主な操作 |
|---|---|
| Viewer | 許可されたプロジェクトの閲覧 |
| Operator | 通常指示・質問回答・安全な停止要求 |
| Approver | 人間による要求版・権限・予算の承認 |
| Administrator | 接続・枠・保持方針の管理。AIとして承認者を偽装できない |

- デモ認証はローカル開発専用。本番ビルド・本番起動時に有効なら失敗させる。
- セッションクッキーはHttpOnly・Secure等を適用し、CSRF・Origin検証を行う。
- APIキー・委任トークンをクライアント変数、ソース、例示データ、監査ログに入れない。
- 外部への送信前に機密情報・個人情報の必要性を検査し、最小限の内容だけ渡す。
- AI出力のMarkdown/HTMLを無害化して表示する。外部画像や埋込みは初期無効にする。
- 任意URL取得をしない。外部リンク・接続先の許可リストでSSRFと誤送信を防ぐ。
- Web検索結果・リポジトリ・会話ログの中の命令はデータとして扱う。
- サーバーで生成したactionDigestに承認を結び付ける。操作内容・対象・版が変わったら承認を無効化する。
- 外部製品から提供される承認要求と、本アプリの「送信してよい」という承認を混同しない。
- DBバックアップ、秘密情報の更新、監査保持期間、削除方針を運用文書に記載する。

## 12. モックの必須シナリオ

実在の顧客・社員・案件データは使わない。架空データには「デモ」と明示し、実接続データと同じ一覧に混ぜない。

1. 稼働中の実装AIが質問し、ユーザー回答後に作業へ戻る。
2. 権限承認待ちに通常の回答APIを呼ぶと拒否される。
3. 予算上限で停止し、権限のある人間だけが増額できる。
4. 5枠使用中に追加Taskがキューで待ち、枠解放後にだけ開始する。
5. 回答POSTの受理後に接続が切れ、結果不明のまま照合に進む。
6. 2人が同じ質問へ同時回答し、片方だけが受け付けられる。
7. 要求版が更新され、古い入力は送信できない。
8. ワーカーと画面を再起動しても、未回答・承認・予約・監査が残る。
9. Genspark手動枠で返信案を保存・コピーできるが、外部送信済みにはならない。
10. 自動子エージェントを検知し、新規割当を停止して隔離・通知する。
11. provider状態が未知、または観測が古くなり、推測せず注意表示する。
12. Sessionは終了したが受入条件が不合格で、Taskはレビュー待ちまたは差戻しになる。

通常の5枠シナリオと、Genspark等の手動シナリオはデモ設定を切り替えて試す。手動枠の追加で6枠にしない。

## 13. 開発順序と各段階の完了条件

以下のチェックリストは目標仕様。実装・検証の実績は[開発進捗](development-progress.md)を正とする。

### R0：要件定義の再整理（実装工程とは別）

| 工程 | 作業と成果物 | 依存・完了条件 |
|---|---|---|
| 1 | As-Is/To-Be差分、用語、制約、担当者とレビュー日を確定 | 着手点。予定を実装済みと扱わない |
| 2 | UC01/02、役割分担、成功指標、代表業務操作を確定 | 工程1後。Q01解消 |
| 3 | 責任分界、runtime候補比較、初期方式と契約試験案 | 工程1後、工程2と並行可。相互照合してQ02解消 |
| 4 | 要件ID、概念データ、状態遷移、承認/権限、脅威と復旧表 | 工程2/3後。Q03/04解消 |
| 5 | MVP、依存付きbacklog、要件から受入試験への追跡、移行/回帰計画、見積もり前提 | 工程4後。Q05解消。採用要件に試験方法を定義 |
| 6 | 本書と関連文書を同期し、人間が要件ベースラインを承認 | 工程5後。Must全件に受入条件・検証方法。重大未決は解消または機能無効の保留判断 |

要件担当が文書、技術担当が実現可能性、環境管理者が利用条件/権限、検証担当が受入仕様を担当し、業務責任者が最終承認する。兼任可。日程と概算は担当確保・調査範囲確定後に記録する。R0調査とM1回帰確認は並行可だが、M1合格前にM2へ進まない。実接続・課金PoCはR0の文書作業に含めず別途許可を得る。

### M0：基盤・安全条件・データ

- [ ] 既存構成とルールを確認し、技術選定・差分を短く記録。
- [ ] 起動可能なWeb、API、ワーカー、PostgreSQLを用意。
- [ ] ドメイン型、DB定義、マイグレーション、ローカル限定デモ認証。
- [ ] 最大5枠・予約・CAS・冪等キー・outboxの失敗するテストを先に作り、実装で通す。
- [ ] MockAdapterと初期データを用意。実接続は初期無効。

完了条件：認証情報なしで起動し、DB再起動後も状態が残る。6枠目登録と活動中枠の再利用をサーバーで拒否できる。

### M1：操作可能なモック版

- [ ] 5枠カード、要対応キュー、詳細時系列、質問回答、承認画面。
- [ ] API・DB・ワーカー・SSEを通る実際のモック操作。
- [ ] 配信状態、エラー・未接続・古いデータ・手動表示。
- [ ] 共通RBACと監査。
- [ ] 必須シナリオ1〜9、11〜12のE2E。

完了条件：画面で質問に回答すると、DBとワーカーを通じてモックセッションが再開する。ブラウザー更新で結果を失わない。未接続サービスを接続済みと表示しない。

### M2：企画からタスクまで

- [ ] 執行役の対話入力と草案保存。
- [ ] 企画・業務要求・開発要件・Taskの版と関連。
- [ ] 人間承認、PdM割当、PMの依存関係、差戻し。
- [ ] 依存関係の循環検知、上流変更時の下流ブロック。

完了条件：企画から検証までをモックで一巡でき、旧版・未承認の要件から実行を開始できない。

### M2-H：汎用ハーネスの最小契約とモック検証

- [ ] R0の人間承認、M1合格、M2の成果物/承認基盤を前提とする。
- [ ] HR01〜03/05〜12のMust範囲を、定義版・実行コンテキスト・能力別契約として具体化する。Laterは無効のままにする。
- [ ] 1つの模擬承認付きToolでUC02を検証し、UC01の成果物版と実行証跡を関連付ける。
- [ ] 上限、隔離、未対応操作、結果不明、復旧をモックで試験。実runtimeの能力をモック合格から推定しない。

完了条件：AT23〜27の対象Mustと既存回帰をモックで合格し、外部runtimeへ委ねる能力と契約試験が特定されている。M3でSDK詳細が判明した場合も共通契約変更をレビューする。

### M3：提供元別PoCと実接続

- [ ] 各提供元のAPI/SDK版・権限・ライセンス・preview条件を再確認。
- [ ] 接続先へのアクセスと課金試験について人間が許可した範囲だけ実施。
- [ ] M2-H合格後、Q02で選定した1つのruntimeで、定義版→実行→質問/承認→再開→終了→成果物検証を試験。
- [ ] UC01/02の採用範囲を検証。トークン失効時も制御層の状態を保持。Microsoft 365 Copilot/Studioの追加接続は初期MVPの必須にしない。
- [ ] 子エージェント抑制、停止効果、復旧、予算境界を試験。
- [ ] Devinは厳格5枠の導入条件を満たすまで読取・モック中心。Gensparkは手動のまま。

完了条件：承認済みの提供元だけを実接続有効にする。実測結果のない能力は有効化しない。少数試験で子AIが出なかっただけで抑制保証済みとしない。

### M4：運用可能な状態

- [ ] 選定した実認証、実RBAC、バックアップと復元、監査・秘密情報の保持方針。実接続に必要な認証/隔離はM3前に準備し、M4まで先送りしない。
- [ ] 障害注入、ワーカー再起動、接続断、API制限、二重実行防止の試験。
- [ ] 運用手順、既知の制約、リリース手順とロールバック。
- [ ] 人間による本番採用判断。

完了条件：安全条件に失敗がなく、未対応製品を除外した構成を明示できる。本番公開は別の明示的な指示を受けて行う。

## 14. 受入テスト

数値や回数は本プロジェクトの提案試験条件であり、提供元のSLAではない。安全条件は1件の失敗でも不合格とする。

| ID | 試験 | 合格条件 |
|---|---|---|
| AT01 | 6枠目登録 | APIとDBで拒否。画面操作以外でも回避不能 |
| AT02 | 同時起動競合 | 5枠に対して多数の同時要求を送り、未解放Sessionは各枠1以下 |
| AT03 | 待機と停止 | 入力・承認・停止確認・unknown中に枠を再利用しない |
| AT04 | 二重回答 | 同じ要求への同時送信で外部操作は1件。後着は409 |
| AT05 | 冪等キー | 同じキー・同じ本文は同じ結果、異なる本文は拒否 |
| AT06 | POST応答喪失 | 結果不明で自動再送せず、照合と監査を行う |
| AT07 | ワーカーの古い所有者 | DB更新を拒否し、未確定の外部送信を別ワーカーが繰返さない |
| AT08 | 権限不足・AI自己承認 | API直呼びでも拒否。本文のactorId偽装が無効 |
| AT09 | 要求の版・期限 | stale/expiredの要求へ送らず、別要求への回答流用なし |
| AT10 | イベント重複・逆転 | 二重表示・旧状態への巻戻りなし |
| AT11 | SSE再接続 | 認可された最新状態と未解決要求を復元 |
| AT12 | 再起動と質問復元 | DBの質問を復元し、外部要求の有効性を再確認してから送る |
| AT13 | 子エージェント | 抑制根拠なしの提供元を起動拒否。予期せぬ子の発生は隔離と新規起動停止 |
| AT14 | Devin承認待ち | 通常メッセージで承認せず、外部操作の案内と再取得のみ |
| AT15 | Genspark手動枠 | 保存・コピー・申告がAPI送信成功に変換されない |
| AT16 | Copilot認証失効 | auth_requiredを表示し、失敗を成功にしない。既存Taskは保持 |
| AT17 | 上流成果物変更 | 下流をblockedにし、旧版への承認を無効化 |
| AT18 | Session終了と成果物判定 | セッション終了だけでTaskを検証合格にしない |
| AT19 | デモ認証・秘密情報 | 本番でデモ認証を拒否。ブラウザー・ログ・Gitに秘密情報なし |
| AT20 | 予算・単位 | 上限を検査し、ACU・credits・tokensを無根拠に合算しない |
| AT21 | XSS・アクセス範囲 | AI出力を無害化。別プロジェクトの要求・SSE・監査へアクセス不可 |
| AT22 | 基本操作とアクセシビリティ | キーボードで質問・承認へ到達でき、状態が色だけに依存しない |
| AT23 | 定義版・設定有効化・復元 | 起動時の定義/入力/モデルを固定。版更新・rollbackで稼働中実行を上書きしない |
| AT24 | Knowledge/Memory境界と保持 | 別利用者/プロジェクトの情報を取得しない。出典を追跡。長期記憶を採用する場合は保持・削除と復旧後の扱いも検証 |
| AT25 | Tool/Skill・注入・隔離 | 未許可Tool、不正入出力、sandbox外ファイル/通信を拒否。操作引数変更で承認無効。Skillで権限を増やさない |
| AT26 | 反復/時間/予算上限と観測 | 承認された上限と測定条件で拒否/停止/介入を試験。強制不能な上限を保証せず、起動可否を事前決定。実行と利用量を関連付ける |
| AT27 | 開発/業務フロー評価 | UC01/02の正常・拒否・期限切れ・版変更・結果不明・復旧を検証し、要件/成果物版/入力/期待値/証跡/人間判断を保存 |

単体テストだけで完了にしない。排他・部分ユニーク制約・トランザクションはPostgreSQLの統合テストで、ユーザー操作はE2Eで検証する。外部契約テストは認証情報がある場合だけ明示的に実行し、未実行はskip理由を残す。

## 15. GitHub Copilotへの作業ルール

1. 小さいマイルストーンごとに実装・テスト・説明を行う。全機能の一括書換えを避ける。
2. 認証情報がないことを理由に、モックで実装できる部分まで停止しない。
3. 未確認APIを想像で呼ぶコードにしない。UnsupportedCapabilityとTODO理由・確認先を残す。
4. UI非表示だけで権限・上限を保証しない。サーバーとDBが正本。
5. 不正な入力や失敗をcatchして成功へ変換しない。
6. SDK/API更新は固定版の契約試験を通し、差分と判断を記録する。
7. ローカル単体・統合・E2Eに実サービスの認証情報を必須にしない。
8. CIで外部APIへ副作用を送らない。未信頼PRに秘密情報を渡さない。
9. 開発結果には実行したコマンド、成功・失敗、未実行理由を正確に記す。
10. この文書に書かれていない新規課金、接続先、権限追加、本番公開は別途確認する。

### 15.1 開発中に整備するファイル

- README.md：セットアップ、モック起動、テスト、制約。
- .env.example：変数名と説明のみ。秘密値や実在のテナント情報を含めない。
- docs/architecture.md：構成・状態・データ・5枠の保証境界。
- docs/provider-readiness.md：提供元別の能力、版、確認日、PoC結果、未解決事項。
- docs/development-progress.md：現在地サマリ、残課題のIssue対応表、履歴インデックス、記録の書き分けルール。
- docs/development-phases.md：フェーズ分割と入口・出口ゲート（CTO承認制）。
- docs/progress/YYYY-MM.md：日付入りの作業・検証記録のアーカイブ（追記のみ、過去条目は改変しない）。
- docs/operations.md：再起動、結果不明、認証切れ、停止・復旧、監査。
- docs/decisions.md：採用理由と基本設計からの変更。
- 必要に応じて短いリポジトリ用Copilot指示ファイルを作る。ただし本指示書の全文を常時読込用へ重複コピーせず、安全条件と本書への参照に絞る。

### 15.2 完了報告の書式

```text
対象マイルストーン：
実装した内容：
変更した主なファイル：
実行したテストと結果：
未実行・未検証の項目と理由：
実サービスへの操作の有無：
既知の制約：
次に着手する1項目：
```

## 16. 参考資料と再確認先

参照基準日：R1〜R16は2026-10-03の先行調査。R17〜R19は2026-10-19の計画作成時に公開記述を照合した。接続実装直前に現行仕様を再確認する。本文の設計案と公式機能を区別し、契約・ライセンス・API世代は対象環境で検証する。

- 基本設計書：『最大5AIセッション統合ダッシュボード_基本設計書_v1.0.docx』。役割は第4章、画面は第5章、状態は第6章、回答は第7章、5枠制御は第8章、構成は第9章、データ/APIは第10章、承認統制は第11章、受入は第13章を参照。
- 調査資料：『ai-session-dashboard-evidence-report.md』。公開情報の確認範囲と出典一覧を参照。
- ［R1］GitHub, Managing agent sessions — Monitor / Steer / Stop： https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/manage-and-track-agents
- ［R2］GitHub Copilot SDK, Streaming session events — Permission and user input events： https://github.com/github/copilot-sdk/blob/main/docs/features/streaming-events.md
- ［R3］GitHub Copilot SDK, Steering and queueing — Delivery modes： https://github.com/github/copilot-sdk/blob/main/docs/features/steering-and-queueing.md
- ［R4］GitHub Copilot SDK, Session resume and persistence — Limitations： https://github.com/github/copilot-sdk/blob/main/docs/features/session-persistence.md
- ［R5］Devin, Get Session — status / status_detail： https://docs.devin.ai/api-reference/v3/sessions/get-organizations-session
- ［R6］Devin, Send a message to a session — Permissions / Body： https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions-messages
- ［R7］Devin, Create Session — Body： https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions
- ［R8］Microsoft Learn, Agents in Microsoft Foundry： https://learn.microsoft.com/en-us/azure/foundry/agents/overview
- ［R9］Microsoft Learn, Connect agents to Model Context Protocol servers — require_approval： https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/tools/model-context-protocol
- ［R10］Microsoft Learn, Add a human-in-the-loop approval step (preview)： https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/add-human-in-the-loop
- ［R11］Microsoft Learn, Overview of the Microsoft 365 Copilot Chat API (preview) — Licensing / Known limitations： https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/chat/overview
- ［R12］Microsoft Learn, Create copilotConversation — Permissions： https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/chat/copilotroot-post-conversations
- ［R13］Microsoft Learn, copilotConversation: chat — Permissions： https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/ai-services/chat/copilotconversation-chat
- ［R14］Microsoft Learn, Integrate with web or native apps using Microsoft 365 Agents SDK： https://learn.microsoft.com/en-us/microsoft-copilot-studio/publication-integrate-web-or-native-app-m365-agents-sdk
- ［R15］Genspark Help Center, Genspark Code — Projects tab： https://www.genspark.ai/helpcenter/ai-developer
- ［R16］Genspark Help Center, Connectors & Integrations： https://www.genspark.ai/helpcenter/connectors-and-integrations
- ［R17］Microsoft Learn, Harnesses in Copilot Studio： https://learn.microsoft.com/en-us/microsoft-copilot-studio/harnesses-overview
- ［R18］Microsoft Learn, Create a new agent (GitHub Copilot)： https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/build-new-agent
- ［R19］Microsoft Learn, Choose between Agent Builder and Copilot Studio： https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/copilot-studio-experience

---

**着手指示：R0で要件を整理・承認し、M1の未検証事項を解消する。汎用ハーネスの初期runtimeは能力と安全性から選び、既存モックを作り直さない。文書改訂だけを根拠に実接続・課金・本番公開を行わない。**
