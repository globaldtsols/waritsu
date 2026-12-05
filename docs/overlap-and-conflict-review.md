# 責任重複・矛盾レビュー v1.0.0

## 結論

10スキルの主成果物を分離し、重複領域には明示的な判断基準を設定した。重大な矛盾は残していない。

## 境界判断

| 境界 | 主担当の判断基準 | 他方の役割 |
|---|---|---|
| product-manager / requirements-engineer | 顧客価値・優先順位はproduct-manager、依頼者要求の明確化・文書化はrequirements-engineer | 相互レビュー |
| requirements-engineer / software-architect | 「何を・なぜ・どの条件で」はrequirements-engineer、「どの構造で満たすか」はsoftware-architect | 要求解釈を共同確認 |
| software-architect / software-engineer | システム全体の構造・責任境界はsoftware-architect、コンポーネントの詳細実装はsoftware-engineer | 設計適合をレビュー |
| software-architect / principal-software-engineer | 基本設計の作成責任はsoftware-architect、実装難所・コード品質の技術指導はprincipal-software-engineer | 高リスク案を共同検証 |
| cto / software-architect | 組織・製品群の技術戦略とガバナンスはcto、個別システムの基本設計はsoftware-architect | 標準例外をctoへ上げる |
| cto / principal-software-engineer | 投資・標準・長期リスクはcto、実装レベルの卓越性と技術的負債はprincipal-software-engineer | 現場証拠を戦略判断へ提供 |
| project-manager / pmo | 個別プロジェクトの遂行はproject-manager、横断標準・比較・統制はpmo | 例外と改善を双方向共有 |
| qa-engineer / software-engineer | 独立した品質評価はqa-engineer、単体テストと修正実装はsoftware-engineer | 証跡と再現条件を共有 |
| escalation-engineer / software-engineer | 障害の切り分け・緩和・rcaはescalation-engineer、恒久修正の実装はsoftware-engineer | 修正要件と回帰試験を引き継ぐ |

## 共通の衝突解決ルール

1. 成果物の作成責任を持つスキルを主担当にする。
2. 要求の変更は開発依頼者へ戻す。
3. 技術戦略・標準例外はctoへ、基本設計はsoftware-architectへ、実装詳細はsoftware-engineerまたはprincipal-software-engineerへ分ける。
4. 品質評価とリリースの事業判断を分ける。
5. 個別プロジェクト運営と横断統制を分ける。
6. 重大障害の分析と恒久修正の実装を分ける。
7. 最終承認は指定された人間または権限者に残す。

## 検証した代表シナリオ

- 新機能: product-manager → requirements-engineer → software-architect → software-engineer → qa-engineer → project-manager
- 高難度実装: software-engineer → principal-software-engineer、必要に応じてsoftware-architectまたはcto
- 重大障害: escalation-engineer → principal-software-engineer / software-architect → software-engineer → qa-engineer
- 組織横断変更: project-manager → pmo、技術標準に影響する場合はcto

各矢印は承認の移譲ではなく、成果物と未解決事項の引継ぎを表す。
