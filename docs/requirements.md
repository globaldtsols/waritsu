# Waritsu（和律）汎用AIエージェントハーネス Product Requirements Document

- 文書版：1.4（2026-12-18 「本番／ステージング環境を IaC で構築する」要件を §1.6 に追加。依頼者の指示 2026-12-18 11:21 JST。**本版は提案であり要件ベースラインの承認を受けていない**。技術選定・入口構成・数値は未承認のまま参照のみ）
- 作成日：2026-10-03
- 更新日：2026-12-18
- 対象：Product Owner、業務責任者、開発担当者、検証担当者、運用担当者、およびこのWebアプリを開発するGitHub Copilot
- 基になる設計：『最大5AIセッション統合ダッシュボード_基本設計書_v1.0.docx』第1〜14章
- 位置付け：製品成果と要件の正本。顧客課題、対象利用者、成功指標、機能・非機能要件、受入条件、リリースゲート、未決事項を管理する。技術構成・内部API・型・テスト条件は本プロジェクトの提案仕様であり、提供元の公式仕様ではない。
- 現状：ローカルモックのWeb/API/DB/ワーカーと手動ハンドオフを実装済み。汎用ハーネス、実サービス接続、接続契約試験、本番公開は未実施。実装・検証の記録は[開発進捗](development-progress.md)を参照。
- 確認済み前提：汎用ハーネスを和律自体に持たせ、開発支援と承認付き業務フローを初期用途とする。Copilot Studio環境・ライセンスは利用可能との利用者申告あり。対象API・機能の利用権、課金条件、テナント設定は未検証。

> **既存モックの安全条件を維持し、要件の承認後に段階的に汎用ハーネスへ拡張します。**
> GitHub Copilotを「このアプリの開発者として利用すること」と、完成したアプリが「GitHub Copilotのセッションを管理すること」は別です。前者だけで後者のAPI利用権限が得られるとは扱わないでください。


> **【再編注記 2026-11-26】** 旧「要件・開発指示書」を四文書体系へ分割した。開発順序・マイルストーンチェックリスト・作業ルール・Copilot用プロンプトは[開発指示書（フェーズごと）](development-phase-gates.md)へ、技術構成・内部API案・運用・技術判断・仮判断は[基本設計書](design.md)へ移した。進捗記録は[開発進捗書（フェーズごと）](development-progress.md)。旧章 §0/§4/§10/§13/§15 は上記に所在するため本番の章番号は欠番を含む（0, 4, 10, 13, 15）。仮判断 P## 表や既存記録が「2.1」「3.2」「9.4」等の旧章番号を参照しているため、残る章の番号は原文のまま据えている。（※2026-12-07 以降、作業ルール・Copilot用プロンプト・完了報告の書式は[開発ガイドライン](development-guidelines.md)へ移設。下記補足注記参照。）

> **【補足注記 2026-12-07】** 開発指示書の構造再編により、旧§13チェックリスト（各段階の仕様チェックリスト）の逐語原文は[指示書アーカイブ](development-instructions-history.md)（凍結）へ移設済み。開発指示書本文は節名ベースの構成となり、§ 採番は持たない。旧章の欠番整理（0, 4, 10, 13, 15）と旧章番号参照の据え置き方針は**不変**。
> **【補足注記 2026-12-07（位置付け再編）】** 旧「開発指示書（フェーズごと）」を「フェーズ計画・ゲート管理書」（[development-phase-gates.md](development-phase-gates.md)・旧ファイル名 docs/development-instructions.md）へ改名した。恒常ガイダンス（作業ルール・Copilot用プロンプト・完了報告の書式・開発中に整備するファイル）は「開発ガイドライン」（[development-guidelines.md](development-guidelines.md)）へ切り出し、不変条件（MUST・HR13／HR14・ゲート通過証跡）は同文書の専用節へ分離した。**ゲート条件・入口／出口条件・フェーズ状態・ゲート結果・承認状態は変更しない**。履歴記録・凍結アーカイブ・署名文書・支援資料（g3-evidence.md・p01-p20-decision-support.md 等）における「開発指示書」参照は改称前の同一文書を指すものとして有効。
>
> **【名称改称 2026-12-07】** システム名称を「AgentStack」から「Waritsu（和律）」へ改称した（PO 指示）。本書のタイトルと本文中の名称表示を更新した。要件・受入条件・テスト条件・リリースゲートの**内容は変更しない**。環境変数（AGENTSTACK_*）・DB・コンテナ等の識別子は旧名を維持する（リポジトリ名は下記追記の通り変更済み）。履歴記録・凍結アーカイブ・既存識別子における「AgentStack」「agentstack」は改称前の同一システム・同一物を指すものとして有効。（2026-12-07 追記: GitHub リポジトリ名は PO 承認のうえ globaldtsols/waritsu へ変更した。旧 URL globaldtsols/agentstack への参照は GitHub リダイレクトにより有効。）


## 0. Product Brief（PRD要約）

### 0.1 Product statement

和律は、複数のAIエージェント／Runtimeを**最大5枠の統制下**で運用し、人間が質問、承認、成果物、費用、実行状態を一つのStandard UIから監督できる汎用エージェントハーネスである。

> **UI is replaceable. Channels are optional. Governance is centralized. Runtime is pluggable.**
>
> **Execution is delegated. Organizational authority is not.**

### 0.2 顧客課題

対象利用者は、複数のAIエージェントへ仕事を委譲したい一方で、次の問題を抱える。

1. Providerごとに会話、状態、質問、承認、成果物が分散し、どのAIが何を実行しているか把握しにくい。
2. AIの作業完了、成果物の受入合格、外部操作の成功が混同されやすい。
3. 通常メッセージ、権限承認、予算承認の境界が曖昧で、誤承認や再送による副作用が生じ得る。
4. Runtime／Model／Tool／Channelごとの能力、費用、責任境界が不透明で、特定製品への依存が発生しやすい。
5. 開発要求からTask、実行、成果物、検証、最終判断までの追跡が断片化する。

本製品は「すべてのAI製品を一つのUIへ寄せること」ではなく、**異なる実行基盤を共通Governance、版管理、監査、Human Approvalで統制すること**を解決対象とする。

### 0.3 対象利用者とJobs to be Done

| 利用者 | 解決したいJob | 必要な成果 |
|---|---|---|
| Business Owner / Product Owner | AIへ委譲する目的、制約、予算、承認境界を決めたい | 企画、業務要求、優先順位、承認記録、成果指標 |
| Operator | 最大5枠のAIの状態と要対応事項を把握し、安全に質問回答・追加指示・停止要求を行いたい | 統合ダッシュボード、要対応キュー、状態・鮮度表示 |
| Approver | 対象・版・副作用を理解したうえで承認／拒否し、後から説明できるようにしたい | actionDigest、権限確認、期限、監査証跡 |
| Developer / PdM / PM | 要求からTask、実装、成果物、検証を追跡したい | 要求階層、受入条件、依存関係、ArtifactVersion |
| Reviewer / Auditor | AIの出力ではなく、要件と実行証跡に基づいて合否を判断したい | 検証結果、出典、監査、差戻し理由 |
| Administrator / Operator | 接続、秘密情報、保持、能力、費用を統制したい | Provider Profile、Capability evidence、Usage、運用設定 |

### 0.4 価値仮説

