# 10専門スキル 役割分担表 v1.0.1

## 記号

- **a**: 作成・実行の主責任
- **r**: 主要レビュー・助言
- **c**: 必要時に協議
- **-**: 原則として担当外

## 略称

| 略称 | スキル |
|---|---|
| pdm | product-manager |
| re | requirements-engineer |
| sa | software-architect |
| se | software-engineer |
| pse | principal-software-engineer |
| qa | qa-engineer |
| cto | cto |
| pjm | project-manager |
| pmo | pmo |
| ee | escalation-engineer |

| 活動 | pdm | re | sa | se | pse | qa | cto | pjm | pmo | ee |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 製品ビジョン・優先順位 | a | c | c | - | c | c | r | c | c | - |
| 要求定義・受入条件 | r | a | r | c | c | r | c | c | c | c |
| 基本設計・アーキテクチャ | c | r | a | r | r | r | r | c | - | c |
| 詳細設計・実装・単体テスト | - | c | r | a | r | c | c | c | - | c |
| 高度な実装課題・コード品質 | - | c | r | r | a | r | c | - | - | r |
| テスト戦略・品質評価 | c | r | r | r | r | a | c | c | c | c |
| 技術戦略・投資・標準例外 | r | c | r | c | r | c | a | c | r | c |
| プロジェクト計画・進捗・RAID | c | c | c | c | c | r | c | a | r | c |
| 管理標準・横断ガバナンス | c | c | c | - | - | c | r | r | a | - |
| 重大障害の切り分け・RCA | - | c | r | r | r | r | c | c | - | a |

## 主要成果物の作成責任

| 成果物 | 主担当 | 主要レビュー・入力 |
|---|---|---|
| 製品ビジョン、機会評価、ロードマップ案 | product-manager | cto、project-manager |
| 要求定義書、受入条件、トレーサビリティ | requirements-engineer | product-manager、software-architect、qa-engineer |
| 基本設計書、adr、非機能設計 | software-architect | cto、principal-software-engineer、requirements-engineer |
| 詳細設計、コード、単体テスト | software-engineer | principal-software-engineer、software-architect、qa-engineer |
| 高度な技術分析、コードレビュー | principal-software-engineer | software-architect、software-engineer |
| テスト計画、品質評価、不具合報告 | qa-engineer | requirements-engineer、software-architect、software-engineer |
| 技術戦略、技術投資、標準例外判断案 | cto | product-manager、software-architect、principal-software-engineer |
| プロジェクト計画、進捗報告、raid | project-manager | 全専門担当、pmo |
| 管理標準、ポートフォリオ報告、変更統制 | pmo | project-manager、cto |
| 障害分析、緩和策、rca、引継ぎ | escalation-engineer | principal-software-engineer、software-architect、qa-engineer |

要求の決定・変更は開発依頼者、正式な承認は指定された人間または権限者が行う。
