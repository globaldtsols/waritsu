# Provider Readiness

更新日：2026-10-19。要件の正本は[要件・開発指示書](copilot-dashboard-development.md)。以下は接続の実装状態であり、公式資料の機能説明やライセンス保有を接続成功と同一視しない。初期runtimeはQ02で選定し、全提供元への同時接続はMVPに含めない。

| Provider | Mode | 能力 | 状態 |
|---|---|---|---|
| MockAdapter | mock | seed状態、質問/判断受付、Task開始、状態観測、モック終了根拠 | 実装済み。ローカル専用 |
| GitHub Copilot SDK | disabled | 未確認 | SDK版・セッション範囲・子エージェント抑制をPoCで確認するまで無効 |
| Devin | disabled | 未確認 | 公式API/ライセンス/承認・子セッション制御の契約試験前は無効 |
| Microsoft Foundry | disabled | 未確認 | API世代、承認フロー、長時間処理条件をPoCで確認するまで無効 |
| Microsoft 365 Copilot | disabled | 未確認 | Chat API preview、委任認証、ライセンスの判断前は無効 |
| Copilot Studio | disabled | 接続能力は未確認 | 環境・ライセンス利用可能との利用者申告あり。対象機能/APIの利用権・認証・外部制御・子AI抑制は未検証 |
| Genspark | manual | 手動返信案の保存・コピー記録・反映自己申告 | slot 5のデモ枠。API送信なし。自己申告は外部未確認と表示 |

公式SDKのメソッド名・能力・接続成功を推測していない。実接続、credential、外部課金、ネットワーク副作用は未実施。

## 実行基盤の比較と採用条件

| 方式 | 比較対象 | 確認する責任とリスク | 現在の判断 |
|---|---|---|---|
| SDK/runtime再利用 | GitHub Copilot SDK等。特定SDKの採用は未決 | モデル/Tool反復、永続化、中断、sandbox、承認フックをどこまで再利用できるか。SDK版・認証・子AI抑制が必要 | 要件適合性を比較する候補。実装なし |
| ホスト型runtime接続 | Copilot Studio、Foundry等。能力別に比較 | agentstack外で走るTool/子AIにも承認・枠・予算を強制できるか。状態・外部ID・終了証拠・照合APIが必要 | 接続契約未検証。実装なし |

StudioのGitHub Copilot harnessとGitHub Copilotサービス/SDKを同一視しない。Studioの作成UIでTools/Skills/Memoryが使えることは、agentstackから同じ操作をAPI経由で制御できる証拠ではない。停止不能・承認迂回・子AI抑制不能を通常メッセージ送信で代替しない。

## 能力証拠と契約試験

能力は`read_state`、`detect_question`、`send_instruction`、`answer_question`、`permission_decision`、`budget_limit`、`cancel`、`resume`、`child_suppression`を独立評価する。ハーネス用途では定義版の固定、Tool入出力/承認、コード・通信隔離、使用量、成果物、状態照合も評価する。実接続候補はいずれも現時点では`unverified`である。

- `supported`：採用版・環境で契約試験に合格し、仕様根拠と観測証拠がある。
- `conditional`：合格した能力に明示的な前提があり、前提をサーバー側で判定できる。不成立なら無効。
- `unverified`：資料または対象環境の試験が不足。呼び出しを無効にする。
- `unsupported`：非対応の根拠がある。未確認を非対応と断定しない。

候補を絞った後、能力ごとに次のレコードを作成する。空欄の能力を有効化してはならない。

| 記録項目 | 必要な内容 |
|---|---|
| 対象と責任 | Provider/runtime、接続先識別子（非秘密）、能力、HR/NFR/ATとの対応、調査/試験担当者 |
| 仕様根拠 | 公式URL、参照日、API世代、SDK固定版、GA/previewと許容判断 |
| 利用条件 | 認証方式・必要権限、機能別ライセンス、テナント/DLP条件、sandboxとデータ送出先 |
| 試験計画 | 入力、期待観測、拒否/期限切れ/停止/再起動/結果不明、子AI抑制の仕様根拠と強制設定 |
| 実行許可 | 人間の許可範囲、最大費用・時間、使用データ、実施環境、終了/後片付け条件 |
| 試験結果 | 実施日、実測、外部受理/処理/終了証跡、制約、状態とその条件、再検証契機 |

初期runtimeの採用判断は業務適合、安全制御、費用、運用負荷の比較後に人間が行う。実接続有効化はM3合格後。少数試験で子AIが出なかっただけでは抑制保証とせず、API/SDK更新・権限変更で能力を再検証する。

## 公開情報の確認記録

計画作成時の2026-10-19に次を照合した。2026-10-19の文書改訂では再取得・テナント試験は行っていない。

- [Harnesses in Copilot Studio](https://learn.microsoft.com/en-us/microsoft-copilot-studio/harnesses-overview)：harnessはモデル呼出しとツール実行を調整するruntime。StudioのGitHub Copilot harnessはGitHub Copilotサービスそのものではない。
- [Create a new agent](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/build-new-agent)：Instructions/Knowledge/Tools/Skills/Model/Memory/Connected agentsと試験・公開・監視。構築・試験・評価でもCopilot Creditsが発生しうる。
- [Agent BuilderとCopilot Studioの比較](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/copilot-studio-experience)：用途・公開範囲・ガバナンスの違い。Agent Builderを汎用実行基盤の代替と決めない。