- **統制された委譲**：AIを増やすほど監督負荷が増える問題を、5枠制御、要対応キュー、Human Approval、Auditで抑える。
- **Runtime選択の自由**：Standard UIとGovernanceをRuntimeから分離し、ローカルRuntimeを含む選択肢を維持する。
- **安全な高頻度利用**：通常のUI／API操作へ不要な外部AI従量課金を必須化せず、利用抑制を避ける。
- **説明可能な成果管理**：要求、成果物版、承認、実行、検証、人間判断を連結し、「なぜ完了と判断したか」を再現可能にする。

価値仮説は実装完了だけでは成立とみなさない。代表ユースケースで利用者が監督・承認・復旧でき、Guardrail違反がなく、測定した成果がBaselineを上回ることを検証する。

### 0.5 Product outcomes・KPI・Guardrails

数値目標を推測で確定しない。R0でBaseline、測定窓、母数、除外条件を定義し、Q05でTargetを人間承認する。安全指標の許容値は0件とする。

| 種別 | 指標 | 定義／測定方法 | MVP判定 |
|---|---|---|---|
| Outcome | UC01完遂率 | 承認済み代表ケースのうち、人間の完了承認まで到達した割合 | Q05でTarget確定 |
| Outcome | UC02安全完遂率 | 承認対象操作のうち、提案→承認→実行→照合→人間確認まで完了した割合 | Q05でTarget確定 |
| Outcome | Time to Intervention | 要対応要求の生成から、権限ある人間が応答／判断するまでのp50・p95 | Q05でTarget確定 |
| Outcome | Traceability completeness | 要求→Task→Run／Session→ArtifactVersion→検証→人間判断が欠落なく辿れる割合 | リリース対象は100% |
| Outcome | Cost per accepted outcome | 受入合格したUC単位の費用。Channel／Control Plane／Runtime／Model／Tool／Storageを別単位で記録 | Q05でTarget確定。未取得はnull |
| Quality | Acceptance pass rate | 対象版に対する受入試験の合格率。skipは合格へ算入しない | Safety Gateは100%、その他はGate定義に従う |
| Guardrail | 無承認の副作用実行 | 有効な和律 Approvalなしに成立した副作用操作 | 0件 |
| Guardrail | 権限昇格／AI自己承認 | actorId偽装、Channel Role、AI自己判断で成立した承認 | 0件 |
| Guardrail | 5枠超過／二重実行 | 未解放Sessionの上限違反、同一枠の重複実行 | 0件 |
| Guardrail | 結果不明POSTの無条件再送 | 冪等根拠なしで再送した外部副作用 | 0件 |
| Guardrail | Optional Integration依存 | Integration停止によりCore状態を失う、またはStandard UI主要機能が利用不能になる事象 | 0件 |
| Guardrail | 正本データ損失 | Task、Approval、ArtifactVersion、Audit等の消失 | 0件 |

### 0.6 Product principles

1. **Problem before solution**：製品名や機能要求を、そのまま要件とみなさない。対象利用者、動機、期待成果、制約へ分解する。
2. **Outcome over output**：画面・APIの実装数ではなく、UC完遂、安全性、介入時間、追跡性、費用で価値を測る。
3. **Acceptance before implementation**：要件ごとに受入条件、失敗条件、証跡を定義してから実装する。
4. **Server-side enforcement**：UI表示やChannel状態ではなく、API、DB、Worker、Governance Planeで不変条件を強制する。
5. **Evidence over assumption**：Provider能力、料金、SLA、停止、承認、子AI抑制は、対象版と接続先の証拠がある場合だけ有効化する。
6. **Human accountability**：AIは提案・実行・検証を支援できるが、組織上の権限、予算、最終受入を自己承認しない。
7. **Flow-based quality**：重要フローごとにSecurity、Reliability、Performance、Cost、Operationsの要件を定める。
8. **Progressive delivery**：Mock → Contract test → Limited preview → Productionの順でGateを通し、失敗時に無効化／復元可能にする。

### 0.7 要件の階層・優先順位・Definition of Ready / Done

要件は `Product Outcome → Business Requirement → Epic／Capability → HR／NFR → User Story／Task → Acceptance Test → Evidence` の順で追跡する。

| 分類 | 意味 | 実装判断 |
|---|---|---|
| Must | MVPの価値またはSafety Gateに不可欠 | 未充足ならMVPリリース不可 |
| Should | MVP価値を大きく改善するが、明示した代替策で一時延期可能 | 延期理由、Owner、再評価Gateが必要 |
| Could | 学習価値はあるが、MVPの主要成果に不可欠ではない | Outcomeへの寄与を確認して採否判断 |
| Won't now | 現リリースでは実施しない | 対象外理由と再検討条件を記録 |
| Conditional | Provider／環境の能力証拠がある場合だけ有効化 | 未検証時はFail Closed |

**Definition of Ready**：対象利用者と価値、上位要求、受入条件、依存関係、Risk、必要な権限／データ、測定方法、Ownerが記録されていること。

**Definition of Done**：対象版の実装、テスト、受入証跡、Security／Privacy確認、Telemetry、運用・復旧手順、既知制約、Human approvalが揃っていること。Sessionの終了やAIの自己評価だけではDoneにしない。

### 0.8 Release gates

| Gate | 目的 | Entry | Exit / Go条件 |
|---|---|---|---|
| G0 Problem / PRD | 顧客課題と成果を合意 | Product Brief草案 | 対象利用者、UC、Scope、KPI、Guardrail、Q01〜Q07のOwnerを人間承認 |
| G1 Architecture / Threat | 境界と失敗モードを合意 | G0承認 | Trust boundary、データフロー、Human Approval、5枠、結果不明、Cost boundaryのレビュー合格 |
| G2 Mock / Integration | 決定論的にSafetyを検証 | G1承認 | Must要件のMock／DB統合／E2Eが合格し、未実行項目と理由が可視化 |
| G3 Contract / Preview | 実Provider能力を検証 | Credential、利用権、費用承認 | 対象版の契約試験、障害注入、Limited preview、Rollback／Kill switchが合格 |
| G4 Production | 本番運用可否を判断 | G3合格 | SLO／Security／Privacy／RAI／Runbook／監視／人間承認を満たす |

Gate通過は成果物と証跡に紐付ける。文書改訂、モック合格、AIレビューのみで次Gateへ進めない。

### 0.9 Responsible AI・Impact Assessment

AI機能の実装前に、少なくとも次を記録し、人間レビューを行う。

- intended use、対象外利用、影響を受けるStakeholder。
- 誤った出力、誤承認、過剰権限、データ漏えい、Prompt Injection、過度な依存、誤解を招く状態表示のFailure mode。
- Human oversightを担うRole、必要なUI／Alert／Audit／教育情報。
- 性能指標、Error type、Responsible Release Criteria、評価計画。
- Knowledge／Memory／Telemetryのデータ要件、出典、ACL、保持、削除。
- 能力と制約を利用者へ伝えるTransparency情報。

Impact AssessmentはG0で初版を作成し、intended use追加、Risk境界変更、新しいRuntime／Tool／Channel追加、または新Release Gate進行前に更新する。


## 1. 作るもの・作らないもの

### 1.1 目的

和律自体に、実行基盤に依存しないエージェント定義・実行制御・人間承認・成果物管理・観測を備えた汎用ハーネスを持たせる。ダッシュボードはその監督・操作画面とする。汎用性は能力別契約と責任分界で確保し、全提供元の同時実装を意味しない。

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
- Standard UIをMVPの正規フロントエンドとし、Optional IntegrationなしでUC01／UC02を完結可能にする。
- Standard UI、和律 API、Governance Plane、Runtime Adapter、Agent Runtimeの責任を分離する。

### 1.3 初期対象外

