# 開発進捗（インデックス）

更新日：2026-11-26。このファイルは**現在地と履歴インデックスのみ**。日付入りの詳細記録は書かない（散乱防止）。

## 記録の書き分けルール（正本）

| 内容 | 書き込み先 |
|---|---|
| 要件・受入条件の変更 | [copilot-dashboard-development.md](copilot-dashboard-development.md)（唯一の要件正本）のみ |
| 現在地サマリ・フェーズ状況 | このファイル「現在地」節を更新 |
| 日付入りの作業・検証記録 | [docs/progress/YYYY-MM.md](progress/) へ**追記**（過去条目は改変しない） |
| フェーズ分割・依存関係 | [development-phases.md](development-phases.md)（2026-11-26 CTO承認済み、承認記録: PR #18 スレッド） |
| 人間判断待ちの仮定 | [provisional-decisions.md](provisional-decisions.md) の P## 行 |
| 確定した公式技術判断 | [decisions.md](decisions.md) へ日付付きで追記 |
| 残課題・バグ | GitHub Issue のみ（ドキュメントへ二重管理しない。ここ・progress へは番号参照のみ書く） |
| PRの検証結果明細 | PR本文/コメント。progress へはコミット・PR番号・結果の要約のみ |

## 現在地（2026-11-26）

- フェーズ: **PH4完了（#5の人間検収のみ PH5 ゲートで残置）**（PR #6 マージ済み）。次は **PH5（R0要件ベースライン承認）** が最上位ゲート、**PH6（CI・技術負債）** は並行着手可。→ [フェーズ計画](development-phases.md)
- `main` HEAD: マージコミット `ea54edf`（PR #6：Issue #5/#4 後続対応＋QA-1〜4 対応、QA APPROVE・CTO承認済み）。
- 直近の検証（2026-11-26・macOS環境・専用DB）: typecheck／`npm test` 17件／integration／workflow／interaction／events／e2e 6件（chrome channel）／build すべて合格。詳細は [progress/2026-11.md](progress/2026-11.md)。
- 未クローズの主要論点: R0承認（Q01〜Q05、トラッキング Issue #17。Issue #4 は reviewer枠・P09方針で Q02/Q04 の人間判断待ちのため OPEN）、Issue #5（実装マージ済み・人間検収待ち）、Issue #7〜#17。

## 残課題の所在

詳細は GitHub Issue 正本。現状 OPEN: **#4**, **#5**, **#7〜#17**。

| Issue | 内容（要約） | 担当フェーズ |
|---|---|---|
| #4 | 検証Task（reviewer）をmanual枠で実行する経路と枠割当方針（P09）の確定（Q02/Q04依存） | PH5 |
| #5 | 企画・要件画面で送信に失敗したとき、未保存の入力を残す（PR #6 で実装マージ済み・人間検収待ち） | PH4（検収は PH5 ゲートで実施） |
| #7 | CIワークフローによる自動テスト実行の追加 | PH6 |
| #8 | AT13 子エージェント検知・隔離 | PH9 |
| #9 | モーダルクローズ時の草稿保持 | PH6 |
| #10 | SSEクライアント側のLast-Event-ID差分復元（AT10） | PH6 |
| #11 | ワーカー強制停止の障害注入 | PH7 |
| #12 | 使用量台帳と時間・費用上限 | PH8 |
| #13 | `src/domain/slot-policy.ts` 統合/削除 | PH6 |
| #14 | 残routesの例外→HTTP変換統一 | PH6 |
| #15 | 409原因文言の分離・reload誘導是正 | PH6 |
| #16 | 23505マッピング粒度・サーバ側ログ | PH6 |
| #17 | R0 要件ベースライン承認のトラッキング（Q01〜Q05） | PH5 |

## 実装着手前のゲート

M2前にM1のE2E合格とレビューを記録する（Q06）。M2-H前にR0承認とM2基盤、M3前にM2-Hと実認証/隔離の準備を完了する。M3では選定runtime1つの承認済み範囲だけを検証し、未確認能力はdisabledを維持する。目標仕様のチェックリストを実装実績へ転記しない。（現行のゲート体系はフェーズ計画の PH 番号が正本）

## 履歴インデックス

- [progress/2026-10.md](progress/2026-10.md) — M0、M1、既存実装検証（履歴）、R0文書改訂、M2/M2-H仮実装（2026-10）
- [progress/2026-11.md](progress/2026-11.md) — Issue #5/#4 後続対応、PR #6 QAレビュー4往復とCTO承認・マージ（`ea54edf`）、Issue #15/#16 登録（2026-11-26）
