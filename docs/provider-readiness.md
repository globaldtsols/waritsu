# Provider Readiness

| Provider | Mode | 能力 | 状態 |
|---|---|---|---|
| MockAdapter | mock | seed状態、質問/判断受付、Task開始、状態観測、モック終了根拠 | 実装済み。ローカル専用 |
| GitHub Copilot SDK | disabled | 未確認 | SDK版・セッション範囲・子エージェント抑制をPoCで確認するまで無効 |
| Devin | disabled | 未確認 | 公式API/ライセンス/承認・子セッション制御の契約試験前は無効 |
| Microsoft Foundry | disabled | 未確認 | API世代、承認フロー、長時間処理条件をPoCで確認するまで無効 |
| Microsoft 365 Copilot | disabled | 未確認 | Chat API preview、委任認証、ライセンスの判断前は無効 |
| Copilot Studio | disabled | 未確認 | 実行形態・認証条件の確認前は無効 |
| Genspark | manual | 手動返信案の保存・コピー記録・反映自己申告 | slot 5のデモ枠。API送信なし。自己申告は外部未確認と表示 |

公式SDKのメソッド名・能力・接続成功を推測していない。実接続、credential、外部課金、ネットワーク副作用は未実施。