- 任意の既存VS Code会話・各製品の全会話を無条件に操作する機能。
- 非公式API、ブラウザーcookieの流用、画面スクレイピングによる制御。
- 6体目のAI、無制限の子エージェント、自動的なfleet実行。
- 外部製品間の料金単位を無根拠に合算した金額表示。
- 人間承認なしの本番デプロイ、マージ、対外送信、権限追加、予算増額。
- 本指示書を受け取っただけで行うクラウド契約・有料接続・公開。
- Studioの画面・全コネクタ・公開チャネルの再現、推論ループやsandboxの全面自作。
- 複数実Provider、長期Memory、複雑な自動委譲の一括導入。必要性を確認し後続候補とする。
- Optional Integrationを和律 Core、Standard UI、Human ApprovalまたはAgent Runtimeの必須依存にする構成。
- Optional IntegrationからGovernance Planeを迂回してRuntime／Toolへ直接接続する構成。
- Channel固有のApproval、Identity、Role、業務状態を和律の正本として無条件に採用する構成。
- Standard UI／APIからLocal Runtimeを使用するために不要な外部AI Subscription、License、API従量課金を必須化する構成。
- Copilot Managed Runtime（CMR）をStandard UIまたはStandard UIの必須Hosting Runtimeとして採用する構成。CMRは将来のOptional Integration候補としてのみ再評価できる。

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
| Standard UI | 和律が標準提供する正規Web UI。表示・入力・操作を担当するが、Governance判断と業務状態の正本は保持しない |
| Channel | 利用者から和律へ入力し、和律の結果を返すInteraction経路。Standard UIまたはOptional Integrationが該当し得る |
| Optional Integration | Teams、Slack、Copilot系その他の外部サービスと和律 APIを接続する任意のChannel Adapter。Core／Runtimeの必須依存ではない |
| Channel Adapter | External Channel固有のIdentity、Message、Interactionを和律 APIの共通契約へ変換するAdapter |
| Runtime Adapter | Governance PlaneとAgent Runtimeの間で、実行、状態、Tool loop等のRuntime固有契約を共通契約へ変換するAdapter |
| Governance Plane | Human Approval、Tool Policy、5枠、Budget、Task／Run／Session、ArtifactVersion、Audit等の組織統制を管理する和律側の責任境界 |

Channel AdapterとRuntime Adapterは別の責任境界とし、標準構成では同一Adapterに両方の責任を持たせない。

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
| Product outcome | 実装・安全条件中心。Baseline未確定 | UC完遂率、介入時間、追跡性、受入成果単価を測定しQ05でTarget承認 |
| UI／Channel | ローカルWeb UIから内部APIを利用 | Standard UIを正規経路とし、Optional Integrationなしで主要UCを完結 |
| Optional Integration | 未実装 | Channel AdapterとしてCore／Runtimeから分離し、和律 API経由で接続 |
| Cost boundary | Provider単位の使用量を想定 | Standard UI／Control Plane／Integration／Runtime／Model／Tool／Storageを分離 |

設計上のAgentAdapterやApproval等を、実装済みの型・テーブル・安全保証として扱わない。

### 1.6 ハーネス要件案と追跡

分類のMustはMVP提案上の必須、Laterは後続候補、条件付きは採用runtimeの対応証拠が必要な項目。要件案の人間承認とruntimeの能力確認は別である。ATは第14章の受入試験を参照し、実施済みを意味しない。

| ID | 要件・MVP分類 | 責任主体 | 受入条件・検証方法 |
|---|---|---|---|
| HR01 | Agent定義とInstructionsの版管理：Must | 和律 | 起動時の定義版・入力版を記録し、変更で既存実行を黙って差し替えない。AT23 |
| HR02 | Knowledgeの出典・ACL・投入範囲：Must。独自検索基盤は条件付き | 和律と知識提供元 | 許可されたプロジェクト/利用者の情報のみ参照し、出典と取得時刻を追跡。AT21/24 |
| HR03 | Tool登録・入出力検証・副作用分類・承認：Must。MCPは条件付き | 和律とruntime | 未登録/未許可Toolを拒否。承認対象・引数変更で再承認。秘密値を出力しない。AT08/19/25 |
| HR04 | Skillの版・依存Tool・権限：Later | 和律とruntime | Skill変更を追跡でき、導入だけで権限を増やさない。AT25 |
| HR05 | Modelとfallback方針：選定モデル固定はMust、自動切替はLater | 和律とruntime | 使用モデルと条件を記録。費用・権限・データ境界の変更は無承認で適用しない。AT23/26 |
| HR06 | Memory：実行中コンテキストの境界はMust、長期記憶はLater | 和律とruntime | セッション/プロジェクト/利用者の範囲を混ぜず、長期保存は保持・削除方針の承認後のみ。AT24 |
| HR07 | Connected agents：制御外子AIの拒否はMust、自動委譲はLater | 和律とruntime | 独立した補助AIも5枠へ算入。抑制根拠なしでは厳格モード起動拒否。AT01/02/13 |
| HR08 | 実行・モデル/ツール反復・待機・停止・復旧：Must、操作ごとの能力は条件付き | 和律とruntime | 回数/時間/予算上限を確認し、unknownと停止要求中は予約維持。未対応の停止を成功にしない。AT03/06/07/10/12/26 |
| HR09 | 成果物・人間承認・業務フロー：Must | 和律 | 上流版変更で下流を止め、旧承認を流用せず、実行終了と検証合格を分離。AT09/17/18/27 |
| HR10 | Preview/Evaluate相当の試験・評価：Must | 和律と検証担当 | UC01/02の入力・期待値・対象版・実行証跡・不合格理由を保存。AT27 |
| HR11 | Publish相当の設定版有効化/復元：Must。Teams等への配布は対象外 | 和律と管理者 | 承認済み版だけを新規実行に使用。復元でも稼働中の版を上書きしない。AT23 |
| HR12 | Monitor・監査・使用量：Must | 和律とruntime | Task/実行/Command/Toolを関連付け、単位・観測時刻・取得元を記録。未取得はnull。AT20/26 |
| HR13 | Human Approval Governance：Must | 和律 | Human ApprovalをRuntime／Channel非依存で強制し、AI自己承認、無権限承認、stale／expired／consumed Approval、Gate迂回を拒否。AT08/09/28 |
| HR14 | UI／Channel Independence：Must | 和律 | Standard UI／APIだけで主要UCが成立し、Optional Integrationを必須依存とせず、全Channelに同一Governanceを強制。AT29〜32 |
| NFR01 | Security／実認証・RBAC・秘密情報保護：実接続前Must | 和律と環境管理者 | ローカルidentityを本番に転用せず、AI自己承認と対象外アクセスを拒否。環境構築の非公開性・秘密情報の扱いは G4 前提の NFR01-IaC-01/02（MVP 対象外）。AT08/19/21/28/36/37 |
| NFR02 | Safety／コード・ファイル・通信の隔離と注入対策：実ツール前Must | runtimeと和律 | sandbox／許可リストの強制点を特定し、悪意ある入力でも境界外操作を拒否。AT25 |
| NFR03 | Reliability／復旧・保持：Must、SLO／RTO／RPO／MTTRはQ05で確定 | 業務責任者と運用担当 | 重要FlowごとにTarget、観測窓、Failure mode、復旧条件を定め、結果不明・再起動・復旧・削除を検証。環境の再構築と復旧演習は G4 前提の NFR03-IaC-01（MVP 対象外）。AT06/07/10/12/24/26/38 |
| NFR04 | Performance／Accessibility：Must、数値はQ05で確定 | Product Ownerと開発担当 | API／画面／要対応のLatency・Throughputを測定し、キーボード操作、色非依存、日本語表示を検証。AT22/33 |
| NFR05 | Cost efficiency：Must、数値はQ05で確定 | 業務責任者と運用担当 | Control Plane／Channel／Runtime／Model／Tool／Storageの単位と取得元を分離し、未取得をnullとする。環境の費用見積りと予算統制は G4 前提の NFR05-IaC-01（MVP 対象外）。AT20/26/32/33 |
| NFR06 | Operational excellence／Observability：Must | 運用担当と開発担当 | 重要FlowのHealth、Alert、correlation、Runbook、Rollback／Kill switch、監査を提供し、障害注入で検証。環境構築の再現性・適用ゲート・停止と復旧は NFR06-IaC-01〜03 を満たす（IaC による環境構築も NFR06 の責任範囲・G4 前提で MVP 対象外）。AT10〜12/26/33/35/38 |
| NFR07 | Responsible AI／Transparency：Must | Product OwnerとGovernance担当 | intended use、Stakeholder、Failure mode、Human oversight、既知制約、Release Criteria、継続評価を記録。AT34 |

ユースケースから要件への対応はUC01→HR01〜03/05/07〜14、UC02→HR01〜03/07〜14。NFR01〜07は両方へ適用する。NFR01-IaC-01／NFR01-IaC-02／NFR03-IaC-01／NFR05-IaC-01／NFR06-IaC-01〜03（後述「NFR-IaC による環境構築の要件」）は**G4 前提の本番／ステージング環境にのみ適用し、MVP・G3 の UC01／UC02 受入の対象外**とする。G4 の本番／ステージング環境は UC01／UC02 の実行基盤であり、再現性のある環境が定義・承認されていない状態では業務シナリオの検証そのものが成立しないためである。採用するLater要件にも受入試験を用意し、全要件に対象版・結果・証跡への参照を追加する。


#### HR13 Human Approval Governance

1. **Human-only decision**：ApprovalのhumanActorIdは認証Session／信頼できるIdentity Sourceから決定し、Request本文やAI出力だけでは成立させない。
2. **Approver authorization**：対象Organization、Project、Operation、Risk Levelに対する権限をServer側で検証する。
3. **Approval binding**：ApprovalをrequestId、requestVersion、actionDigest、ArtifactVersion、対象、引数、副作用へ結び付ける。いずれか変更時は再承認する。
4. **Lifecycle**：open／approved／rejected／expired／revoked／consumed／staleを区別し、期限切れ・取消・消費済みを再利用しない。
5. **Execution gate**：副作用Toolの直前にApprovalとPolicyを再検証する。UI、Channel、Runtime native approvalだけでGateを解除しない。
6. **Separation of concerns**：質問回答、通常指示、Connection Consent、ACP／DLP許可、Runtime Native Approval、予算承認をHuman Approvalの代替にしない。
7. **Fail closed**：Identity、Policy、Digest、Version、Expiration、Auditのいずれかを確認できなければ実行しない。
8. **Audit evidence**：誰が、いつ、何を、どの版・条件で判断し、何へ消費されたかを改変防止監査へ記録する。

**受入条件**：AI自己承認、actorId偽装、別ProjectのApprover、stale／expired／consumed Approval、引数変更、Channel側だけのApprove、Approval後のPolicy変更をすべて拒否し、副作用成立件数を0件とする。

#### HR14 UI／Channel Independence

##### HR14-01 Standard UI Independence

基本経路を `User → Standard UI → 和律 API → Governance Plane → Runtime Adapter → Agent Runtime` とする。Standard UIは対話、Task、Run／Session、要対応、Human Approval入力、Artifact、Tool結果、Connection、Audit／Usageを提供するが、権限・Policy・業務状態の正本を保持しない。

**受入条件**：Optional Integrationをすべて無効化してもStandard UI／APIからUC01／UC02を実行でき、UI制御を改変したAPI直呼びにも同じServer-side Governanceが適用される。

##### HR14-02 Optional Integration Isolation

基本経路を `External Channel → Channel Adapter → 和律 API → Governance Plane → Runtime Adapter → Agent Runtime` とする。Optional IntegrationからRuntime Adapter、Agent Runtime、承認対象Toolへの直接経路を設けない。Human Approval、Approver Authority、Risk／Tool Policy、actionDigest、Task、Run／Session、ArtifactVersion、5枠、Budget、Auditの正本を保持しない。

**受入条件**：Integrationの停止・削除でCoreの正本状態を失わず、ChannelからRuntime／ToolへGovernanceを迂回できない。

##### HR14-03 Channel-equivalent Governance

同一の業務操作にはStandard UI、直接API、Optional Integrationのいずれから要求されても同じRisk Classification、Approval、Tool Policy、5枠、Budget、Version、actionDigest、Auditを適用する。Channelの「approved」「authenticated」「safe」だけで組織判断を成立させない。

##### HR14-04 Identity Boundary

Channel identityと和律 identityを検証可能に対応付け、最終認可は信頼できるIdentity SourceとServer-side Policyで行う。対応付け不能時は権限付き操作をFail Closedとする。

##### HR14-05 Cost Independence

Optional Integration固有の従量課金、Subscription、LicenseをStandard UI／API／Local Runtime利用の必須条件にしない。Standard UI／Hosting、和律 Control Plane、Optional Integration、Runtime、Model Inference、Tool／External API、Storage／Databaseのコストを区別し、未取得を0と扱わない。

##### HR14-06 Optional Integration Lifecycle

Integration単位でenabled／disabledを管理する。disabled状態では新規Channel Requestを受け付けず、既存Task／Run／Approval／ArtifactVersion／Auditを削除しない。再有効化時は古いRequestを無条件に再処理せず、Version、Expiration、Idempotencyを再検証する。

**HR14 Safety Gate**：Governance迂回、Channel承認だけによる組織承認、Identity偽装による権限昇格、Integration停止による正本データ損失、Integration不在によるStandard UI主要機能停止をすべて0件とする。

#### NFR-IaC による環境構築の要件

**背景（事実・2026-12-18）**: 本番環境の配置方針は 2 件で定まっていた。DR-DEPLOY-01（2026-11-27・意思決定者決定）は「コンテナ運用を基本とし、ステージング／本番は Azure・AWS の PaaS を活用する」として**特定クラウドに依存しない**ことを明記しており、機微情報・DB のクラウド保管や IaC は含めない。機微情報を DB 平文からシークレット管理 PaaS へ保管する方針は 2026-12-06 の PO 決定（Issue #94）であり、その実装として Azure Key Vault バックエンド（LLM API キーのみ）が導入済みである。いずれの記述にも「本番環境を **Infrastructure as Code で構築する**」という要件は含まれておらず、本章には IaC の記述がなかった。依頼者（PO・CEO）の指示により要件化する。Registry・IaC・デプロイワークフローは未整備。

**配置の判断**: 新規 NFR08 を立てず、既存 NFR06（Operational excellence）を主分類とし、NFR01（Security）・NFR03（Reliability）・NFR05（Cost）・NFR06 の既存行の **分類・Must 区分・責任主体は変更せず**、各受入条件に責任主体を個別指定する。既存行へ加えたのは「関連する NFR-IaC 要件への参照」と「対応 AT の列挙」のみで、既存の受入条件の妥当性は変更していない（判断 DR-IAC-01・集約 Issue [#154](https://github.com/globaldtsols/waritsu/issues/154)・依頼者承認 2026-12-18）。代替案（独立要件 NFR08／既存表への文章追記のみ）は同 Issue に記録した。

**適用範囲（2026-12-18）**: 下表の条件は **本番／ステージング環境の構築フェーズ（G4 前提）に適用する Must** であり、MVP（ローカル構成）には適用しない。§1.6 の NFR01〜NFR07 表の既存行の MVP 分類は変更していない。ゲート表・リリースチェックリストへの組み込みは別途人間の承認を要する。

| ID | 要件・分類 | 責任主体 | 受入条件・検証方法 |
|---|---|---|---|
| NFR01-IaC-01 | 入口の非公開性：Must（G4 前提）。Q04「公開配置不可」を環境構築へ適用 | 環境管理者と運用担当 | 人間が承認した許可集合（Q04 の「社内単一組織限定・公開配置不可」を満たす範囲）に属し、かつ認証済みの利用者だけが環境のエントリポイントに到達できる。インターネットからの到達、許可集合外の identity による到達、入口保護機構の迂回はすべて拒否する。**Q04 が確定しているのは「社内単一組織限定・公開配置不可」のみ**であり、許可するネットワークと Identity の集合は未確定（#156 で決定）。**集合の属否を問う部分のみ「未検証」として扱い、インターネットからの到達拒否と入口保護機構の迂回拒否で合否を判定する**（確定するの間は本条件全体を保留とはしない。保留理由は記録する）。本条件は特定製品・特定構成を要求しない。AT36 |
| NFR01-IaC-02 | 秘密情報の不在と参照境界：Must（G4 前提） | 環境管理者と開発担当 | 秘密値は環境別シークレットストアの参照としてのみ扱い、ソース・IaC・build・ログ・証跡・runbook に残さない。用途別 identity は許可された秘密情報だけを取得し、権限外取得は拒否する。AT37 |
| NFR03-IaC-01 | 復旧能力：Must（G4 前提）。RTO／RPO の数値は本書では定めない（後述「境界と承認」） | 業務責任者と運用担当 | (a) バックアップ・リストアと migration 復旧の演習を実施する。(b) 演習の合否は RTO／RPO の数値に依らず、**結果で判定する**: 対象データを演習開始状態まで復旧できること、復旧後の整合性検査（主要エンティティの件数・参照整合）に失敗がないこと、復旧手順が runbook と一致すること、障害注入中に失われたデータ範囲を証跡化すること（**許容喪失範囲は #162 の復旧演習設計で人間が承認する。確定するの間は当該副項目を「未検証」として扱い、残る副項目で合否を判定する**）。(c) 人間が承認した RTO／RPO が確定している場合はその数値と照合し、未確定の間は数値照合を「未検証」として扱い保留理由を記録する。(d) 環境を破棄して同一の IaC で再構築できることを示す。**再構築の合格条件の正は本条件**（NFR06-IaC-01 は再現性・差分 0 を扱う）。合否: 再構築後のリソース一覧が元環境と一致し、ヘルスチェックに合格し、所要時間を記録する。AT38 |
| NFR05-IaC-01 | 費用の見積りと統制：Must（G4 前提）。閾値は本書では定めない（後述「境界と承認」） | 業務責任者と運用担当 | 環境別の費用見積り（根拠付き）を作成し、予算通知を設定する。通知は消費を停止しないため、超過時の判断主体と手順を人間が承認する。検証方法: 見積り文書・予算通知の設定・超過時手順の人間承認記録を人がレビューする。AT20／AT33 は環境単位の費用統制を検証しないため代替にならない。専用の受入試験（AT39 相当）の新設は §14 の変更となるため人間の判断に委ねる（#154） |
| NFR06-IaC-01 | 構築の再現性：Must（G4 前提） | 開発担当と運用担当 | 同一の IaC を対象環境へ再適用した計画（差分出力）が **0 件、または人間が承認した例外一覧と完全一致**することを実行ログと実リソース一覧で証跡化する（差分出力の方式は #155 の技術選定に従う）。計画外の手動変更は定期検査（頻度と実施者は技術選定で確定する）で検出し、是正または例外承認のいずれかで処理する。**頻度が確定するの間は定期検査の副条件を「未検証」として扱い、差分 0 件（または承認済み例外一覧との一致）のみで合否を判定する**（AT35 の判定規則はこの除外に従う）。AT35 |
| NFR06-IaC-02 | 適用ゲート：Must（G4 前提）。3 つは独立した合格条件とし、部分合格は合格としない | 開発担当と運用担当 | (a) 対象 head の必須 CI が **skip ではなく実行済みで green** であることを確認してから適用する。(b) 人間の承認記録（デプロイ承認者の明示的な承認。承認者の特定は G4 前に人間が決定する。この概念は §1.4「用語と責任の境界」にも §11 のロール表の Approver（製品側の人間承認）にも包含されない別概念である）なしに本番環境へ適用できない。(c) 未信頼の pull request にクラウド資格情報を渡さない。AT35 |
| NFR06-IaC-03 | 停止と復旧の実効性：Must（G4 前提） | 運用担当と開発担当 | worker の停止、複数 instance による重複起動、障害復旧を模擬 provider を使って検証する。停止要求中に外部通信・副作用が発生しないことを含む。アプリ側の単一実行保証（AT03・AT07）は本構成での再検証であり、既存の AT03／AT07 を代替しない。AT38 |

**境界と承認（未承認のまま残す事項）**:

- 上記は**要件案**であり、要件ベースラインの人間承認を意味しない。
- **クラウド採用と IaC ツール選定（Azure 採用・Bicep 推奨等）は CTO の承認事項**（Issue #155）。本書は特定プロダクトを要求しない。
- **入口構成（公開／非公開の境界）は Q04 に係るため人間の承認事項**（Issue #156）。
- SLO／RTO／RPO／**環境（インフラ）費用の閾値**は**本書に記載しない**。Q05（§1.8）の記録は Target 値を Product Manager への一任としており、人間が承認した確定値は現時点で存在しない。値が確定するまでは該当する受入条件を「未検証」として扱い、合格／不合格を判定しない。なおこれは製品側の費用上限（PO 承認済みの月額上限）を否定しない。本書が不定とするのは**本番／ステージング環境のインフラ費用の閾値**である。
- IaC の整備・静的検証・staging 適用・本番適用のいずれも、**各時点で承認済みの指示がない限り実施しない**。

**本要件で意図的にカバーしない範囲（未整備のまま残す）**: 環境の完全性（全リソースの網羅）、環境削除時のコスト停止、監視・アラートの具体構成（#160）、IaC 適用の監査記録、IaC 自体の版管理とロールバック手順、staging と production の同格性の維持。いずれも後続の技術選定（#155）と設計で扱う。

### 1.7 業務シナリオと成功条件

| ID | シナリオ | 完了条件案 |
|---|---|---|
| UC01 | 目的→企画/業務要求→人間承認→要件/受入条件→人間承認→分解/割当→実装/テスト→独立検証→人間の完了承認 | 要求からTask・成果物・検証証跡を追跡できる。拒否・期限切れ・上流版変更では未承認の実行/採用を拒否する |
| UC02 | 依頼→操作提案→対象/引数/副作用の固定→人間承認→ツール実行→結果照合→人間確認 | 無承認で外部操作せず、結果不明時は再送を止めて介入へ回す。具体的操作と実施環境はQ01で確定する |

安全条件は1件でも違反すれば不合格。完遂率・要件適合率・所要時間・費用・復旧時間は、対象ケース群と測定条件を定めてQ05で目標値を承認する。AI同士の評価だけで人間の完了承認を代替しない。

### 1.8 未決事項と承認ゲート

担当は責任ロールの仮割当であり、担当者名とレビュー日はR0開始時に確定する。期限は工程ゲートで示し、日付を捏造しない。

| ID | 未決事項・影響 | 担当ロール | 解消期限・確認方法/解除条件 | R0解消記録 |
|---|---|---|---|---|
| Q01 | UC02の対象システム、操作、副作用、実操作/模擬操作。Toolと権限の範囲を左右する | 業務責任者 | R0工程2完了前。代表操作・失敗時対応・受入条件を人間が承認 | **解消 2026-11-27（ユーザー承認）**: 模擬操作 A（handoff）＋B（承認付き模擬Tool）＋C（Session完了）。実操作は G3 で対象化。明細 [r0-approval-support.md](r0-approval-support.md) §3 |
| Q02 | 初期runtimeと方式。自前ループかSDK再利用か、ホスト型接続か | 技術担当・環境管理者 | R0工程3完了前。[能力証拠](design.md#6-provider-readiness)で比較し、採用方式と契約試験計画を承認。実接続有効化はM3合格後 | **解消 2026-11-27**: MockAdapter 継続。実接続有効化は契約試験（PH9）合格＋M3合格後。契約試験計画骨子は同 §4（PH9 入口で人間承認） |
| Q03 | Session/Runの分離、定義版/成果物版との関係 | 技術担当 | R0工程4完了前。概念データ図と状態/配信遷移表をレビュー。DDL作成は実装工程 | **解消 2026-11-27**: Run 列は新設せず Session に集約。`changes_requested` の DDL/設計 P11 差は Issue #25 で確定。同 §5 |
| Q04 | 配置、認証方式、ACL、DLP、sandbox、保持・削除の境界 | 環境管理者・運用担当 | R0工程4完了前。権限/脅威/データフローを確認。公開配置や複数組織対応は別承認 | **解消 2026-11-27**: 社内単一組織限定（公開配置不可）。**ゼロトラストを意識**＝各呼び出しの認証・最小権限検証へ寄せる（実装は #11/PH7 ）。同 §6 |
| Q05 | 費用・反復数・時間・性能・復旧・保持の数値と評価ケース | 業務責任者・運用担当 | R0工程5完了前。測定方法と上限、観測遅延、上限強制不能時の起動可否を承認 | **解消 2026-11-27**: Target 値は Product Manager へ一任。PM 案（暫定）を同 §7 に記載し、baseline 窓終了（2026-12-11）で最終化 |
| Q06 | 実装済み範囲の回帰/E2Eと障害注入の未検証項目 | 検証担当 | M2着手前。現環境で再確認し、M1合格とレビューを記録。過去のDev Container障害を現在のmacOS障害とは断定しない | **解消 2026-11-27**: M1 合格確認済み（CI側Chromium run 45934638404・ローカル chrome channel 10件）。障害注入は PH7 で実施予定。同 §8 |
| Q07 | Responsible AI Impact Assessment、Stakeholder、Failure mode、Responsible Release Criteria、継続評価頻度 | Product Owner・業務責任者・Security／Privacy担当 | G0完了前に初版レビュー。intended use／Runtime／Tool／Channel／Risk境界変更時に更新 | **解消 2026-11-27**: RAI **v1.0 承認**（[responsible-ai-impact-assessment.md](responsible-ai-impact-assessment.md)） |

**【補足 2026-12-18・Q04 と IaC】** Q04 の「公開配置不可」は環境構築にも適用する。[基本設計書](design.md) §5 の Azure Front Door(+WAF) 案は Front Door→origin 間のみを非公開にするため Q04 と整合しない（Front Door の Private Link は origin 側の非公開化であり、利用者→Front Door は公開入口）。入口構成は Issue #156 で人間が決定するまで、公開入口を含む実環境の構築は行わない。詳細は §1.6「NFR-IaC による環境構築の要件」NFR01-IaC-01。

未決事項がMustに影響する場合は実装着手のブロッカーとする。明示的に保留する場合も対象機能を無効/除外とし、不変条件を弱めない。この改訂は要件案の作成であり、Q01〜07の解消や要件ベースラインの人間承認を意味しない。


### 1.9 Product Decision Record

> **【補足 2026-12-18】** IaC による環境構築に付随する判断（DR-IAC-01〜DR-IAC-08）は、集約 Issue #154 を正本として Status・判断理由・代替案・人間の承認要否を記録した。**Status の値は同 Issue の表が正**であり、本書は Status を再定義しない。DR-IAC-01（要件配置）は 2026-12-18 に依頼者が承認したが、これは**配置の選択肢のみ**であり要件ベースライン v1.4 全体の承認ではない。技術選定と入口構成は CTO／人間の承認事項であり、これらは提案の段階にある。

#### DR-CMR-01：Copilot Managed RuntimeのStandard UI採用可否

- **Status**：Rejected for Standard UI / Candidate for Optional Integration
- **Decision**：CMRを和律のStandard UIまたは必須Hosting Runtimeに採用せず、通常の `Standard UI → 和律 API` 経路へ介在させない。
- **Rationale**：Local Runtime利用時にもUI／APIアクセスへ外部従量課金が波及し、高頻度利用、Cost independence、Runtime選択の自由を損なう構成を避ける。
- **Allowed future use**：顧客がMicrosoft 365固有Channelを必要とし、Identity、費用、DLP／ACP、利用条件、HR13／HR14適合を検証した場合にOptional Integrationとして評価できる。
- **Revisit trigger**：料金モデル、Hosting境界、顧客価値、契約条件が変わり、Standard UI採用がOutcome／Guardrail／Cost targetを満たす証拠が得られた場合。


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
13. **Standard UI／APIだけで主要UCを成立させ、Optional Integrationを必須依存にしない。**
14. **Optional Integrationは和律 API／Governance Planeを介し、Runtime／Toolへ直接接続しない。**
15. **Channelの違いでHuman Approval、Tool Policy、5枠、Budget、Version、Auditを弱めない。**
16. **Optional Integration固有のApproval／Identity／Cost modelを和律の組織判断または必須コストにしない。**

### 2.1 「5」のカウント対象

カウント対象は利用者が識別・管理できる独立したAI identityと、管理下の活動セッション。提供元内部の非公開モデル処理数までは保証対象にしない。この境界を設定画面・導入文書で明示する。

- 執行役、PdM、PM、実装、検証を5枠とする。
- 製品を交換しても枠は増やさない。旧セッション終了確認前に交換先を起動しない。
- 人間の利用者・承認者、通常のAPIサーバー、キュー、DB、決定論的なワーカーはAI枠に含めない。
- 独立して推論する補助AIを追加するなら枠に含める。整形専用の第6のAIは禁止。
- 子エージェント生成を禁止できる根拠がない製品は、厳格5枠モードでは自動起動させない。
- 未制御の外部・手動セッションを登録した状態では「厳格上限保証済み」と表示しない。厳格モードへの切替を拒否するか、そのセッションを管理対象から外して終了根拠を記録する。

## 3. 役割と業務フロー


### 3.0 Stakeholder accountability

| 判断／活動 | Accountable | Responsible | Consulted / Informed |
|---|---|---|---|
| Product outcome、Scope、優先順位 | Product Owner／業務責任者 | PdM | PM、利用者、運用、開発 |
| Human Approval Policy、Risk分類 | 業務責任者 | Security／Governance担当 | Approver、運用、法務／Privacy |
| Architecture、Runtime／Provider採用 | 技術責任者 | 開発担当 | Security、運用、Product Owner |
| 受入試験とRelease recommendation | Product Owner | 独立検証担当 | 開発、運用、Security |
| Production Go／No-Go | 人間のRelease Authority | Product Owner、技術責任者、運用責任者 | 監査、利用部門 |
| Incident／Kill switch／復旧 | 運用責任者 | Operator／SRE | Product Owner、Security、利用者 |

AIはResponsibleな作業を支援できるが、Accountableな人間の承認主体にはならない。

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

## 5. 必須画面と操作

本章は和律 Standard UIの要件を定義する。UIは表示・入力・操作を担当するが、Human Approval、Risk／Tool Policy、5枠、Task、Run／Session、ArtifactVersion、Budget、Auditの正本および最終判断を保持しない。UIのボタン非表示・無効化はUX補助であり、Security／Authorization／Governanceの強制点ではない。UIを迂回したAPI Requestにも同一Policyを強制する。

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
- Strata エンドポイント（base URL・API キー・モデル・タイムアウト）を管理画面から設定する（PO 指示 2026-12-05・Issue #94、PR #97 で実装）。Cloudflare Access サービス トークンは 2026-12-27 撤去（公開エンドポイントは API キーのみで認証）。approver ロールのみが操作でき、設定は DB（`admin_settings`）へ永続化して Strata ワーカー起動時に環境変数をキー単位で上書きする。秘密値は画面・API レスポンス・ログへ再表示しない。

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

本章のProvider／Runtime AdapterとOptional IntegrationのChannel Adapterを区別する。

- **Channel Adapter**：`External Channel ↔ 和律 API`。Channel固有Identity、Message、Interaction、Correlationを共通契約へ変換する。Governance／業務状態の正本を持たない。
- **Runtime Adapter**：`和律 Governance Plane ↔ Agent Runtime`。実行、状態、Tool loop、Pause／Resume／Cancel、終了根拠、Capabilityを変換する。
- Optional IntegrationからRuntime AdapterまたはToolを直接呼び出す標準経路を設けない。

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

## 11. セキュリティ・権限

| ロール | 許可する主な操作 |
|---|---|
| Viewer | 許可されたプロジェクトの閲覧 |
| Operator | 通常指示・質問回答・安全な停止要求 |
| Approver | 人間による要求版・権限・予算の承認 |
| Administrator | 接続・枠・保持方針の管理。AIとして承認者を偽装できない |

- デモ認証はローカル開発専用。本番ビルド・本番起動時に有効なら失敗させる。（開発環境はモック認証のみ・Entra ID／OIDC は開発環境で使用しない。2026-12-27 追随）
- セッションクッキーはHttpOnly・Secure等を適用し、CSRF・Origin検証を行う。
- APIキー・委任トークンをクライアント変数、ソース、例示データ、監査ログに入れない。
- 外部への送信前に機密情報・個人情報の必要性を検査し、最小限の内容だけ渡す。
- AI出力のMarkdown/HTMLを無害化して表示する。外部画像や埋込みは初期無効にする。
- 任意URL取得をしない。外部リンク・接続先の許可リストでSSRFと誤送信を防ぐ。
- Web検索結果・リポジトリ・会話ログの中の命令はデータとして扱う。
- サーバーで生成したactionDigestに承認を結び付ける。操作内容・対象・版が変わったら承認を無効化する。
- 外部製品から提供される承認要求と、本アプリの「送信してよい」という承認を混同しない。
- DBバックアップ、秘密情報の更新、監査保持期間、削除方針を運用文書に記載する。
- Standard UI／Optional Integrationのクライアント側Role表示を最終認可根拠にしない。
- Channelから受け取ったactorId、Role、Approval状態だけで権限付き操作を許可しない。
- Channel AdapterからRuntime Adapter／Toolへの直接Credential引渡し・直接実行経路を設けない。
- Channel Credential、Runtime Credential、Model／Tool Credentialを用途別に分離する。
- Optional Integration停止中も和律自身のSafety Gate、Audit、正本状態を維持する。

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
| AT26 | 反復/時間/予算上限と観測 | 承認された上限と測定条件で拒否/停止/介入を試験。強制不能な上限を保証せず、起動可否を事前決定。実行と利用量を関連付ける。Tool 呼出し回数上限は Agent 定義版の `max_tool_calls` で強制し、正本は定義版 v2（engineer 5 回）。定義版 v1 の 3 回は旧値で履歴として扱う（#68 表記統一） |
| AT27 | 開発/業務フロー評価 | UC01/02の正常・拒否・期限切れ・版変更・結果不明・復旧を検証し、要件/成果物版/入力/期待値/証跡/人間判断を保存 |
| AT28 | Human Approval Governance | AI自己承認、actorId偽装、無権限／別Project、stale／expired／consumed、actionDigest／引数／版変更、Channel側だけのApproveを拒否し、副作用成立0件 |
| AT29 | Standard UI Independence | Optional IntegrationなしでStandard UI／APIからUC01／UC02を実行し、API直呼びにも同一Governanceを適用 |
| AT30 | Optional Integration Isolation | Integration停止・削除でCore状態を失わず、ChannelからRuntime／Toolへの直接経路が存在しない |
| AT31 | Channel-equivalent Governance／Identity | UI、API、Integrationで同一Policyを適用し、Channel固有Approval／Role／actorIdによる権限昇格を拒否 |
| AT32 | Cost／Lifecycle Independence | IntegrationのCredential／Subscription／LicenseなしでCore＋Local Runtimeが動作し、無効化／再有効化で状態とSafety Gateを維持 |
| AT33 | Product outcome／Traceability | UC01／UC02のOutcome、KPI、Guardrailを定義した母数・測定窓で算出し、対象要求から人間判断まで100%追跡できる |
| AT34 | Responsible AI Release Criteria | intended use、Stakeholder、Failure mode、Human oversight、評価方法、既知制約、Release Criteriaをレビューし、未達時のMitigation／No-Goを記録 |
| AT35 | 環境構築の再現性と適用ゲート | **5条件を個別に判定し部分合格は認めない**。条件ごとに合否を証跡へ残す。**「未検証」とした副項目は合否判定から除外し、それを理由に本試験全体を不合格としない**（判定対象の副項目がすべて合格なら本試験は合格）。(1) 同一のIaCを対象環境へ再適用し、差分が0件または人間が承認した例外一覧と完全一致することを差分出力と実リソース一覧で示す（NFR06-IaC-01）。(2) 計画外の手動変更を定期検査で検出し、是正または例外承認へ処理した記録を示す（NFR06-IaC-01）。**定期検査の頻度は #155 の技術選定で確定するため、確定するの間は本条件を「未検証」として扱い保留理由を記録する**。(3) 対象headの必須CIがskipでなく実行済みgreenであることを確認する（NFR06-IaC-02 (a)）。(4) 人間のデプロイ承認者の承認記録なしに本番環境へ適用できないことを示す（NFR06-IaC-02 (b)）。(5) 未信頼のpull requestにクラウド資格情報を渡さないことを示す（NFR06-IaC-02 (c)）。NFR06-IaC-01/02 |
| AT36 | 入口の非公開性（Q04） | 許可集合の確定は#156で、**確定するの間は集合の属否を問う部分を「未検証」として扱い、インターネットからの到達拒否と入口保護機構の迂回拒否のみを判定する**。確定後は、人間が承認した許可集合（Q04の「社内単一組織限定・公開配置不可」を満たす範囲）外の利用者からエントリポイントへ到達しないこと、集合外のidentityによる到達を拒否することも判定対象になる。stagingで先行検証する。入口保護機構の具体構成は#156で人間が決定する。NFR01-IaC-01 |
| AT37 | 秘密情報の不在と参照境界 | 環境別ストアと用途別identityの許可外取得を拒否する。IaC・build・ログ・証跡・runbookに秘密値がないことを検査する。NFR01-IaC-02 |
| AT38 | 停止・復旧 | worker停止、複数instanceによる重複起動、障害復旧を模擬providerで検証し、停止要求中の外部通信・副作用の不在を含む（NFR06-IaC-03）。バックアップ・リストアとmigration復旧演習を**結果基準**（対象状態までの復旧、整合性検査の成功、runbookとの一致、失われるデータ範囲の証跡化）で判定する。失われるデータ範囲の**許容喪失範囲は人間が承認するまで「未検証」として扱い、残る副項目で合否を判定する**。人間が承認したRTO／RPOが確定していれば数値も照合し、未確定なら数値照合を「未検証」として保留理由を記録する。同一IaCによる環境再構築の合否条件は**NFR03-IaC-01 (d)**に従う。NFR03-IaC-01／NFR06-IaC-03 |

単体テストだけで完了にしない。排他・部分ユニーク制約・トランザクションはPostgreSQLの統合テストで、ユーザー操作はE2Eで検証する。外部契約テストは認証情報がある場合だけ明示的に実行し、未実行はskip理由を残す。

## 16. 参考資料と再確認先

参照基準日：R1〜R16は2026-10-03の先行調査。R17〜R19は2026-10-19の計画作成時に公開記述を照合した。R20〜R26は2026-11-27にMicrosoftの公開ガイダンスを照合した。R27〜R34は2026-12-18にIaCによる環境構築の公式ドキュメントを照合した。接続実装直前に現行仕様を再確認する。本文の設計案と公式機能を区別し、契約・ライセンス・API世代は対象環境で検証する。R27〜R34は**特定プロダクトの採用を要求しない参照**であり、技術選定はCTO承認事項（Issue #155）。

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

- ［R20］Microsoft Learn, Align technical strategy with business requirements： https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-business-requirements
- ［R21］Microsoft Learn, Requirements Management for Agile Teams in Azure DevOps： https://learn.microsoft.com/en-us/azure/devops/cross-service/manage-requirements?view=azure-devops
- ［R22］Microsoft Learn, Agile workflow in Azure Boards： https://learn.microsoft.com/en-us/azure/devops/boards/work-items/guidance/agile-process-workflow?view=azure-devops
- ［R23］Microsoft Learn, Build for business needs： https://learn.microsoft.com/en-us/azure/architecture/guide/design-principles/build-for-business
- ［R24］Microsoft Azure Well-Architected Framework： https://learn.microsoft.com/en-us/azure/well-architected/
- ［R25］Microsoft Learn, Architecture strategies for defining reliability targets： https://learn.microsoft.com/en-us/azure/well-architected/reliability/metrics
- ［R26］Microsoft, Responsible AI Standard v2 General Requirements： https://download.microsoft.com/download/40ddfca2-a33a-4d51-9ea9-d3c4137e988e/Microsoft-Responsible-AI-Standard-v2-General-Requirements-3.pdf
- ［R27］Microsoft Learn, Comparing Terraform and Bicep： https://learn.microsoft.com/en-us/azure/developer/terraform/get-started/comparing-terraform-and-bicep
- ［R28］Microsoft Learn, Bicep secret values（シークレットの扱いと制約）： https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/scenarios-secrets
- ［R29］Microsoft Learn, Bicep validation and deployment gates： https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/validation-deployment-gates
- ［R30］Microsoft Learn, Azure Front Door private link（非公開になる範囲）： https://learn.microsoft.com/en-us/azure/frontdoor/private-link
- ［R31］Microsoft Learn, Application Gateway deployment tiers： https://learn.microsoft.com/en-us/azure/application-gateway/deployment-tier
- ［R32］Microsoft Learn, Container Apps ingress（external／internal の区別）： https://learn.microsoft.com/en-us/azure/container-apps/ingress-overview
- ［R33］Microsoft Learn, Create budgets（予算通知と消費停止の関係）： https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/tutorial-acm-create-budgets
- ［R34］Microsoft Learn, Azure Database for PostgreSQL private link のネットワーク概念： https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private-link


### 16.1 v1.3主な変更

- 顧客課題、対象利用者、Jobs to be Done、価値仮説を追加。
- Output中心の記述をOutcome／KPI／Guardrailへ接続し、BaselineとTargetの承認方法を明確化。
- 要件階層、MoSCoW相当の優先順位、Definition of Ready／Done、Release Gateを追加。
- Microsoft Responsible AI Standardの考え方を反映し、Impact Assessment、Human oversight、Release Criteriaを追加。
- HR13 Human Approval GovernanceとHR14 UI／Channel Independenceを正本要件として統合。
- Standard UI／Optional Integration／Governance Plane／Runtime Adapter／Agent Runtimeの責任境界を明文化。
- DR-CMR-01を追加し、CMRはStandard UIとして不採用、Optional Integration候補としてのみ再評価可能とした。
- AT28〜AT34を追加し、Human Approval、Channel独立性、Cost independence、Product outcome、Responsible AIを検証可能にした。

### 16.2 v1.4主な変更（2026-12-18・IaCによる環境構築の要件化）

依頼者の指示（2026-12-18 11:21 JST）により、「本番／ステージング環境をIaCで構築する」要件を追加した。**要件の承認・技術選定・実環境構築は含まない。**

- §1.6に「NFR-IaC による環境構築の要件」を新設し、NFR01-IaC-01／02、NFR03-IaC-01、NFR05-IaC-01、NFR06-IaC-01〜03を追加した（新規NFR08は立てず、既存NFRの責任境界を保つ）。
- NFR01／NFR03／NFR06の行にIaC受入条件への参照（G4 前提・MVP 対象外の旨を含む）と対応 AT の列挙を追加した。NFR05の行は参照の追加のみで、AT列挙は変更していない（NFR05-IaC-01の対応ATは未充足で、AT39相当の新設は人間の判断事項・#154）。**既存の分類・Must 区分・責任主体・既存の受入条件の妥当性は変更していない**。
- AT35〜AT38を追加し、再現性と適用ゲート、入口の非公開性、秘密情報の不在と参照境界、停止・復旧を検証可能にした。
- §1.8のQ04に、公開配置不可を環境構築へ適用する旨と、Front Door案との不整合を補足した（Q04の解消記録は変更しない）。
- §1.9に、DR-IAC-01〜08の記録先（集約Issue #154）を明記した。
- §16にR27〜R34（IaC・Azure環境構築の公式ドキュメント）を追加した。
- 未確定のまま残す事項：クラウド採用とIaCツール（CTO承認・#155）、入口構成（人間承認・#156）、SLO／RTO／RPO／環境（インフラ）費用の閾値（Q05の記録はProduct Managerへの一任であり、人間が承認した確定値は現時点で存在しない）。
- 本版は**未承認の提案**であるため、`docs/development-guidelines.md` と `docs/development-phase-gates.md` の「対応版」欄（いずれも文書版 1.3 を指す）は要件ベースラインの承認後に追随する。ゲート管理書は CTO 承認事項であり本版では変更していない。

---

**着手指示：R0で要件を整理・承認し、M1の未検証事項を解消する。汎用ハーネスの初期runtimeは能力と安全性から選び、既存モックを作り直さない。文書改訂だけを根拠に実接続・課金・本番公開を行わない。**
