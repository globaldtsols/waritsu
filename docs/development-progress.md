# agentstack 開発進捗書（フェーズごと）

更新日：2026-12-03。このファイルは**現在地・残課題・フェーズ別の進捗記録**を集約した正本。2026-11-26 の四文書体系再編で旧 progress/2026-10.md・progress/2026-11.md の全記録をフェーズ別アーカイブとして**逐語で**移設した（リンク先のみ更新、本文は不改変）。過去条目は追記のみで改変しない。

## サマリー（2026-12-03）

全体: **PH1〜PH7 完了。PH8・PH9 は実装・検証完了だが完了扱い保留。PH10 進行中（阻塞Issue #40）で入口条件未充足のため準備作業のみ先行**。Release Gate は G0・G1 合格（但し書きあり）、**G2 通過判定 PO・CEO 承認待ち**、G3 進行中、G4 未着手。

> 読み方注記: 「阻塞」「保留」は**通過に人間判定（承認・検収）が必要**という意味であり、開発停止を意味しない。状態語は[開発指示書](development-instructions.md)の「フェーズ一覧」「Release Gate 対応」表（正本）に追随。一次データ（HEAD SHA・CI run）は「現在地」節に置く。日付・時刻は UTC 基準（Z 付きはリテラル）で、日付を跨ぎ得るものは JST 併記、時刻を伴わない日付は JST 基準。

### フェーズ状態

| PH | 状態 | Showstopper（阻塞要因） |
|---|---|---|
| PH1〜PH3 | 完了（PH3 は仮実装扱い） | — |
| PH4 | 完了（#5 人間検収合格） | — |
| PH5 | 完了（G0 合格・但し書き／G1 合格） | 但し書きの Must 全件レビュー＝#63 |
| PH6 | 完了（CI 側 Chromium 検証済み） | E2E flake＝#54（阻塞ではない） |
| PH7 | 完了（#11 クローズ） | 実 runtime 相当は #36 が 2026-12-03 クローズ（設計承認・Tier0 反映済み）。実環境適用は #40 で継続 |
| PH8 | 実装・検証完了。**完了扱い保留** | P13 は 2026-11-30 PO 承認済み。承認値の実装 #68 は同日実装部反映済み（マトリクス表化・Tool 呼出し 5）。残阻塞＝2026-12-11 稼働条件実測の結果確認のみ |
| PH9 | 実装・検証完了（モック契約レベル）。**完了扱い保留** | 選定 runtime 契約試験実行中（#40） |
| PH10 | **進行中**（阻塞Issue #40） | #40（実環境実施・人間承認）。入口条件未充足 |

### Release Gate 状態

| Gate | 状態 | Showstopper |
|---|---|---|
| G0 | **合格**（2026-11-27。但し書き: Must 全件レビュー未実施） | #63 |
| G1 | **合格**（2026-11-27。残論点は Issue 管理） | #36（2026-12-03 クローズ。Gate 通過自体は阻塞しない） |
| G2 | **通過判定 PO・CEO 承認待ち** | 保留項＝#61（解消済み・PR #79 で 2026-12-02 マージ）、#62（AT29 正式受け入れスクリプトは 2026-12-03 マージ済み＝PR #82・CI 常時検証に組み込み GREEN。配置は CTO レビューゲート（エージェント）通過＝指摘ゼロだが、配置の CTO・PO 人間承認は未了で G2 総合判定に付す。モックレベル（部分成立）の記録は PO が 2026-12-03 受理・Issue クローズ）、AT30〜AT32（未出現）。#61／#62 の保留項からの解除可否は G2 総合判定の承認に含まれる（正本は指示書 G2 行） |
| G3 | **進行中** | #40（実環境実施・人間ゲート）。#36 は 2026-12-03 クローズ（設計の意思決定者承認完了・DR-LEASE-01 付与・U1〜U3（B/A/A）確認完了・Tier0 は PR #82 で反映済み）。残技術事項＝Tier1〜2 実装と実環境適用（#40 と連係） |
| G4 | 未着手 | PH10 出口以降 |

### Showstopper 一覧（人間判定が必要）

- **#40**: PH10/M3 実ランタイムゲート（G3 出口項目の実環境実施・人間承認待ち。PH9 保留の解消条件）。2026-12-01: エンジニアリング側準備完了——live runtime driver・障害／drill ハーネス・runbook §6・スキルescalation-engineer-review を実装し fake バックエンドでのリハーサル全項目 green（第17弾）。PR #74 を作成し CTO 3 ラウンド／エスカレーションエンジニア 2 ラウンドのレビューゲートを指摘ゼロで通過、CI green。PO 承認により 2026-12-01 に squash マージ済み（PR #74）。実環境実施（本番エンドポイント＋人間証人＋PO 承認）は引き続き人間承認待ち。2026-12-03: PO が方針承認（Issue #40 の承認記録コメント 04:17:24Z に転記）。認証情報・エンドポイント設定、実環境実施の日程・立会い手配、残存リスクの CEO 承認、M2-H ゲート充足確認（R0 承認状況の最終確認。2026-11-28 の充足承認は据え置きで、#40 の承認記録 2026-12-03 が最終確認を継続事項に明記）は人間ゲートのまま。U1〜U3 のユーザー確認は完了（B/A/A 確定。Issue #36 の承認記録コメント 2026-12-03T08:20:09Z に転記）。第21弾設計書 §11 の該当入口条件は充足
- ~~**#36**: 実行レベル lease／fencing 設計書が完成し CTO レビューゲート 3 ラウンドで指摘ゼロ APPROVE（第21弾 `docs/ph9-execution-lease-fencing-design.md`。PR #78 で main マージ済み。中身は**PO エージェントの模擬協議であり、Issue #36 出口条件の設計の意思決定者承認は未了。DR 番号未付与**）~~ **解消（2026-12-03・履歴へ）**: 設計の意思決定者承認完了（PO。Issue #36 の承認記録コメント 04:17:24Z に転記。design.md §7 の当該項に **DR-LEASE-01** 付与。U1〜U3 は PO 推奨 B/A/A を暫定追随適用→確認完了（B/A/A 確定。承認記録コメント 08:20:09Z））。Tier0 実装（第23弾）は PR #82 でマージ済み。Issue #36 は 2026-12-03T04:24:14Z クローズ。残る Tier1〜2 実装と実環境適用は #40 と連係の実装継続事項であり、独立の人間判定 Showstopper は解消
- ~~**#62**: G2 通過判定の保留項（配置は指示書の提案＝CTO・PO 承認待ち）＋AT30〜AT32。AT29 正式受け入れスクリプト（`npm run test:acceptance`）はブランチ実装済み（第23弾。CTO・QA・エスカレーションエンジニアのレビューゲート指摘ゼロ通過・PR 作成待ち）。~~ **解消（2026-12-03・履歴へ）**: スクリプトは PR #82 でマージ・CI 常時検証に組み込み（配置は CTO レビューゲート（エージェント）通過＝指摘ゼロ。配置の CTO・PO 人間承認は未了で G2 総合判定に付す）。モックレベル（部分成立）の受け入れ記録は PO が受理（Issue #62 の承認記録コメント 04:17:24Z）。Issue #62 は 2026-12-03T04:24:17Z クローズ。G2 通過判定の保留項＝#61／#62（解消済み・解除可否は G2 総合判定に付す）と AT30〜AT32（未出現）（上表）。#61 は 2026-12-02 実装・クローズ済み（PR #79・squash `76bc3fc`。G2 保留項からの解除可否は G2 総合判定（PO・CEO 承認待ち）に含まれる）
- **P13**: 判断値は 2026-11-30 に PO 承認済み（design.md §7 同日項）、承認値の実装（#68）の実装部は同日反映済み。残阻塞＝2026-12-11 稼働条件実測の結果確認のみ（通過をもって PH8 完了扱い保留解消）。#69（費用面）は後続で解消条件外
- **#48**: IdP グループ→ロール→LLM 利用許可マッピング（PH10 入口条件）
- **#63**: Must 全件の受入条件・検証方法レビューと人間承認（G0 但し書き）

## 記録の書き分けルール（正本・2026-11-26 四文書体系で改訂）

| 内容 | 書き込み先 |
|---|---|
| 要件・受入条件の変更 | [requirements.md](requirements.md)（唯一の要件正本）のみ |
| 技術構成・内部API・運用・公式技術判断 | [design.md](design.md)（技術判断は同書「技術判断記録」節へ日付付きで追記。人間判断待ちの仮定は同書「仮実装・判断待ち」の P## 行） |
| フェーズ分割・入口・出口ゲート | [development-instructions.md](development-instructions.md)（CTO承認制。承認なしにゲート条件を変えない） |
| 現在地サマリ・残課題の状況 | このファイル「現在地」節を更新 |
| 日付入りの作業・検証記録 | このファイルの該当 PH 節へ**追記**（過去条目は改変しない） |
| 残課題・バグ | GitHub Issue のみ（ドキュメントへ二重管理しない。ここへは番号参照のみ書く） |
| PRの検証結果明細 | PR本文/コメント。このファイルへはコミット・PR番号・結果の要約のみ |

## 現在地（2026-12-03）

- フェーズ: **PH1〜PH7 完了**、**PH8／PH9 は実装・検証完了だが完了扱い保留**（PH8＝P13 は 2026-11-30 PO 承認済みで承認値の実装 #68 は同日実装部反映済み、2026-12-11 稼働条件実測が未了、PH9＝選定 runtime 契約試験実行中＝#40）。**PH10（M3 実ランタイムゲート）進行中（阻塞Issue #40）で入口条件未充足のため準備作業のみ先行**。#40 について 2026-12-03 に PO が方針承認（Issue #40 の承認記録コメントに転記）。実環境実施には認証情報・エンドポイント設定、日程・人間立会いの手配、残存リスクの CEO 承認が引き続き必要。IdP 連携（#48）までの過渡措置として管理者アカウント限定ログインを実装済み（第9弾）。→ [フェーズ計画](development-instructions.md)
- ブランチ: `main` HEAD: squash コミット `f6124349`（PR #82 = 第23弾 = Issue #62 AT29 正式受け入れスクリプト＋Issue #36 Tier0 lease／fencing 実装＋CI レース修正、2026-12-03T04:22:59Z マージ。その直前に squash `50eba7f5` = PR #80 = docs: 第22弾マージ記録と現在地追随、2026-12-02T09:08:25Z マージ。さらにその前に squash `76bc3fc` = PR #79＝第22弾＝Issue #61 HR13 承認取り消し（revoked）実装、2026-12-02T07:36:38Z マージ。さらにその前に squash `69d780e`＝PR #78（第21弾＝Issue #36 実行レベル lease／fencing 設計書）が 2026-12-01T05:43:31Z、さらにその前に squash `646ccbe`＝PR #77（第20弾＝PR #75/#76 マージ記録の追記と現在地追随）が 2026-12-01T02:40:18Z。マージ順序は #77→#78→#79→#80→#82、#76 以前は各弾のマージ記録に記載）。直近のマージ済み PR（マージ 2026-11-27〜12-03 のうち #52〜#82。欠番 #54/#59/#61/#62/#63/#68/#69/#81 は Issue、#55 は削除済みで該当なし）: #52/#53/#56/#57/#58/#60/#64/#65/#66/#67/#70/#71/#72/#73/#74/#75/#76/#77/#78/#79/#80/#82（2026-12-03T04:23Z 時点でマージ済み PR の専有 remote ブランチは削除済み。本記録 PR ブランチはそれ以降に push される）。
- 直近の検証（2026-12-03・GitHub Actions）: `origin/main` HEAD `f6124349`（PR #82 = 第23弾。typecheck／unit／integration／build／e2e Chromium の単一ジョブ。AT29 受け入れ `npm run test:acceptance` が常時検証に組み込まれた）はマージ後 push run `47034838688` GREEN（2026-12-03T04:26:10Z 完了）。PR #82 自体のチェック run `47027370902` GREEN（チェック通過後にマージ）。その前 HEAD `50eba7f5`（PR #80 = docs 追随）はマージ後 push run `46847997051` GREEN（2026-12-02T09:11:33Z 完了）。機能変更を伴う直近の完全検証＋本番モード実機 10 項目は第9弾に記録。
- 未クローズの主要論点: **#40**（PH10 実ランタイムゲート。2026-12-03 に PO が方針承認（Issue #40 の承認記録コメントに転記）。実環境実施には認証情報・エンドポイント設定、日程・人間立会いの手配、残存リスクの CEO 承認、M2-H ゲート充足確認（R0 承認状況の最終確認）が引き続き必要）、**#48**（IdP グループ→ロール→LLM 利用許可マッピング）、**#54**（E2E flake）、**#63**（Must 全件の受入条件・検証方法レビューと人間承認）、**#68**（P13 承認値の実装: 稼働上限の環境×作業種別条件化・Tool 呼出し回数 5 は 2026-11-30 実装部反映済み＝PR #71 マージ。残は 2026-12-11 稼働条件実測）、**#69**（クラウド LLM 月次予算 既定 10万円/ワークスペース・集計窓 UTC 暦月・管理者設定画面）、**#81**（P12 承認期限の実装: `approval_ttl_minutes` 既定 240・DB 時計判定・FI-L09d。第21弾設計書 B6 に基づき 2026-12-02 起票・Relates to #36）。旧列挙の #36 は 2026-12-03 クローズ済み（設計の意思決定者承認完了＝DR-LEASE-01 付与、U1〜U3 は確認完了（B/A/A 確定）。Tier0 実装は PR #82 マージで反映。Tier1〜2 と実環境適用は #40 と連係。下表）、#62 は 2026-12-03 クローズ済み（AT29 スクリプトは PR #82 でマージ・CI 常時検証組み込み。モックレベルの記録は PO 受理。下表）、#61（HR13 revoked 実装・AT28 補完）は 2026-12-02 クローズ済み（実装 PR #79 マージ・下表）、#59（図の用語是正・graphviz 要否実測・目視確認）は 2026-11-29T15:33:01Z クローズ済み（PO 確認済み・下表）、#5/#17/#25/#8/#11/#12 は 2026-11-27 にクローズ済み（下表）。
- スキル（`.github/skills/`。新スキル作成時はここへ登録行を追加する）: **`cto-agent-review/SKILL.md`**（CTO/PMO レビューゲート手順、PR #57）、**`pr-workflow/SKILL.md`**（PR 作成〜マージ・ブランチ削除手順、PR #58）、**`pmo-progress-doc/SKILL.md`**（PMO による進捗書維持手順＝サマリー・整合・レビュー反復、PR #65＝2026-11-30 マージ済み）、**`qa-engineer-review/SKILL.md`**（QA テストレビューゲート手順＝ミューテーション検証標準化、PR #72＝2026-11-30 マージ済み。同 PR で cto-agent-review／pmo-progress-doc／pr-workflow を磨き込み）、**`escalation-engineer-review/SKILL.md`**（エスカレーションエンジニアによる本番障害想定レビューゲート＝障害再現性・フェンシング・データ整合・証跡十分性、PR #74＝2026-12-01 マージ済み）。


## 残課題の所在

詳細は GitHub Issue 正本。現状 OPEN: **#40**, **#48**, **#54**, **#63**, **#68**, **#69**, **#81**（2026-12-03 時点。#36 は 2026-12-03 クローズ済み（設計承認＝DR-LEASE-01 付与。Tier0 実装 PR #82 マージ）、#62 は 2026-12-03 クローズ済み（AT29 スクリプト PR #82 マージ・モックレベル記録 PO 受理）、#81 は 2026-12-02 に第21弾設計書 B6 に基づき起票、#68/#69 は 2026-11-30 の P13 承認に伴う新規起票、#61 は 2026-12-02 クローズ済み（実装 PR #79 マージ）、#59 は 2026-11-29 クローズ済み、#5/#8/#11/#12/#17/#25 は 2026-11-27 クローズ済み）。

| Issue | 内容（要約） | 担当フェーズ |
|---|---|---|
| #40 | PH10/M3 実ランタイムゲート: G3 出口項目の実環境実施（**2026-12-03 に PO が方針承認＝Issue コメントに記録**。実施の日程・人間立会いの手配と残存リスクの CEO 承認は人間ゲートとして継続。エンジニアリング側準備＝live driver・drill・runbook §6 は PR #74＝2026-12-01 マージ済みで手順書は整備済み（実施には本番エンドポイント設定・事前承認・人間立会いが必要）。lease／fencing の Tier1〜2 実装と実環境適用も本 Issue と連係。U1〜U3 のユーザー確認は完了（B/A/A 確定。第21弾設計書 §11）） | PH10（M3） |
| #48 | IdP グループ→ロール→LLM（provider）利用許可マッピングの設計 | PH10 |
| #54 | E2E flake: resilience.spec.ts の決策ダイアログ試験が CI で不定期に失敗（PR #49・commit `2194dac` でタイムアウト緩和、未完全解消） | CI 品質 |
| #63 | Must 全件（HR13/HR14/NFR07・AT28〜34）の受入条件・検証方法レビューと人間承認（G0 但し書き） | PH5（G0） |
| #68 | P13 承認値の実装: 稼働時間上限の LLM 環境×作業種別条件化・Tool 呼出し回数上限 engineer 3→5 は 2026-11-30 実装部反映済み（PR #71 マージ）。残は 2026-12-11 稼働条件実測（通過をもって PH8 完了扱い保留を解消） | PH8 |
| #69 | クラウド LLM の月次予算（既定 10 万円／ワークスペース・集計窓 UTC 暦月・管理者設定画面で変更可）と費用計測の前提実装 | PH8（完了扱い保留の解消条件外・クラウド接続前に必須） |
| #81 | P12 承認期限の実装: `approval_ttl_minutes`（既定 240）・DB 時計判定・FI-L09d（現行 1 時間固定で P12 決定と乖離）。第21弾設計書 B6・§17 に基づく 2026-12-02 起票。Relates to #36 | PH9（入口条件 B6） |

### 残課題の所在（履歴・2026-12-03 までのクローズ分）

| Issue | 内容（要約） | 担当フェーズ |
|---|---|---|
| #62 | ~~AT29 標準 UI 非依存の正式受け入れテスト記録（モックレベル。G2 保留項への配置は指示書の提案・CTO・PO 承認待ち）~~ **解消: AT29 スクリプト `npm run test:acceptance` は PR #82 でマージ（squash `f612434`・2026-12-03T04:22:59Z）・CI 常時検証に組み込み。配置は CTO レビューゲート（エージェント）が指摘ゼロで通過（配置の CTO・PO 人間承認は未了で G2 総合判定に付す）、モックレベル（部分成立）の記録は PO が 2026-12-03 受理。クローズ 2026-12-03T04:24:17Z。G2 保留項からの解除は G2 総合判定に含まれる** | PH2/PH3（G2） |
| #36 | ~~実 runtime 接続向け実行レベル lease／fencing トークン設計（PH9/PH10・G3）~~ **解消: 設計の意思決定者承認完了（PO。Issue #36 の承認記録コメント 2026-12-03T04:17:24Z に転記）。design.md §7 の 2026-12-01 項に DR-LEASE-01 付与、U1〜U3 は確認完了（B/A/A 確定。承認記録コメント 2026-12-03T08:20:09Z）。Tier0 実装は PR #82 マージで反映。クローズ 2026-12-03T04:24:14Z。Tier1〜2 と実環境適用は #40 と連係の実装継続事項** | PH9/PH10 |
| #61 | ~~HR13 Human Approval の revoked 状態遷移・照会・UI 実装（AT28 補完。G2 保留項への配置は指示書の提案・CTO・PO 承認待ち）~~ **解消: 実装マージ（PR #79・squash `76bc3fc`・2026-12-02T07:36:38Z。AT28 シナリオは workflow-check に組み込み。G2 保留項からの解除可否は CTO・PO 承認に残る）** | PH2/PH3（G2） |
| #59 | ~~アーキテクチャ図の用語残存是正・README 再生成前提の graphviz 要否実測・図の目視確認~~ **解消: 3 項目とも PO 確認済み・クローズ 2026-11-29T15:33:01Z** | docs 品質 |
| #4 | ~~検証Task（reviewer）をmanual枠で実行する経路と枠割当方針（P09）の確定~~ **解消: 方針 B（現行 P09 継続）ユーザー決定 2026-11-27・クローズ済み** | PH5 |
| #5 | ~~企画・要件画面で送信に失敗したとき、未保存の入力を残す（PR #6 で実装マージ済み・人間検収待ち）~~ **クローズ済み（2026-11-27・人間検収完了）** | PH4 |
| #8 | ~~AT13 子エージェント検知・隔離~~ **クローズ済み（2026-11-27・PR #39 で PH9 としてモックレベル実装）** | PH9 |
| #11 | ~~ワーカー強制停止の障害注入~~ **クローズ済み（2026-11-27・PR #35 で PH7 障害注入検証完了、継続事項は #36）** | PH7 |
| #12 | ~~使用量台帳と時間・費用上限~~ **クローズ済み（2026-11-27・PR #38 で PH8 実装完了）** | PH8 |
| #17 | ~~R0 要件ベースライン承認のトラッキング（Q01〜Q05。Q01〜Q07 判断受領済み・G1/#4/#5/署名が残）~~ **クローズ済み（2026-11-27・G0 正式署名記録完了により PH5/G0 通過）** | PH5 |
| #25 | ~~Q03 フォロー: task 状態 `changes_requested` の扱い（DDL 追加か設計 P11 修正か）~~ **クローズ済み（2026-11-27・整合確認）** | PH5 |

## 実装着手前のゲート

M2前にM1のE2E合格とレビューを記録する（Q06）。M2-H前にR0承認とM2基盤、M3前にM2-Hと実認証/隔離の準備を完了する。M3では選定runtime1つの承認済み範囲だけを検証し、未確認能力はdisabledを維持する。目標仕様のチェックリストを実装実績へ転記しない。（現行のゲート体系は[フェーズ計画](development-instructions.md)の PH 番号が正本）

## フェーズ別アーカイブ（2026-11-26 再編で移設）

以下は旧 progress/2026-10.md・progress/2026-11.md の**逐語アーカイブ**である。見出しの直後にある引用符内のラベル以外、本文は原文のままとする。旧ファイル名へのリンクは四文書体系の先へ更新した。PH6〜PH10 の記録は未生成（未着手）のため所在なし。

### PH1（M0）

> 移設注記（逐語）: 旧 progress/2026-10.md「M0」節より。

## M0: 基盤・安全条件・データ

- [x] Next.js/TypeScript、PostgreSQL、独立Nodeワーカーを構成。
- [x] version管理された初期schema、固定デモseed、Docker volume永続化。
- [x] 5枠CHECK制約、1枠1未解放予約の部分ユニーク制約、transaction、CAS要求version、Idempotency-Key、Outbox。
- [x] MockAdapter相当の処理をワーカーに実装。独立した共通AgentAdapter契約/実Provider実装は未実装。productionでローカルmock認証を拒否。
- [x] 5枠・予約排他・要求CAS・冪等キー・OutboxのVitest/PostgreSQLテスト。

### PH2（M1）

> 移設注記（逐語）: 旧 progress/2026-10.md「M1」「既存実装の検証結果（履歴）」節より。

## M1: 操作可能なモック

- [x] 5枠、要対応キュー、セッションイベント、Task、監査履歴。
- [x] 質問回答、権限判断、予算判断、Task開始、モック終了確認をAPI/DB/ワーカー/SSEに接続。
- [x] Genspark手動枠で返信案保存・コピー・反映自己申告を版/監査付きで記録。配信成功へ偽装しない。
- [x] DB再起動・画面再読込後に状態を復元。未取得費用を0として表示しない。
- [x] Playwright E2Eの専用DBランナーと、stale回答・権限分離・手動handoff・枠待機/解放・永続化シナリオを追加。
- [x] Playwrightブラウザー実行（2026-10-19、Ubuntu/Node 24/PostgreSQL 16.6/Chromium）。dev serverを`--hostname 127.0.0.1`で起動し、PM枠の特定方法を修正して合格。
- [x] HTTPスモーク: 質問受付、5枠目開始、満枠時のTask待機、終了確認後の予約解放と次Task開始。

## 既存実装の検証結果（履歴）

実行済み: `npm run typecheck`、`npm test` (5件)、`npm run test:integration` (枠/予約/CAS/冪等性/Outbox)、`npm run build` (Next.js 16.3.8)、`npm audit`。production dependencyは0件、全依存監査も0件。

実行できなかった確認（過去のDev Container）: `npm run test:e2e`はChromium起動時に共有ライブラリ不足で停止。当時はroot操作による依存追加を行っていない。画面/API/SSE/手動handoffはHTTPスモーク済みだが、実ブラウザーでのレイアウト・アクセシビリティ確認は未完了。結果不明POSTの切断注入と同時利用者のブラウザー競合も未検証。これらの結果を現在の環境での合否と解釈しない。


### PH3（M2/M2-H モック仮実装）

> 移設注記（逐語）: 旧 progress/2026-10.md「M2/M2-H」節より。

## M2/M2-H: モックでの最小実装（2026-10-19、R0未承認のため仮実装）

判断待ちの仮定は[仮実装・判断待ち一覧](design.md)に記録した。R0承認の代替ではない。

- [x] 執行役入力から企画・業務要求の草案（定型モック）を保存。PdMモックで開発要件、PMモックで依存付きTaskを生成。
- [x] 成果物の版追加（追記のみ）、最新draft版だけの承認/差戻し、上流未承認時の下流承認拒否。
- [x] 上流版変更で旧版superseded、下流版upstream_changed、参照Taskをblocked。旧版の承認・旧要件からの開始を拒否。
- [x] Task依存の循環検知、未完了依存のTask開始拒否、role指定Taskの同role枠割当。
- [x] Session終了とTask検証を分離（review_pending→合格/差戻し、`task_reviews`）。
- [x] Agent定義版（instructions/model/許可Tool/Tool上限）を起動時にSessionへ固定。新版有効化で稼働中Sessionを上書きしない。
- [x] 承認付き模擬Tool `mock_ticket_update`：未登録/未許可Tool・不正引数を拒否、actionDigestで承認を束縛、引数変更・再利用で実行しない、回数上限、結果不明時の予約維持・自動再送なし・照合。
- [x] Provider能力表（mock以外unverified）で未確認Providerの起動・Tool実行を拒否。
- [x] 検証: `npm run typecheck`、`npm test`（9件）、`npm run test:integration`、`npm run test:workflow`、`npm run test:e2e`（2件）、`npm run build`、`npm audit`（0件）。
- [ ] 子エージェント検知・隔離、Knowledge/Memory、時間・費用上限、SSE再接続差分、同時利用者競合、ワーカー強制停止の障害注入。

### PH4（Issue #5/#4 後続対応・PR #6 QA/CTOレビュー）

> 移設注記（逐語）: 旧 progress/2026-11.md の「Issue #5/#4 後続対応」以降、「次の作業」逐語アーカイブ直前までより。

## Issue #5/#4 後続対応（2026-11-26）

実行環境: macOS 26.6.2 / Node v26.13.0 / PostgreSQL 16.6（Docker・aarch64）/ Playwright 1.56.1。

### 修正

- 企画・業務要求の草案作成で、送信失敗（503・接続断・タイムアウト相当）時に执行役の入力草稿を保持し、同じ内容の再試行は同じIdempotency-Keyでサーバー側冪等再送（200・`replayed:true`）となる。再送時は成功文言ではなく「同じ操作はすでに受け付け済みです。」を優先表示した（従来は成功文言が優先され再送が隠れていた）。
- SSE（`/api/v1/events`）は `Last-Event-ID` 未添付の初回接続を最新以降から開始し、全履歴を再再生しない。有効なカーソルのみ差分追っかけ、空・不正値は最新開始にフォールバック。
- 質問回答・権限/予算判断・Task開始ルートは楽観的CAS競合を409（ApiError）で返し、回答kind不一致も409で分離。例外→HTTP変換は `src/server/api.ts` の `errorResponse` に統一し、Postgres一意制約衝突（23505）はPG生メッセージを返さず409 `Conflicting concurrent request` にマップする。
- Task開始は有効なAgent定義版が無いTaskを409で拒否。キュー保持理由を `role_slot_busy_or_locked` と `no_free_slot` に分離し監査イベントへ記録。P09フォールバック（reviewer役割枠が無いため他mock枠で実行）は監査へ割当枠・役職・`roleMatched=false` を記録し、UIへ仮方針チップを表示。

### 検証の追加・拡張

- `tests/e2e/workflow.spec.ts`: 3件追加（同ファイル計4件）。503応答で入力を保持→同一内容リトライ成功・502応答（サーバー到達済み）で再試行しても草案が重複しない・接続断で入力を保持。
- `tests/e2e/manual-handoff.spec.ts`（新規）: 2ウィンドウ競合で、未保存稿を保持したまま相手の稿が「取り込む」対象として提示され、破棄（「自分の稿を保持」）したままの保存はCASが409で止めて上書きせずpreviewが再出現すること、取り込み後は同じ画面で保存し直せること（409が恒久化しないこと）を検証。E2E全体は `dashboard.spec.ts` 1件＋`manual-handoff.spec.ts` 1件＋`workflow.spec.ts` 4件で計6件。
- `src/domain/manual-handoff-sync.ts`／`src/domain/manual-handoff-sync.test.ts`（新規）: 手動ハンドオフの稿と`expectedVersion`の同期規則を純関数化し、未保存編集時に版を進めない／取り込みで稿と版が同時に前進する／クリーン時は稿と版を揃える／後着した旧スナップショットは無視／破棄（dismissal）は記録された状態として同一版のみ沈黙、を8ケースで固定。
- `scripts/workflow-check.ts` 拡張: キュー保持理由の分離、有効定義なしTaskの開始拒否（409）、全枠占用時の `no_free_slot`、P09フォールバックの監査内容。
- `scripts/interaction-check.ts`（新規）: 同一要求への同時回答/判断は単一書き手で202×1と409×1のみ、同一キー再送の冪等、キー使い回し（別payload）409、kind不一致409。
- `scripts/events-check.ts`（新規）: ヘッダー無しは最新以降、有効カーソルは差分、カーソル0は全追っかけ、空・不正値は最新開始。

### 検証結果（2026-11-26・当環境・専用DB・QA-3再指摘対応後に再実行）

> 移設注記（原文に無い追記）: この時点での最新コミットは `f54ee93`（3次指摘対応後）。上記数値はそのコミット後の再実行の記録として参照する。原文の該当見出しにはSHAは無く「QA-3再指摘対応後に再実行」の表記のみ。

- `npm run typecheck`: 合格
- `npm test`: 17件合格（6ファイル）
- `npm run test:integration`: 合格
- `npm run test:workflow`: 合格
- `npm run test:interaction`: 合格（新規）
- `npm run test:events`: 合格（新規）
- `npm run test:e2e`（`E2E_BROWSER_CHANNEL=chrome`）: 6件合格
- `npm run build`: 合格

### PR #6 QA指摘対応

- QA-1: 質問回答／権限・予算判断／Task開始の3ルートのcatchを `errorResponse` に統一し、Postgres `23505`（一意制約衝突）をPG生メッセージではなく409 `Conflicting concurrent request` として返す。advisory lockのキーが `session_id` のため、同一Idempotency-Keyを別interactionへ同時送信すると従来503経路に到達し得た。
- QA-2: `scripts/interaction-check.ts` に同一キー異対象の同時送信レースと、ブロック中の `commands` INSERT を別clientでcommitして `23505` を決定的に発生させるケースを追加（败者は409、`commands` は1行のみ、PG生メッセージを返さないことを検証）。
- QA-3: `ManualHandoffPanel` のversion syncで、未保存編集がある場合はサーバー版を取り込まず通知を立てる。版が**前進**した場合のみ採用するため、取得順の入れ替えで後着した古いスナップショットが `expectedVersion` を巻き戻さない（初版は未保存編集時に版だけ前進させ、後述の再指摘で作り直し）。
- QA-4: `/api/v1/events` のtickを `stop()`／`safeEnqueue()` に集約し、cancel後に再開したawaitが復帰してもenqueueしない。enqueue失敗はクローズ処理と共通化し、unhandled rejection をなくした。
- 保留: `manual-handoffs`, `sessions/[id]/complete`, `audit-events`, `events` の各ルートが独自に `instanceof AuthenticationError` で401/503を分けている点は Issue #14 のスコープとして残す。

### PR #6 QA-3再指摘対応（新P1）

初版では「未保存編集があれば版を取り込まず通知だけ立てる」ため、(1) `syncedVersion` だけ前進して `expectedVersion` が置き去りになり、以後のpollが前進ガードで両分岐をスキップして409 `Handoff changed; reload before continuing` が再読込まで恒久化、(2) クリーン時パスも `draftText` を採用しないため、他ウィンドウが保存した稿を正しい `expectedVersion` で静かに上書きし得た。そこで **「見えている稿」と「書き込める版」を1つの値として扱う** 形へ作り直した。

- `src/domain/manual-handoff-sync.ts` に同期規則を抽出：版が前進した時だけ同期し、未保存編集（`draft !== savedText`）があれば版を進めずサーバー稿を `incoming` として提示、未保存編集がなければ稿・版・コピー/申告状態をサーバー稿へ同時に揃える。`adoptManualHandoff` で「取り込む」＝稿と版を同時に前進、`commitManualHandoff` で書き込み成功時は表示中の稿に対する版を必ず最新へ揃える。
- `src/components/dashboard.tsx` の `ManualHandoffPanel`: 上記を配線し、競合時はサーバー稿を read-only の「サーバー上の最新の稿」として表示、「取り込む」と「自分の稿を保持」を提示（通知文だけでは復旧できないためpreview必須）。`src/app/globals.css` に `.manual-conflict` を追加。
- 3次指摘（「自分の稿を保持」が恒久409の再発）: 破棄を `dismissedVersion`（**記録された状態**）として扱い、同一サーバー版の間だけ沈黙させる。破棄したまま保存すれば 409 なので、`submit()` の 409 catch で破棄を解いて保持済み快照から preview を即再表面化（リマウント不要）。同期判定は `syncedVersion` ではなく**表示中の稿に紐づく版 vs サーバー版**で行い、破棄後も競合が再表面化するのを保証。破棄後に編集を元へ戻した場合（未保存編集なし）は安全にサーバー稿を採用する。notice は「取り込む」が存在する時だけその操作を指示し、快照が競合を説明できない場合のみ「自動更新まで保存を再試行しない」旨へ切り替える。
- 追加検証: 単体8件（`src/domain/manual-handoff-sync.test.ts`：破棄中は沈黙／破棄解除・下位版の破棄記録で再表面化／既知より古い快照では再表面化しない／破棄後にクリーンなら採用）＋E2E 1件（保持→保存→409→preview再出現→上書きされない→取り込む→保存成功）。`tests/e2e/manual-handoff.spec.ts` の当該ステップは、409時の再表面化を外すと `サーバー上の最新の稿` 不出現で失敗することを確認済み。全suite再実行で `npm test` 17件合格（6ファイル）、`npm run test:e2e` 計6件合格。

### PR #6 レビュー完結とマージ（新規追記 2026-11-26、移設元に無し）

レビュー体制: プリンシパルQAエンジニアがPRレビュー、プリンシパルソフトウェアエンジニアが指摘対応、CTOが内部レビュー（マージ承認）。全指摘クリア後にマージ、ブランチ削除。

- 1次レビュー: REQUEST CHANGES（QA-1〜4）。対応コミット `fee21ca`（errorResponse統一、23505決定的注入テスト、ManualHandoff版前進ガード、SSE `stop()`/`safeEnqueue()`）。
- 2次レビュー: QA-1/2/4 クリア、QA-3 再指摘（新P1: `syncedVersion` のみ前進で恒久409、クリーン時パスの静かな上書き）。対応コミット `5e85a91`（`src/domain/manual-handoff-sync.ts` への純関数抽出＋単体8件＋`tests/e2e/manual-handoff.spec.ts` 新規）。
- 3次レビュー: APPROVE だが新P1検出（「自分の稿を保持」で恒久409の再発経路）。対応コミット `f54ee93`（`dismissedVersion` を記録状態化、判定軸を「表示中の稿に紐づく版 vs サーバー版」へ変更、409 catch で破棄解除＋preview再表面化、単体3件追加）。各修正は退帰テスト（意図的 revert で該当テスト失敗）で検証。
- 4次レビュー: **QA APPROVE**。新規検出の非ブロッキングLOW 3件は Issue #15（409原因文言の分離・reload誘導の是正・fetch竞合の一時的な旧preview）へ切り出し、併せて検出した 23505一律409マップの粒度と一意違反のサーバ側ログ欠落は Issue #16 へ登録。CTO内部レビュー: PR本文の数値旧錯（N1）等の指摘の上、検出LOW指摘の Issue 化（#15/#16）を条件に**マージ承認**。
- マージ: `main` へマージコミット `ea54edf`（squashではなくマージ）。リモートブランチ `tinaba-dev-progress-review` を削除。
- マージ時の事故と復旧: `gh pr merge` の `-m` はマージ戦略フラグで、`--merge-message` は存在しない（件名・本文は `-t`/`-b`）。誤用でマージが失敗したままリモートブランチ削除が走りPRが自動CLOSED。同一HEAD再push→`gh pr reopen`→正しいフラグで再マージで復旧し、事情をマージコメントへ記録。教訓: マージ後は `state`/`mergedAt`/`mergeCommit` を照合する。

### 環境上の注記

Playwright 1.56.1 同梱のChromium/Headless Shell はこの環境ではCDNダウンロードが停滞して入手できなかった。`playwright.config.ts` に `E2E_BROWSER_CHANNEL` を追加し、ローカルインストールのGoogle Chrome（headless）でE2Eを実行した。CI（Playwright管理のChromium）での実行は未検証で、CI構築は別途Issue化済み。

### この日の残課題（Issue登録済み）

CIワークフロー（#7）、AT13子エージェント検知・隔離（#8）、モーダルクローズ時の草稿保持（#9）、SSEクライアント側の差分復元（AT10、#10）、ワーカー強制停止の障害注入（#11）、使用量台帳と時間・費用上限（#12）、`src/domain/slot-policy.ts` の統合または削除（#13）、残りのルートの例外→HTTP変換の統一（#14）。

注記: マージ時点でさらに検出された #15/#16 は上記「PR #6 レビュー完結とマージ（新規追記）」節に記載（移設元の当日記録には存在しなかったため、当日残課題リストには加えない）。


### PH5（R0要件再整理・進行中）

> 移設注記（逐語）: 旧 progress/2026-10.md「R0」節および旧 progress/2026-11.md「次の作業」逐語アーカイブ・「ドキュメント再編・フェーズ分割（PR #18）」節より。

## R0: 汎用ハーネスの要件再整理（2026-10-19）

- [x] 汎用ハーネスをagentstack自体に持たせる方向、開発支援/承認付き業務フロー、Studio環境・ライセンス利用可能の申告を確認。
- [x] 正本を1.1の要件案に改訂。現状差分、用語、UC01/02、HR01〜12/NFR01〜03、AT23〜27、未決事項Q01〜06、R0とM2-Hを追加。
- [x] アーキテクチャ、接続準備状況、判断記録、運用境界を同期。実装/目標/履歴/未検証を分離。
- [ ] R0担当者名・レビュー日、UC02の具体的操作と副作用を確定（Q01）。
- [ ] 初期runtime/方式を比較し、根拠と契約試験計画を承認（Q02）。
- [ ] Session/Runと版の関係、完全な状態遷移、認証/隔離/保持の境界を確定（Q03/04）。
- [ ] 性能・費用・復旧・保持の数値、評価ケース、MVP/backlog/概算を確定（Q05）。
- [ ] Must全件の受入条件・検証方法・追跡をレビューし、人間が要件ベースラインを承認。

文書草案の作成はR0全工程の完了を意味しない。実装、DB schema/migration、runtime導入、実接続・課金・本番公開は今回変更していない。


## 移設元「次の作業」の逐語アーカイブ（移設注記、2026-11-26）

移設前の development-progress.md 末尾にあった「次の作業」4項目（2026-11-26時点の計画）を、規則どおり逐語で保持する。「実装着手前のゲート」節は development-progress.md 本体に継続掲載。現行の該当状況はフェーズ計画（PH5=Q01〜Q05解消、PH6=CI・回帰基盤）に反映済み。

1. R0の担当者・レビュー日とUC02の具体的操作を決め、Q01〜05を順に解消する。初期runtimeを推測で決めない。
2. 並行して現在のOS/Node/PostgreSQL/Playwrightの前提を確認し、専用DBでM1 E2Eを実行する。過去のDev Container対処をmacOSへ機械的に適用しない。
3. 予算判断、競合回答、結果不明POST、再起動復旧、監査表示の未検証項目を確認し、必要な試験を追加する。
4. R0の承認とM1合格後、M2→M2-H→M3の依存付き実装計画へ進む。

## ドキュメント再編・フェーズ分割（PR #18）（新規追記 2026-11-26、移設元に無し）

開発進捗記録の散乱を防ぐため、本ファイルを月次アーカイブ（docs/progress/YYYY-MM.md・追記のみ）とし、development-progress.md を薄いインデックス化、development-phases.md にフェーズ分割（PH1〜PH10）を作成。書き分けルールは development-progress.md 冒頭に规定。

- 承認記録: development-phases.md は CTO 内部レビュー2往復（REQUEST CHANGES→APPROVE）を経て 2026-11-26 承認。承認コメントは PR #18 スレッドに投稿済み。
- レビュー経過: プリンシパルQAエンジニアによる PR #18 レビュー REQUEST CHANGES（P1無し、P2×2・P3×2）→ 指摘全対応（コミット `c7adb3a`・`efafe8c`、移設注記のラベル化、#5/#4/#17 のフェーズ帰属整備、承認記録参照先の明記）→ QA APPROVE 条件充足 → CTO 内部レビュー APPROVE（併せて本節の証跡追加と PH4 状態の但し書きを追記）。
- 残課題として Issue #17（R0承認トラッキング Q01〜Q05）を新規登録。

> 【追記注記（移設注記）2026-11-26】本節本文中の「development-phases.md」は執筆時（PR #18・2026-11-26）のファイル名で、原文のまま保持している。四文書体系再編（本PR）により同ファイルは development-instructions.md へ引き継がれた。

## ドキュメント四文書統合（PR #19）（新規追記 2026-11-26、移設元に無し）

docs/ の10文書を四文書体系（requirements.md 要件定義書・design.md 基本設計書・development-instructions.md 開発指示書（フェーズごと）・development-progress.md 開発進捗書（フェーズごと））へ統合し、旧10ファイルを削除、README 参照先を更新した（ユーザー指示 2026-11-26）。
- 検証: 進捗の逐語アーカイブは旧 progress/2026-10・2026-11 と機械 diff で一致（リンク先置換のみ）。要件本文・旧§13チェックリスト・PH1〜PH10ゲートも base（`0493c71`）と照合し内容無変更。docs/README のローカルリンクはスクリプトで全件解決を確認。
- レビュー経過: プリンシパルQAエンジニア PR #19 レビュー REQUEST CHANGES（P1無し、P2×1・P3×1: 旧progressへの地文参照、M2-H⇔PH対応の矛盾）→ 対応（コミット `fdc3bfd`）→ QA APPROVE。CTO齟齬レビュー REQUEST CHANGES（P1×1: アーカイブ内地の文のファイル名置換＝履歴改変、P2×1: ゲート節本文欠落、P3×1: 「内容無変更」表記の食い違い）→ 対応（コミット `5084168`）→ CTO再レビュー APPROVE（マージ前条件無し）。

## PH6（CI＋技術負債 #7/#9/#10/#13〜#16）（新規追記 2026-11-27、PH5と並行）

ブランチ `tinaba-dev-phase5`・1PR で対応。スコープ外: #11/#12（PH7）。

- **#7 CI パイプライン**: `.github/workflows/ci.yml` 新規。push/PR(main) 起動、postgres:16.6-alpine サービス（pg_isready ヘルス）、Node24＋npm ci → **build → typecheck** → vitest → 統合スクリプト×4 → Playwright **CI側Chromium** E2E → 失敗時 trace.zip アップロード、ref 別 cancel-in-progress。CI では `E2E_BROWSER_CHANNEL` を設定しない（ローカル chrome channel 回しの排除が #7 の中核目的）。**build を typecheck より前に置いた根拠**: Next 16.3.8 の next-env.d.ts が `.next` 生成型を参照するため、fresh clone で build 前 `tsc --noEmit` は失敗する（ローカルでは `.next` 残骸で成功し、CI 相当のクリーン環境で再現確認。協議記録5参照）。
- **#16 エラーマッピング一元化**: v1 全ルートのエラー処理を `src/server/api.ts::errorResponse` に集約（ApiError 透過／AuthenticationError→401／23505 かつ制約名が idempotency_key 関連のみ→409「Conflicting concurrent request」／その他 DB エラー→503＋フォールバック文）。マッピング前に `{sqlstate, constraint, message}` をログ。db/schema.sql の vestigial な未使用インデックス削除、未使用 `src/domain/slot-policy.ts` とテストを全参照ごと削除。
- **#10 SSE 差分適用**: サーバ `events` ルートに `src/domain/event-stream.ts`（整列・createdAt・1秒ポーリング）、クライアントは全体置換でなく差分適用。
- **#9 下書き復元**: interaction 下書き失敗時の入力保持と同一内容リトライの二重登録防止（WorkflowPanel 側）。
- **#15 handoff 原因別案内**: contracts に `MANUAL_HANDOFF_MESSAGES`、UI で原因別日本語案内（CAS 競合／下書き消失等）。manual-handoff E2E の案内文言アサートを更新。
- **#13 slot-policy 削除**: 枠の 1..5・超過防止は slot_number CHECK＋予約トランザクションで構造的に担保済み（ slot-policy は無動作の残骸。挙動不変）。
- **新規テスト**: `src/server/api.test.ts`（errorResponse 6 パターン：23505+冪等→409／無関係 23505→503／フォールバック等）、`src/domain/event-stream.test.ts`、E2E `tests/e2e/resilience.spec.ts`（予算判断のリプレイ冪等／終了的 interaction への判断→案内＋入力保持／SSE 実時間更新／ダッシュボード 503 劣化時保持＋回復 の4本）。
- 検証（2026-11-27・macOS・共有 Postgres・専用 e2e DB）: typecheck ✅（build 後）／vitest 8ファイル24件 ✅／統合スクリプト4本 ✅（interaction-check で 23505→409 を実ログで確認）／`next build` ✅／e2e 10件 ✅（chrome channel）。e2e 途中失敗は全て**テストコード側バグ**（①page.goto 漏れ、②`expect(async fn)`（`expect.poll` へ）、③`page.request.post` にルート glob を URL 誤用→404、④既存データで無識別だった SSE アサートを行数差分方式へ）で、製品コード側の退行はゼロ。
- **PH6 出口ゲート状況**: 単体/統合/E2E のローカル合格 ✅。開発指示書の「CI 初回 GREEN」は**未達**（PR 後初ランで確認。合格まで #7 は OPEN 維持）。
- CI 初回調査（2026-11-27・PR #23・run 45934427017）: build/typecheck/単体/統合4本まで**全て CI 上で合格**。`Install Playwright Chromium` のみ失敗で、原因は `ubuntu-latest`（Ubuntu 26.04）に対する Playwright 1.56.1 の未対応（`ERROR: Playwright does not support chromium on ubuntu26.04-x64`）。→ **`runs-on: ubuntu-24.04`（LTS）へ固定**（yml 内に根拠コメント。Playwright が 26.04 をサポートしたら戻す＝Issue #7 更新条件）。
- **CI GREEN 記録（2026-11-27・PR #23・run 45934638404・commit 8a06a55）**: 全ステップ ✅。build→typecheck→単体→統合4本→**CI側Chromium E2E 10 passed（51.9s）**。runner は ubuntu-24.04 固定。これで **PH6 出口ゲートの「CI 初回 GREEN」は達成**。残は QA/CTO レビュー（人間工程）。
- **マージ・クローズ記録（2026-11-27・ユーザー承認）**: PR #23 をマージコミット `6edcef1` でマージ（ユーザー承認 2026-11-27・レビュー承認に基づく）。**Issue #7・#9・#10・#13・#14・#15・#16 を各検証根拠コメント付きでクローズ**（run 45934638404 参照）。PH6 出口ゲート充足。**#4・#5・#17 は人間判断・検収待ちのため OPEN 維持**（PH5 ゲート）。次の PH は PH7（#11 障害注入）だが、PH5 の G0 承認が先行ゲート。

## PH5（R0 意思決定支援資料・agent 草案）（新規追記 2026-11-27）

- 成果物:
  - [R0 承認支援資料](r0-approval-support.md) — Q01〜Q07 の意思決定支援表（判断欄は意図的に空欄）、UC02 操作候補、Q02 ランタイム比較、Q03 状態マシン対照（**DDL の task 状態に設計文書 P11 の `changes_requested` が無い不一致を顕在化**）、Q04 認証/ACL 実態（mock 認証・production は fail-closed）、Q05 測定定義案、Issue #4/P09 選択肢 A/B/C、AT28〜34 カバレッジ実態、G0/G1 チェックリスト、R0 承認記録テンプレート。
  - [Responsible AI 影響評価 v0.1](responsible-ai-impact-assessment.md) — AT34 対応初版（意図した利用／Stakeholder／Failure mode／人間監督／評価方法／既知の制約／Release Criteria／継続評価頻度案／Mitigation・No-Go 記録欄）。
- **PH5 自体は未完了（G0 未通過）**。両文書は「agent 草案」を明記、承認は得ていない。実装・DB・runtime・実接続の変更は無し。G0 出口条件（PO・業務責任者・Security/Privacy レビュー）は人間作業のまま。

### 協議記録（2026-11-27）**※エージェント内シミュレーション協議であり人間の承認ではない**

ユーザー指示（「判断に迷いが出たら CTO とプロダクトマネージャーと協議」）に応じ、判断に迷った論点で CTO 役（技術・リスク視点）とプロダクトマネージャー役（業務・価値視点）をエージェント内でシミュレーション協議した。結論はいずれも**暫定案**で、確定は G0 の人間判断に委ねる（開発進捗書に協議内容を記載する指示は本書記で対応）。

| # | 論点 | CTO 役の主張 | PM 役の主張 | 暫定結論（人間判断待ち） |
|---|---|---|---|---|
| 1 | Q05 目標数値 | 実測 baseline が無い。根拠なき数値は baseline を汚染する。Guardrail は 0 固定で確定済み | 完全に空欄では G1 のチェックリストが機能しない | 資料には**測定定義**（単位・窓・データ源）だけ提示し、Target 数値は空欄。R0 で PO が設定 |
| 2 | Q03 `changes_requested` | 設計 P11 の状態が DDL に無い。PH6 で DDL を広げると回帰リスク。R0 後マイグレーション1本で足りる | 設計本文に存在する以上、放置は誤解を招く。Q03 の裁定項目として明示登録すべき | 不一致を Q03 表に登録。**本 PR では DDL 変更しない**。R0 裁定後の追加マイグレーションを推奨 |
| 3 | Issue #4 reviewer 枠（P09） | A（agent 自己枠）は HR13「agent 自己回復禁止」の線が崩れる。C は追加機構が過重。B（manual 枠）は最小機構 | UC02 の検証者は人間であり B と整合。ただし reviewer の操作手順が明示できないと G1 で検証不能 | **B を推奨案**として提示、最終提案欄は空欄（PO 決定） |
| 4 | UC02 具体的操作 | handoff 経路は「下書き→人間レビュー→**反映**→検証」で機構は既にある。「反映」まで機構化する要求は UC02 定義に無い | 「反映」自体は人間の操作（copy-paste＋人間による申告）。機構は下書きまでで足りる | 操作候補 A を提示。**「反映」は人間操作＋人間申告**と定義 |
| 5 | CI の build/typecheck 順 | フレッシュ clone 再現で build 前 `tsc` 失敗を確認（next-env.d.ts→`.next` 生成型依存）。信頼性優先で build 先行 | ゲート速度は数分内で問題なし。早期検出の価値は失われるが軽微 | ci.yml は **build→typecheck** 順（実装済み・YAML 検証済み） |
| 6 | Q02 初期ランタイム | MockAdapter は契約境界をテスト済み。G0 で実ランタイム選定は不要 | G0 は「何を検証するか」の承認まで。実ランタイム決定は G2 前で良い | **Mock ベースライン維持**、実ランタイム選定は G2 前へ繰越し（PO 判断待ち） |

> 注: 上記は承認記録ではない。R0 承認記録は r0-approval-support.md §13 のテンプレートに人間が記入する。

## PH5 R0: 人間判断受領（2026-11-27）

ユーザー（意思決定者）より、R0 判断資料の Q01〜Q07 について以下の判断が提示された（チャット受領・原文どおり記録）。`docs/r0-approval-support.md` §13-1 と判断欄、`docs/requirements.md` §1.8 の R0解消記録列に反映した。

| Q | ユーザー判断（原文） | 反映内容 |
|---|---|---|
| Q01 | **A+B+C** | UC02 = handoff 保存（A）＋承認付き模擬 Tool（B）＋模擬 Session 完了（C）。実操作（D）は G3 で対象化 |
| Q02 | **モックアダプター** | MockAdapter 継続。実接続有効化は契約試験（PH9）合格＋M3 合格後 |
| Q03 | **Session に集約** | Run 列は新設しない。残った `changes_requested` の DDL/設計差は **Issue #25** で確定 |
| Q04 | **車内単一組織に限定するが、ゼロトラストを意識する** | ※「車内」は「社内」の輸入誤変換と解釈（公開配置不可・複数組織対応は別承認の表文脈と整合）。社内単一組織限定＋各呼び出しの認証・最小権限検証方向を設計方針に明記。実 ACL は #11/PH7 |
| Q05 | **ターゲット値は、プロダクトマネージャーに一任します** | PM 委任と記録。§7 に PM ロール（エージェント起草）の**暫定案**を掲載（人間の最終承認ではない）。baseline 窓終了 2026-12-11 に実測で最終化、±20% 超乖離なら再承認 |
| Q06 | **合格とします** | M1 合格として記録（根拠: unit 516＋e2e 10 件の CI・ローカル双合格）。障害注入の PH7 再確認条件は不変 |
| Q07 | **承認します** | RAI v0.1 → **v1.0 承認**。文書ヘッダ・§9 レビュー完了記録を更新 |

- Q04 の解釈注記: 原文「車内」を「社内」と解釈した。誤りであれば指摘され次第是正する。
- Q05 の注意: 一任された Target 案は PM 役のエージェント起草であり、**人間による最終数値承認は未実施**。2026-12-11 の baseline 実測で確定するまでの暫定値。
- PH5/G0 の残りゲート: ① **G1 設計レビュー**（r0 資料 §12 チェックリスト。対象版 main）② **Issue #5 人間検収**（UI 実操作）③ R0 記録の**正式な氏名・署名**。これらは人間の作業であり、判断受領だけでは解消しない。

### Issue #4（P09 方針）: 方針 B 確定と実施（2026-11-27）

- ユーザーより **B（現行 P09 の柔軟割当を正式方針として継続）** の決定を受領（同日夜）。r0 資料 §10 判断欄・§13-1、設計書 P09 に反映。
- 実施: UI チップを「割当 {role}・役割不一致・正式方針」へ更新（仮方針/未決の表記を除去。監査の `roleMatched` 記録機構は不変）。検証 Task 開始は `npm run test:workflow` で再確認（結果は当該 PR 記録）。Issue #4 はクローズ。
- UC02 候補 A（manual handoff）への検証成果確認経路の統合は G3 で再検討（決定 B に付随する将来論点として §10 に記載）。

### G1 設計レビュー: 全項目承認（2026-11-27）

- 入口として事前点検レポート `docs/g1-design-review-precheck.md` を起草・マージ（PR #28 / `dcc30c2`）。6 項目（trust boundary／データフロー／Human Approval／5 枠／結果不明／Cost boundary）ごとに設計記載・DB 制約・実装コード（file:line）の対応証拠と論点を整理。
- ユーザー（意思決定者）が**全 6 項目を承認**（2026-11-27・チャット受領、同日報じた判定欄への ✅ 記入を転記）。**無条件承認**。
- 残論点は G1 の条件とせず Issue 管理で継続: **#25**（changes_requested）、**#11**（lease/fencing＝実接続前条件）、**#12**（利用量台帳）、**revoked 状態**（次ゲート以前に設計確定）。
- 記録先: r0 資料 §12（チェックリスト✓＋結果欄）・§13-1、事前レポート末尾の結果記入欄。
- これにより PH5/G0 の人間ゲート残りは **Issue #5 人間検収**と**正式な氏名・署名記録**のみ。

### Issue #5（送信失敗時の未保存入力保持）人間検収: 合格（2026-11-27）

- 実行方法: 使い捨て DB（`workstack_accept_<pid>`）上の実 UI（dev＋worker・Mock auth）で Playwright による実操作とスクリーンショット取得（11 枚）。検収用に作成した一時スクリプトは検収後削除済み。
- 検収シナリオと結果:
  - **S1**: 検証・レビュー画面で入力途中に他稿へ切替っても入力が保持される（合格）。
  - **S2**: 下書き送信失敗時にエラー表示とともに入力が残り、ダイアログ再オープン後も復元、再試行で成功（合格）。
  - **S3**: 2 ウィンドウの同時編集で競合を検出し未保存の稿を保持。「取り込む」でサーバー版採用、逆に「自分の稿を保持」→保存ではサーバー側 CAS により **409＋警告表示＋下稿保持**を確認、取り込み後再保存成功（合格）。
- ユーザー（意思決定者）がキャプチャ画像により**全項目検収合格**（2026-11-27・チャット受領）。
- 記録: Issue #5 に判定コメント＋キャプチャ 6 点を添付し **クローズ**。証跡: https://github.com/globaldtsols/agentstack/issues/5#issuecomment-7215214569
- これにより PH5/G0 の人間ゲート残りは **正式な氏名・署名記録**（RAI §9 / r0 資料 §13 テンプレート）のみ。

### R0 正式署名記録（2026-11-27）

- ユーザー（意思決定者）が「実名・ロール名を提供して正式記入」を選択し、以下を提供（チャット受領）: 氏名 **Takashi Inaba**／ロール **Product Owner（CEO 兼務）**／署名表記 **Takashi Inaba（PO・CEO）**。
- 実施: r0 資料 §13 テンプレートを正式記入（R0 レビュー日・Q01〜Q07・Issue #4・G1・Issue #5 検収の各承認者欄に `Takashi Inaba（PO・CEO） 2026-11-27`、署名欄同旨）。§13-1 の判断提供者表記、RAI 文書のヘッダ・§9 レビュー完了記録も正式実名へ更新。
- 正直記録: PO 以外のロール（業務責任者・技術担当・環境管理者・運用担当・検証担当・Security/Privacy）の個別指名は未提供のため「**PO・CEO に一任**」として記録。**Must 全件レビューは未実施**（未決事項として §13 に継続表記）。
- これにより **PH5 の人間ゲート（Q01〜Q07 判断受領・Issue #4 方針・G1 設計レビュー・Issue #5 人間検収・正式署名）はすべて記録完了**。PH5/G0 通過として記録。
- 残課題は GitHub Issue 正本で継続（#8・#11・#12・#17・#25）。Issue #17 はクローズ（G0 記録完了）。

### デプロイ方針決定: コンテナ基本・ステージング/本番は Azure・AWS PaaS 活用（2026-11-27・ユーザー）

- ユーザー（Takashi Inaba／PO・CEO）より方針決定を受領（チャット原文要旨: 「開発中の動作確認はローカル環境でも Docker Compose で確認できることに認識齟齬なし。ステージングおよび本番運用は Azure・AWS の PaaS も活用する。コンテナ環境で動かすことは特定のクラウドに依存しないため良いアーキテクチャなので、本番環境構築のフェーズまでは Docker Compose で動作確認する方針としてください」）。
- 反映: 基本設計書 §5「デプロイ方針（DR-DEPLOY-01）」に明記、§7 技術判断記録に同日判断を追加。本番環境構築フェーズまで Docker Compose 基本、以降は Azure・AWS PaaS 活用。PaaS 個別選択・IaC・シークレット管理等は本番環境構築フェーズ（G4 関連）前に個別決定。
- 影響確認: 既存の Q04 方針（社内単一組織限定・ゼロトラスト意識）、接続・課金・本番公開の別途承認、G4 判断体系とは矛盾なし（デプロイ先の方針追加のみ）。現行 PH 体系で本番環境構築フェーズは未分割のため、着手前にフェーズ追加の CTO 承認が必要（開発指示書 G4 注記と同旨）。

## 2026-11-27: P01–P20 判断提案の承認（全項目・推奨どおり・PO・CEO 正式決定）

- 開発指示書に基づく CTO・Product Manager との模擬協議を起草し、判断提案資料 `docs/p01-p20-decision-support.md`（PR #33）として提出。協議内容は模擬であり正式協議記録ではない旨を明記。
- 意思決定者 Takashi Inaba（PO・CEO）が **全 20 項目を推奨内容どおり承認**（2026-11-27）。主な確定事項:
  - P01〜P03: Q01〜Q03 裁定で解消記録（P02 の契約試験合格基準は PH9 入口で最終承認、#25 の整合は継続）。
  - P04・P06・P11・P19: 記載どおり保留（PH8 の #12 / PH7 の ACL・保持方針と同時判断）。
  - P05・P07・P08・P10・P14・P20: 現行動作を正式方針として確定（執行役入力に枠排他・予算なし／通知のみ＋人間停止／2Task 固定・assign API 不作／要件版なし Task 新規作成禁止・seed 例外／照合→手動再提案・自動再送なし／競合 UI 現行方式・統合編集なし）。
  - P12: 承認有効期限 4 時間へ延長＋UI 再要求（Agent 定義版で設定可能）。
  - P13: 回数上限維持、時間・費用上限の強制点は PH8（#12）実装、値は 2026-12-11 baseline で確定。
  - P15: 有効化=Approver、rollback=旧版再 active（手順文書化）、管理 UI は PH8 実装。
  - P16: Q04 反映。RBAC/ACL 具体案は PH7 で CTO 起案→承認。
  - P17: 冪等キー保持期間 24 時間（設定可能）。
- 反映先: `docs/design.md` §8（各 P 行に判断記録を追記、P18 の #7 完了反映、旧くなった未実装項目の更新）、判断資料 §3 判断欄。次フェーズ着手時に P10/P12/P15(PH8)・P16/P19(PH7) の実装タスクへ落とす。

## 2026-11-27: PH7 着手（ワーカー強制停止障害注入・Issue #11）

- 開発指示書 PH7 の出口条件（#11 close と結果不明POST方針の人間判断済み化）を確認。後者は P14 が 2026-11-27 に承認済みのため充足済み。
- `worker/process.ts` にテスト専用の障害注入フックを 2 箇所追加（`AGENTSTACK_WORKER_TEST_HANG_MS` / `AGENTSTACK_WORKER_TEST_HANG_AFTER_APPLY_MS`。env 未設定時は完全 no-op で本番動作に影響なし）。
- `scripts/fault-injection-check.ts` を新規作成し、CI（`npm run test:fault`）に常設。検収シナリオと結果（PR #35・CI 通過・main マージ 105a427）:
  1. claim 直後の SIGKILL → 全面ロールバック・予約維持・自動再送なし、再起動後 exactly-once（attempts=1・監査 1 件）
  2. Tool 副作用適用後・commit 前の SIGKILL → 副作用（ticket 更新・適用履歴・承認消費）ごとロールバック、二重適用なし
  3. 二重ワーカー同時起動 → `FOR UPDATE SKIP LOCKED` ＋セッション別 advisory lock で全コマンド exactly-once、枠の二重割当なし
- lease/fencing 要否判断（CTO 模擬協議・提案）: **現行モックでは追加不要**（単一トランザクションの原子性・予約解放の終了根拠連動で担保）。実 runtime 接続時は外部副作用が消せないため実行レベルの lease／fencing トークンが必要 → 設計 Issue #36 に起案し PH9／PH10 で扱う。judgment 記録は design.md §7 に「人間承認前」と明示して追記。
- Issue #11 は上記検証根拠とともに close。残 PH7 項目（P16 RBAC/ACL 具体案・P19 データ／カーソル保持方針）は `docs/ph7-acl-retention-proposal.md` として判断提案を作成中。

## 2026-11-27: PH8 実装（利用量台帳・稼働/費用上限警告・AT33 指標・Issue #12）

### 4人模擬協議記録（CTO・Product Manager・Project Manager・開発者）

- **技術論点（CTO へ提起）**: 台帳スキーマと強制点。結論: 更新可能性のある集計テーブルは査定の追跡性で不利 → **追記専用 fact テーブル `usage_records`** へ集約。時間上限の強制は「ワーカー側で全処理を止める」案は人間の延長判断も止まり**デッドロック**になるため却下、**claim 側除外（判断系は常に通過）＋警告 interaction 作成の二層**を採用。token/費用は MockAdapter が usage を返さないため**構造的に未取得**であり、推定値や 0 を作らず `null + unmeasured` で表面化させる（HR14-05）。
- **業務論点（Product Manager へ提起）**: 上限値の目標値は Q05 により PO から PM へ一任済み。PM 模擬判断: engineer の稼働時間上限 **15 分**、延長判断時の猶予は**無制限ではなく 15 分の時間制限付き窓**（超過ごとに再警告）。延長=「猶予を与える」、拒否=「停止」という運用意味を UI ラベルに反映。値は **2026-12-11 baseline で正式確定までの暫定**（人間承認前）。
- **開発論点（Project Manager へ提起）**: 検証は既存スクリプト様式に倣い `scripts/usage-check.ts` を常設（CI 追加）。既存の遅延完了（非 running 中の complete → `cancel_requested`＋open interaction キャンセル）の PH5 セマンティクスは維持し、テストは直接 SQL で保留コマンドを差し込み自動進行停止を検証。

### 実装内容

- `db/migrations/006_usage_ledger.sql`（新規）: `usage_records`（metric は 3 種 CHECK・evidence jsonb）、`interaction_requests.resolved_at`、`agent_definition_versions.max_active_minutes`（0=無制限・CHECK 0〜1440）、`sessions.limit_extension_until`。`src/server/db.ts` に登録し、seed の engineer に暫定 15 分を付与（冪等 UPDATE）。
- `worker/process.ts`: claim クエリに上限超過セッションの判断系除外を追加／interaction 解決時に `resolved_at` ＋ `intervention` 台帳（待機秒を evidence へ）／`request-usage-limit-*` の allow で 15 分猶予窓／セッション完了時 `active_seconds` 台帳／新規 `enforceUsageLimits()`（超過検知→警告 interaction＋`waiting_approval`＋`limit_reached` イベント＋監査 `usage_limit_exceeded`）。`worker/index.ts` は毎ループで呼出。
- `src/app/api/v1/sessions/[id]/tool-calls/route.ts`: Tool 提案時に `tool_call_proposed` 台帳。
- `src/app/api/v1/usage/route.ts`（新規）: 利用量サマリ＋AT33 結果指標（UC01 完了率・介入平均待機・追跡完全性）。token・費用は `null + unmeasured`。
- ダッシュボード: 枠セクションのサブタイトルとセッション詳細「利用量」行に利用量を表示（未取得時は明記）。
- `scripts/usage-check.ts`（新規）・`package.json` `test:usage`・CI step 追加。

### 検証（PR 前にローカルで全件再実行）

- `usage-check`（`npm run test:usage`）通過: ① 回答 1 件→intervention 台帳＋resolved_at＋待機秒 ② Tool 提案→`tool_call_proposed` 計上 ③ 稼働 2 時間遡上→警告 1 件・`waiting_approval`・監査 1 件・**保留コマンドは自動進行せず pending**（claim 除外） ④ 「15分延長」→猶予窓付与→保留コマンドが処理され、以後の complete も証拠付き完了＋`active_seconds` 計上 ⑤ deny→`blocked`・猶予窓なし ⑥ usage/dashboard API: 介入 4 件・token/費用は null＋unmeasured・UC01 完了率と追跡完全性 100%・警告セッション 2 件。
- 既存回归: typecheck ✓・vitest 24 件 ✓・`test:workflow`/`test:interaction`/`test:events`/`test:fault` ✓・`test:e2e` 10 件 ✓（ローカル Chrome channel。同梱 Chromium のダウンロードが環境的网络で不完全だったため `E2E_BROWSER_CHANNEL=chrome` で代替実行。CI では公式 Chromium で実行）。

### 論点・残課題

- 上限値（engineer 15 分・猶予 15 分）は **PM 模擬一任による暫定**。2026-12-11 baseline での正式値は PO・CEO の人間承認で確定（P13 継続）。
- 費用上限は token/費用が構造的に未取得のため**未実装のまま継続**（実 provider 接続後に計測→強制の順）。未取得の 0 化はしない。
- PH7 ACL/保持方針提案（`docs/ph7-acl-retention-proposal.md` §3）は引き続き**承認待ち**。P16/P19 は未実装のまま PH8–10 の進行に非ブロッキング。

## 2026-11-27: PH9 実装（子エージェント検知・隔離・AT13・Issue #8）

### 4人模擬協議記録（CTO・Product Manager・Project Manager・開発者）

- **技術論点（CTO へ提起）**: 検知方式（Adapter 申告フック vs 実行監視）と契約試験の合格基準。結論: 実行監視はモック環境で観測対象がなく、実 runtime でも OS レベル監視は環境依存で契約試験が成立しないため却下。**Adapter 申告を検知の正本**とし、`child_agents` 能力ゲートで契約強制。実行監視による申告漏れ監査は実 runtime 領域として #36 に引き継ぎ。隔離単位は Q03 裁定（Session）を踏襲。隔離判断待ちの間にトランザクション内で例外を投げると拒否記録までロールバックされる問題を開発者指摘から修正（拒否事実をコミットしてからマーカー経由で 409 を返す設計。PH5 の tool-calls ルートと同パターン）。
- **業務論点（Product Manager へ提起）**: allow 判断の恒久化可否。結論: allow は**当該イベントのみの都度根拠**とし、恒久的な子発生許可は Agent 定義のホワイトリスト改訂（承認ゲート経由）でのみ可能。UI は PH9 ではセッション詳細のイベントフィード＋既存 permission モーダルで判断可能とし、専用管理 UI は未実装（要否は PH10 以降の判断）。
- **開発論点（Project Manager へ提起）**: deny 時の「新規起動停止」の実現範囲。結論: deny は既存 deny 経路でセッションを `blocked` とし自動進行を停止。判断未完了中は同一セッションの子発生報告を `refused_while_isolated` 記録＋409 で拒否（AT13 の「新規起動停止」をモック契約レベルで充足）。scope は Issue #8 の通りモックレベルまで。
- **P02 契約試験合格基準（PH9 入口）**: ①能力表が全 provider×全能力で欠損なく定義 ②`supported` は契約試験済みセルのみ（mock 7 項目。usage は HR14-05 で unsupported 維持）③`scripts/contract-check.ts` 全シナリオ緑。**基準確定は模擬協議の提案であり人間承認前**。

### 実装内容

- `db/migrations/007_child_agent_isolation.sql`（新規）: `agent_definition_versions.allowed_child_agents`（TEXT[]・デフォルト空）と `child_agent_events`（state は detected/isolated/human_allowed/human_denied/refused_while_isolated の CHECK・UNIQUE(session_id, child_ref)）。`src/server/db.ts` に登録。
- `src/app/api/v1/sessions/[id]/child-agents/route.ts`（新規）: 子発生報告の受付。セッション稼働状態チェック→provider の `child_agents` 能力ゲート（非 supported は 409）→同一 `child_ref` 再報告の冪等返却→判断未完了中なら拒否記録＋409（`isolationInteractionId` 同梱）→ホワイトリスト内は `detected`（根拠=`definition:<定義版ID>`）、それ以外は `isolated`＋permission interaction `request-child-*` 作成。
- `worker/process.ts`: 判断解決時に `request-child-*` 由来コマンドを特別処理。allow→`human_allowed`＋根拠=`decision:<判断ID>`＋自動進行再開、deny→`human_denied`＋`blocked` 維持。`child_agent_decision` イベントと監査 `child_agent_decision_applied` を記録。
- `src/contracts/agent-adapter.ts`: mock の `child_agents` を `unsupported`→`supported` に更新（根拠: 契約試験常設）。単体テストに能力表 completeness と「非 mock provider は `supported` を持たない」不変条件を追加。
- `src/contracts/workflow.ts`: `childAgentReportSchema` と定義スキーマの `allowedChildAgents` を追加。`src/app/api/v1/agent-definitions/route.ts` で保存・監査に反映。
- `scripts/contract-check.ts`（新規）・`package.json` `test:contract`・CI step「Adapter contract check」追加。

### 検証（PR 前にローカルで全件再実行）

- `contract-check`（`npm run test:contract`）通過: ①能力表 completeness と非 mock の発火禁止 ②ホワイトリスト内=検知のみで継続・根拠記録・冪等再報告（同一 ref でレコード増分なし）③根拠なし=即隔離＋判断 interaction 開放＋セッション稼働維持 ④判断未完了中の追加子=拒否記録＋409 ⑤能力ゲート（非 supported provider の報告拒否）⑥allow で都度根拠付与＋再開、同種 2 件目は依然隔離 ⑦deny で `blocked`・以後の報告拒否 ⑧complete→`completed`＋枠解放＋解放後報告拒否。
- 既存回归: typecheck ✓・vitest 26 件 ✓（+2）・`test:integration`/`test:workflow`/`test:interaction`/`test:events`/`test:usage`/`test:fault` ✓・`test:e2e` 10 件 ✓（`E2E_BROWSER_CHANNEL=chrome`。CI では公式 Chromium）。

### 論点・残課題

- 検知方式（Adapter 申告正）と契約試験合格基準は**人間承認前**の暫定契約。実 runtime での実行監視監査（申告漏れ検知）は Issue #36 で設計し PH10/以降で扱う。
- 子エージェント管理 UI（ホワイトリスト編集画面等）は未実装。定義 API では設定可能。
- Issue #8 の出口条件（#8 close・選択 runtime の契約試験実施・未検証能力の無効維持）はモック契約レベルで充足。実ランタイム契約試験は Issue #25・PH10 の実 runtime ゲート側の継続。

## 2026-11-27: PH10 準備（モックレベルの G3 準備・実環境ゲートは人間承認待ちで停止）

### 方針と境界（正直記録）

開発指示書 PH10 の出口条件は「AT/HR 該当 Must の**実環境**合格」「G3 出口項目（対象版の契約試験、障害注入、Limited preview、rollback／kill switch）の**実環境での実施記録**」「残存リスクの人間承認」。**これらは実ランタイム選定の最終承認・接続範囲・認証情報の準備（＝PH10 入口条件の人間承認・人間作業）なしには成立しない。** モック環境で実環境の出口条件を代替することはできないため、本 PH では**モックレベルで可能な準備のみ実施**し、実環境ゲートは Issue **#40** として起案・保留する。ここを「完了」と誤認させないことが最重要と判断した（CTO 模擬協議結論）。

### 模擬協議（CTO・PM）

- **CTO**: キルスイッチは「自動進行のみ停止」が正しい。人間承認・回答 API を止めると、止めたこと自体の事後処理（保留中セッションの人間判断）ができなくなる。PH8 の使用量上限と同じ二層哲学（停止は自動進行にのみ作用）。発動状態は ヘルスエンドポイントで可視化する。
- **CTO**: 保留中の commands/outbox は無傷で保持し、解除後に自動再処理させる。「止めた間に消える」是最悪。CI スクリプトで毎回の回帰保証を入れる。
- **PM**: ロールバックはアプリ（revert・フォワードオンリー迁移）、エージェント定義（P15 旧版再アクティブ）、データ（原則不可・隔離運用）の3経路を分けて手順書化。Limited preview はモックに相当物がないため G3 台帳で ✂（未着手）のまま正直に出す。
- **PM**: Issue #25 は点検の結果すでに解決済み（DDL・UI・API・テストすべて `changes_requested` 統一済み）と判明。証拠を添えてクローズした。

### 実装内容

- `src/server/kill-switch.ts`（新規）: 環境変数 `AGENTSTACK_KILL_SWITCH`（`1`/`true`）を**呼び出しごとに読み取り**。発動中はワーカーの claim（`processOne` 入口でも防御的に停止）、タスク起動 API は 503。人間系 API は開いたまま。
- `worker/index.ts`: ループ毎に発動判定、状態遷移をログ出力、`/api/v1/health` に `killSwitch` と `running: "claiming_halted"` を公開。
- `src/app/api/v1/tasks/[id]/start/route.ts`: DB アクセス前に 503 ガード。
- `scripts/kill-switch-check.ts`（新規）＋ `package.json` `test:kill` ＋ CI step「Kill switch check」: 発動中の claim 停止（保留コマンドは pending のまま）、起動 API 503、解除後の自動再開（delivered_observed 到達）と 202 受理を検証。
- `docs/runbook-rollback.md`（新規）: キルスイッチ発動/解除、アプリリリース revert、エージェント定義 P15 ロールバック、データ原則、検証チェックリスト。
- `docs/g3-evidence.md`（新規）: G3 項目別のモック証拠（PR・CI スクリプト）と実環境未実施項目の台帳。

### 検証

- `test:kill` 通過（発動中 claim 停止・保留コマンド無傷・解除後再開・起動 API 503→解除後 202）。
- 既存回归: typecheck ✓・vitest 26 件 ✓。CI に test:kill を追加し PR で GREEN を確認予定。

### クローズ・起案

- **Issue #25 クローズ**（2026-11-27）: `changes_requested` は migration 003 L45・dashboard・reviews/start/dependencies ルート・workflow-check L165 で統一済みと確認（クローズコメントに証拠列挙）。
- **Issue #40 起案**: PH10/M3 実ランタイムゲート。ブロッカー（実ランタイム最終承認・接続範囲・認証情報・M2-H 確認・Limited preview 計画承認）と実施タスク一覧を明記。#36 と連動。

### CI フラつき対応（#41）

- PR #41 の CI 1 回目attemptで「Fault injection check」が失敗（子プロセスが outbox を 20s 以内に claim できず）。再実行では成功するため、既存のフラつきと判別（本 PR の変更とは無関係）。原因は CI コールドスタートで `fault-injection-child` の単発 claim が 1 回空振りすると即終了してしまうこと。
- 対策: 子を「1 件処理できるまで 100ms 間隔で再試行」に変更、親の claim 待ちを 20s→40s に拡大。親はハング中に必ず SIGKILL するためシナリオ意味は不変。ローカル再実行で通過確認済み。

### 残課題（実環境ゲート＝#40 に集約）

- 実環境での契約試験／障害注入／kill switch 訓練／Limited preview 実施記録、残存リスクの PO・CEO 承認。
- 実行監視・lease/fencing 実環境適用（#36）。PH7 ACL/retention 提案 §3 への回答未達（P16/P19）。P13 数値は 2026-12-11 まで暫定。

## 追加決定記録（2026-11-28）

### 実ランタイム方式: ホスト型接続（Q02 後続・#40 ブロッカー1 部分解消）

- **決定: Takashi Inaba（PO・CEO）2026-11-28** — 実接続の方式は**ホスト型接続**。根拠: 「ローカル LLM 実行環境である Strata なども OpenAI 互換のエンドポイントを提供できるため、特定の外部クラウドに依存しない」。
- CTO 技術ノート（記録として併記）:
  - エンドポイントが**LLM 推論のみ**（chat/completions 互換）を提供する場合、エージェント実行ループは AgentStack 側にある。人間承認・取消の境界は AgentStack に残るため HR13/HR14 リスクは低く、契約試験は能力表 4 項目（tool 実行／状態通知／取消／費用申告）と HR13 境界（Provider 側 Approve が効かないこと）をそのまま合否条件に適用できる。
  - エンドポイントが**エージェント級の自律実行**（プロバイダー側で自動進行）を含む場合、「Provider 側に自動承認がない」ことが契約試験の必須 PASS 条件になる（HR13）。
- **ブロッカー1 の残りの必要事項**: 対象ランタイム名＋バージョン（Strata 等の対象版）、接続範囲・認証情報の扱い、能力申告、費用上限（P13 暫定値の実値）、契約試験合否基準の承認。

## 追加決定記録（2026-11-28 第2弾・#40 ブロッカー1）

### 確定（PO・CEO Takashi Inaba, 2026-11-28）

| 項目 | 決定 |
|---|---|
| 1. 対象ランタイム | **オンプレの Strata（最新バージョン）** ※契約試験実施時点のバージョン番号を固定して記録する |
| 2. 認証 | **API キー認証**。実装方針案: 環境変数のみ（リポジトリ非保持）、ログ・監査イベントにキー値を記録しない、スコープ最小のキー、失効時はキルスイッチ発動→キー再発行（この運用詳細は CTO 提案＝人間承認前） |
| 4. 費用上限 | **オンプレ LLM のため金銭費用の上限は設けない**。ただし PH8 の時間制約（max_active_minutes）と token 量記録は運用監視目的で維持（課金目的ではない）。cost 未取得を 0 で偽らない方針（HR14-05）は不変 |

### 提案中（人間承認待ち）

**3. Strata の能力宣言（`strata_onprem` provider 新設想定・8 能力）**

| 能力 | 初期宣言 | 根拠・検証方法（契約試験で確定） |
|---|---|---|
| start / answer / approval_decision / complete | conditional | 実行ループは AgentStack 側。承認系は Provider に bypass 経路なし＝HR13 成立を契約試験で検証 |
| tool_call | conditional | Strata が OpenAI 互換の function calling を返せるか。可→supported、不可→tool_call 要タスクは起動拒否 |
| reconcile | conditional | リクエストのステートレス性・再送冪等性を実環境で検証 |
| child_agents | unverified→試験後 | Adapter 申告フック（PH9 設計）を Strata アダプターでも実装。申告漏れ監査は #36 |
| usage | conditional | OpenAI 互換レスポンスの `usage` フィールド（token 数）が返るか。cost は on-prem で該当なし→cost は「未取得」で記録 |

※現行政策どおり、契約試験で緑になったセルのみ `supported` に更新する（PH9 基準②）。
**5. 契約試験の合否基準（#40 実施前に承認）**

1. 能力表の completeness（strata × 8 能力の欠損なし）
2. 必須 PASS: ①function calling（tool_call）／②`usage`（token）／③取消＝client 側 abort 後の台帳整合性／④タイムアウト・結果不明・順序逆転の実環境障害注入／⑤HR13＝Provider 側 Approve 経路なし＋無権限 actor の判断 API 拒否／⑥HR14-05＝usage 未取得を 0 にしない
3. `scripts/contract-check.ts` に strata シナリオ追加・CI 緑
4. 以上全項目 PASS ＋残存リスクの PO 承認で合格とする

## 決定記録（2026-11-28 第3弾・#40 ブロッカー1 解消）

- **提案3（Strata 能力宣言表）と提案5（契約試験の合否基準）を提案どおり承認** — Takashi Inaba（PO・CEO）2026-11-28。
- これにより **#40 ブロッカー1（実ランタイム選定の最終承認）は解消**。実務上は引き続き、能力表の各セルは契約試験の緑セルのみ `supported` に更新する（承認＝基準への準拠であって、strata の各能力を事前 supported にしたことではない）。
- 残るブロッカー: #2（Strata エンドポイントのワーカー環境からの到達性、API キーの保管先・ローテーション運用）、#3（M2-H ゲート充足確認）、#4（Limited preview 計画承認）。

## 決定記録（2026-11-28 第4弾・#40 ブロッカー2 解消）

**接続範囲・認証情報の準備（PO・CEO Takashi Inaba, 2026-11-28）**:

| 項目 | 決定 |
|---|---|
| ネットワーク到達性 | Strata エンドポイントは**公開 URL・HTTPS** で到達可能にする |
| API キー注入（開発） | `.env` / Docker Compose の環境変数で注入（現行方針どおりリポジトリ非保持） |
| API キー注入（本番） | **Azure Key Vault／AWS Secrets Manager** に保存し、**AgentStack ランタイムのマネージド ID** で取得 |
| ローテーション運用 | 現時点では検討不要 |

CTO 技術ノート:
- 公開 HTTPS 化に伴い、契約試験前に TLS 終端（証明書有効）とキー漏えい非ログ検証（監査イベント・ログにキー値を書かない）を必須確認項とする。ゼロトラスト方針（Q04: リクエスト毎認証・最小権限）は内部境界で維持。
- Key Vault/Secrets Manager＋マネージド ID への実際のシークレット統合は本番構築タスク（#40 の実環境実施範囲）。開発・契約試験は環境変数注入で先行可能。

## 決定記録（2026-11-28 第5弾・#40 ブロッカー3 解消）

**M2-H ゲート充足確認（PO・CEO Takashi Inaba, 2026-11-28）**: 提示内容を確認し**充足を承認**。根拠:

- R0 承認: Q01〜Q07 の判断が 2026-11-27 に解消済み（r0-approval-support.md 判断欄）。Issue #17 として運用してきた R0 承認工程は終了扱いとする。
- M2 基盤: PH1〜PH6 の実績（状態マシン・台帳・冪等コマンド・E2E・CI）が main に統合済み。
- M2-H（汎用ハーネス最小契約とモック検証）: PH3 のモック最小実装＋ PH9 の共通 AgentAdapter 契約・能力表・契約試験（`test:contract` CI 緑）で成立。旧 §13 の M2-H 後半チェックリスト（実 runtime 向け）は計画どおり PH10（#40）で消化する。
- これにより **#40 ブロッカー3 解消**。残ブロッカーは **#4（Limited preview 計画承認）のみ**。

## 決定記録（2026-11-28 第6弾・#40 ブロッカー4 方針確定）

**Limited preview 対象ユーザー定義方式（PO・CEO Takashi Inaba, 2026-11-28）**: **Entra ID のセキュリティグループ**で定義可能にする。

- CTO 実装方針案（人間承認前）: 実認証は Entra ID OIDC。ログイン時の `groups` クレーム（または Microsoft Graph 照会）を actorId の Project/role マッピングに利用し、PH7（#11）の role ACL に接続。preview 参加可否は「指定グループの所属」で判定する。
- 運用開始前の確定事項: 具体的な対象グループ（グループ名または OID）、preview 期間・対象範囲。これらは #40 の実施直前まで継続確認事項とする。

## 決定記録（2026-11-28 第7弾・#40 ブロッカー4 方式確定と Strata 実装着手）

**IdP 連携方式（PO・CEO Takashi Inaba, 2026-11-28）**: 上流 IdP は SAML 連携を想定した上で、**方式 (a) Entra ID を IdP ゲートウェイとする構成**を承認。

- 上流 IdP → Entra ID へ SAML フェデレーション、Entra ID → AgentStack は OIDC（グループクレーム付きトークン）
- ユーザー→グループ割当 = IdP 側、グループ→ロールマッピング = AgentStack 側、ロール→LLM プロバイダ許可リスト = AgentStack（fail-closed）
- グループ→ロール→LLM 許可リストの詳細設計・実装は **#48** で管理（PH7 ACL 拡張、監査ログ、契約テストマトリクスを完了条件とする）

**Strata プロバイダ実装着手（PO 承認済みの範囲で実施）**:

- 能力表に `strata_onprem` を追加（承認済み初期値: start/answer/approval_decision/complete/tool_call/reconcile/usage = conditional、child_agents = unverified。実契約試験 PASS もって supported へ更新する）
- `src/contracts/strata-client.ts`: OpenAI 互換の最小クライアント（API キー非ログ・タイムアウト/中断対応・失敗時は例外で outcome_unknown 経路に委ねる）
- `scripts/strata-contract-check.ts` + `npm run test:contract:strata`: 合否基準①能力表 completeness、②必須 PASS（function calling / usage token 非ゼロ / abort 意味論）を確認するプローブを実装。環境変数 `AGENTSTACK_STRATA_BASE_URL`/`AGENTSTACK_STRATA_API_KEY`/`AGENTSTACK_STRATA_MODEL` 未設定時は SKIPPED（exit 0）
- CI に Strata probe ステップを追加（未設定環境では自動スキップ）
- 実契約テスト（HR13 自動承認なし・実フォールト注入・残余リスク PO 承認を含む④）は Strata エンドポイント URL とテスト用 API キーの提供後に実施

**CI 補足**: PR #47（第6弾ドキュメント）で e2e resilience テスト 1 件が flakes（docs のみの変更）。再実行で緑を確認しマージ（main 5712b8f）。同じ resilience テストが PR #49 でも再発したため、送信成功後の状態反映待ちタイムアウトを 20s に拡大する e2e 強化を同 PR に含めた（ローカル e2e 10 件緑）。

## 実測記録（2026-11-28 第8弾・#40 Strata 実環境契約プローブ初回実施）

PO より Strata エンドポイント（公開 HTTPS・OpenAI 互換）と API キーの提供を受け、`npm run test:contract:strata` を**実環境に対して初回実行**した。

| 項目 | 値 |
|---|---|
| エンドポイント | `https://unnecessary-payments-wesley-merchants.trycloudflare.com/v1`（Cloudflare 一時トンネル） |
| 検出モデル | `qwen3.8-flash-next-unsloth-ud-q2_0`（1 モデル） |
| 認証 | API キー（Bearer）— 成功。キー値はどのログ・ファイルにも非記載 |

**プローブ結果（PASS=6 / FAIL=0 / SKIPPED=1）**:

| 検査 | 結果 | 観測値 |
|---|---|---|
| 能力表 completeness（①） | PASS | strata_onprem × 8 能力が欠けなく定義 |
| 疎通＋認証 | PASS | `/models` で 1 モデル取得 |
| start（基本 chat） | PASS | `finish_reason=stop`、内容返却 |
| tool_call（function calling・②必須） | PASS | `calculator` を tool_calls で呼出 |
| usage（token 非ゼロ・②必須） | PASS | 例 `prompt=55, completion=28, total=83`（0 偽装なし・HR14-05 準拠） |
| abort／timeout 意味論 | PASS | クライアント側中断が期待どおり機能 |
| reconcile / answer / approval_decision / complete / child_agents | SKIPPED | AgentStack ライフサイクル接続後の試験が必須（次工程） |

**能力表の更新（実測根拠のみを反映）**: `start`・`tool_call`・`usage` を **supported** に更新。`answer`・`approval_decision`・`complete`・`reconcile` は ライフサイクル経由の実測未了のため **conditional** 維持、`child_agents` は **unverified** 維持。単体テスト・契約チェック（`test:contract`）には「strata_onprem の supported は実測 3 能力のみ」という不変条件を追加し、未実測能力の発火を構造的に禁止した。

**合否基準の現状**: ① 充足／② function calling・usage・abort は充足、**HR13（プロバイダ側自動承認なし・非特権 actor の拒否）と実環境フォールト注入（タイムアウト・outcome_unknown・順序逆転）・台帳整合性は未実施**／③ CI 組込み済み（未設定環境は SKIPPED）／④ 残余リスクの PO 承認は未実施。

**CTO 技術ノート（次工程）**:
- trycloudflare は**一時トンネル**であり preview 運用には固定の公開 HTTPS エンドポイント（正しい TLS 証明書）が必要。トンネル切断は契約試験の FAIL ではなく「環境未提供」として扱う。
- HR13・フォールト注入試験には Strata を AgentStack ライフサイクル（start→answer→complete）へ実際に接続するアダプタ実装が前提。これの着手順: アダプタ実装 → HR13 試験 → フォールト注入 → ④ 残余リスク承認 → preview 開始。
- 開発用キーはチャット経由で共有されたため、**preview 前のローテーションを推奨**（PO 決定「現時点では検討不要」は運用前提の維持として尊重しつつ、開発専用シークレットとして区別する）。認証情報は gitignore 済みの `.env.local` にのみ保持。

---

## 第9弾：IdP 連携までの管理者アカウント限定ログイン（2026-11-28／PO 承認）

### 背景・論点

- PO 指示「IdP 連携前までは、管理者アカウントでのみ AgentStack へログインできるようにしてください」は、PH10 #40 の実運用化（Strata 接続済み・M2-H ゲート充足）と #48（Entra ID / SAML グループ → ロールマッピング）の実装が先行していたため、その間隙を埋める過渡的なアクセス制御として受け取った。
- 現状の実装は「モック認証のみ」であり、production では全 API が 401 で全拒否になる一方で、**トップページ（ダッシュボード）はログイン UI を持たず、そのままでは誰も運用できない**状態だった。この状態を「安全だが不使用」のまま置いてよいか、それとも最小限のログイン機構を置くかが実装上の論点。
- 認証方式の選択肢は (A) 環境変数 IP / パスワード照会でゲートする簡易ロック（ミトン）、(B) ログインページ＋Cookie セッション＋監査の最小ログイン、(C) OIDC/SAML を前倒し実装（#48 と範囲重複）。

### 4人協議（CTO / プロダクトマネージャー / プロジェクトマネージャー / 開発）

- CTO（技術方針）:
  - (A) の簡易ロックは「認証情報の扱いが曖昧なまま本番に置かれる」「監査イベントが作れず HR13/HR14 の証跡要求を満たせない」として却下。(C) は #48 の本題であり範囲重複になるため、過渡措置としては不適と判断。
  - (B) を採用。実装方針は Next.js の既存 API（Route Handler + Server Component + Cookie）だけで構成し、追加ライブラリ・外部 IdP SDK を持ち込まない。
  - **Next.js 16 では middleware は proxy（`proxy.ts`）に改名**されており、公式ドキュメントは「proxy を使ってはならないケース」としてセッション管理を明示している。よって **proxy は使わず**、認可判定は Route Handler 側（`getLocalActor(request)`）で Fail Closed に置き、UI はログイン済み/未ログインの両状態を Server Component で描き分ける方式にした。プロキシによるリダイレクト頼みの認証は行わない。
  - パスワードは**平文を DB・リポジトリ・ログに一切置かない**。scrypt（N=16384, r=8, p=1, 32byte）＋ランダムソルトのハッシュのみを `AGENTSTACK_ADMIN_PASSWORD_HASH` で受け取る。セッションは `AGENTSTACK_SESSION_SECRET` による HMAC-SHA256 署名付き opaque token を HttpOnly / SameSite=Lax / Path=/ の Cookie に格納し、署名検証は `timingSafeEqual`。ユーザー名比較もタイミング差を減らすためハッシュ計算を条件なしに実行する。
  - セッション署名シークレットが未設定・短すぎる場合はログインを 503 とし、認証系が不完全な状態で API を開かない（Fail Closed）。
- プロダクトマネージャー（業務・UX）:
  - トップ画面は「未ログイン＝ログインフォーム」「ログイン済み＝ダッシュボード＋上部に current actor とログアウト」の 2 状態のみ。権限エラーの分岐を増やさない。
  - ログイン成否は `audit_events` に `auth.login` / `auth.login_failed` として記録し、既存の監査イベント API から閲覧可能にする（承認証跡と同じ運用に寄せる）。
  - ブルートフォース対策として**同じ IP・ユーザー名で 15 分以内に 5 回失敗すると 15 分間ロック（429）**を要求。管理者 1 名の運用で失敗ロックで自分自身が締め出されるリスクは、再試行までの時間と成功時クリアで許容可能と判断。
  - セッション有効期限切れ時の自動リダイレクトは実装しない（過渡措置として明文化）。有効期限は既定 12 時間。
- プロジェクトマネージャー（計画・証跡）:
  - これは**#48 による Entra ID / SAML グループ連携までの暫定措置**であり、「認証が整った」とは記録しない。#40 の runtime プロンプト（「あなたは唯一の管理者アカウントです」）との整合を取り、監査の actorId は `admin:<username>` 形式で区別できるようにする。
  - ローカル開発・E2E・CI は `MOCK_AUTH_ENABLED=true` の既存経路を維持し、第8弾までのテストを破壊しないこと。production では `MOCK_AUTH_ENABLED` が true でも常に無視されることを条件にする。
- PO（人間判断）:
  - 上記のうち **(B) ログインページ＋Cookie セッション** を承認。アカウント数は**1 名（PO 本人のみ）**を指定。

### 実装（承認後）

- `src/server/auth.ts`:
  - `verifyAdminCredentials()`（scrypt 検証）、`signSession()` / `verifySessionToken()`（HMAC 署名セッション）、`loginAttemptAllowed()` / `recordLoginFailure()` / `clearLoginThrottle()`（試行制限）、`sessionConfigured()`、`actorFromSessionCookieValue()`、`getLocalActor(request)` を追加。
  - 解決順は **有効なセッション Cookie → 環境変数の管理者アカウント → モック Actor（development/test かつ `MOCK_AUTH_ENABLED=true` のみ）**。production ではモック経路に到達しない。
- API: `POST /api/v1/auth/login`（Zod 検証・試行制限・監査記録・Set-Cookie）、`POST /api/v1/auth/logout`（未認証でも 200 の冪等）、`GET /api/v1/auth/session`（未ログインは 401）。
- UI: `src/app/page.tsx` を Server Component 化し Cookie から初回 actor を解決。`src/components/auth-gate.tsx`（未ログイン＝`LoginForm`、ログイン済み＝セッションバー＋`AgentStackDashboard`）、`src/components/login-form.tsx` を新規作成。既存 21 個の Route Handler の `getLocalActor()` 呼び出しを `getLocalActor(request)` に更新。
- 運用支援: `scripts/generate-admin-credentials.ts` と `npm run auth:generate -- <username>` を追加（ハッシュ・一時パスワード・`AGENTSTACK_SESSION_SECRET` を標準出力）。認証情報の扱いと生成手順を `.env.example`・README・基本設計書に記載。

### 検証結果

- `npx vitest run src`: **43 tests passed**（auth 単体 19 件。署名改変拒否・期限切れ・別 secret 拒否・scrypt 失敗・試行制限 6 回目 429・成功後クリア・production ではモック無視 を含む）。
- `npm run typecheck`: passed。`npm run build -- --turbopack`: passed（`/api/v1/auth/{login,logout,session}` が動的 ƒ として登録）。
- `E2E_BROWSER_CHANNEL=chrome npm run test:e2e`: **10 tests passed**（モック認証経路を維持し、第8弾までの E2E を全て維持）。
- `npm run test:usage`: passed（`getLocalActor` シグネチャ変更追従）。
- **本番モード実機検証**（`next build` → `NODE_ENV=production npx next start`＋PostgreSQL、管理者環境変数を注入）で以下を実測し、全項目 PASS:
  1. 未認証でダッシュボード API → **401**（モック actor の漏れなし）
  2. 未認証でトップページ → ログインフォーム表示
  3. 誤パスワード → **401**、`audit_events` に `auth.login_failed`（actorId=`anonymous:po-admin`）
  4. 正パスワード → **200**＋`agentstack_session` Cookie 設定
  5. Cookie 付きでダッシュボード API → **200**（actorId=`admin:po-admin`）
  6. Cookie 付きでトップページ → ダッシュボード表示・ログインフォームなし
  7. `GET /api/v1/auth/session` → ロール approver / actorId を返却
  8. logout → **200**・Cookie 削除
  9. logout 後のダッシュボード API → **401**
  10. 誤パスワード 5 回 → 6 回目 **429**（試行制限）、監査は失敗ごとに記録（計 6 件）
- 生成した認証情報は gitignore 済みの `.env.local` のみに設定し、リポジトリへはハッシュもシークレットもコミットしていない。

### ゲート判定

- PH10 の過渡運用に必要な「管理者以外ログイン不可」は満たす。**認証基盤の完成とみなすゲート（#48）は未充足のまま**。次のゲートは #48 の Entra ID / SAML グループ→ロールマッピングで、これが実装された時点で本ログイン機構は置き換え・削除する。
- 残す既知の制限（明示）: ① 多端末で同時セッションを持てるが監査の actorId は同一、② パスワードローテーション機能なし（`auth:generate` 再実行で環境変数を差し替える運用）、③ セッション失効時の自動ログアウトなし、④ ログアウト以外にセッション.revocation（即時失効）機構なし。#48 でこれらも IdP 側機構に置換する予定。
- README ブラッシュアップ（PO 指示、2026-11-28）: Microsoft 公式リポジトリの様式に寄せ、**バッジ（CI/Node/Next/PostgreSQL）→ 冒頭 IMPORTANT コールアウト → 目次 → このプロジェクトでできること（機能・実装箇所・検証コマンドの対応表）→ 開発の現状 → 前提条件（表）→ クイックスタート（番号付き手順）→ 環境変数表 → 認証とアクセス制御 → ビルドとテスト（表）→ CI による検証 → リポジトリの構造（表）→ 制約と既知の問題（未解決 Issue 表を含む）→ 開発への参加 → ドキュメント（書き分けルール）→ ライセンス**へ再構成。あわせて次の実態修正を実施: ① 旧「CI 側 Chromium の合格記録は最初の GREEN ランまで未了」の表記を削除（PH6 PR #23 run 45934638404 以降 CI 側 Chromium で継続合格しているため）、② 子エージェント隔離の検証箇所を実測の `src/contracts/agent-adapter.test.ts`（能力ゲート）へ修正、③ Strata 契約プローブと kill switch の実行手順を表へ追加。文書の書き分けルール上、README は手順・構成の説明のみ保持し、ゲート状態の正本は開発進捗書／Issue とした。

## 第10弾：README の UML アーキテクチャ図とドキュメント・PR ゲートのスキル化（2026-11-29／PO 承認）

### 背景・依頼

- PO 指示①（2026-11-29）: 「README にアーキテクチャ図を挿入（**標準 UML** で表現）。永続化を想定する DB・ストレージは **PaaS** を採用、Web・API は**コンテナ**で機能提供する。CTO エージェントのレビュー指摘がなくなったら PR 作成可。CTO エージェントは本指示で懸念すべき事項があれば積極的に助言。計算リソース・時間は気にせず十分に推論。スキル化すべきものは別途スキルファイルのみの PR を作成」。
- PO 指示②（同日）: 本進捗書を更新し、**PMO エージェントのレビューで指摘事項がなくなるまで反復**のうえ PR 作成、問題なければマージ後にブランチ削除。併せて PR 関連作業をスキル化。

### 技術判断（CTO ゲートとの往復で確定）

- **Mermaid では UML 配置図が描けない**（mermaid 10.6.0／11.17.2／12.4.0 の公式ディストリビューションを調査し UML 系図に deployment 表現がないことを確認）。よって図は **PlantUML で UML 配置図として起案し、レンダリング済み PNG と puml 正本をコミット**して README に表示する方式とした（SVG は検証時の中間生成物でコミットしない。再生成手順は README 記載の Java 11 以上（Temurin）＋plantuml.jar のみ。本作成環境は graphviz を導入済みのマシンでレンダリングしたため、UML 配置図に graphviz が必要かは切り分けておらず、実測は Issue **#59** で追跡中）。先行 PR **#53**（2026-11-29 マージ、squash `9a560d1`）で design.md §1/§5 に Mermaid 構成図が追加されており、UML 配置図は README 側へ併存する形とした（design.md の Mermaid はそのまま保持）。
- UML 配置図の表記規約（CTO レビューで確定）: コンテナ実行環境（web/worker/dev server）は `node <<execution environment>>`、PaaS DB は `database <<database>>`、コンテナイメージは `artifact <<container image>>`（ACR に格納し `配置（デプロイ）` エッジ）、**未定義ステレオタイプ（`<<PaaS>>` 等）は使わず PaaS はラベルテキストで表記**。通信エッジはノード間のみ。
- 本番構成は design.md §5 の**参考案**に合わせて Azure（Container Apps Environment を **VNet 内**に置き PostgreSQL Flexible Server／Key Vault と VNet・Private Endpoint で接続）を描写。AWS 等価案（Amazon ECS/Fargate＋RDS for PostgreSQL＋Secrets Manager）も README に併記。**PaaS の具体的採用は未決定**で、確定には別途人間判断が必要（設計 Q05 はストレージ選択の論点ではないため、本図は決定済みを装わない書き方にした）。ローカル開発環境図は Docker Compose（web/worker/postgres）＋将来のコンテナ移行を表現。
- 用語: 「UML 部署図」は標準日本語でないとして却下、**「UML 配置図」**に統一（README・design.md）。ただし puml のヘッダコメントと `title` ディレクティブは旧表記「UML デプロイ図」が残存しており、`title` はコミット済み PNG に描画され**README 表示上も旧称が見える**。puml 修正＋PNG 再生成まで含む是正「アーキテクチャ図の用語残存是正・README 再生成前提の graphviz 要否実測・図の目視確認」を Issue **#59**（次の docs PR で実施）として起票。

### 実施とレビューゲート

| PR | 内容 | 成果物 | ゲート |
|---|---|---|---|
| #56 | README「アーキテクチャ」節・目次追加、design.md §1/§5 相互参照、用語統一 | squash `daac564`、`docs/images/architecture-{local,production}.puml/.png` | **CTO エージェント 5 ラウンド**（R4 で APPROVE→用語是正コミット `18b8ca2` 後の R5 再確認 APPROVE。PR #56 本文のレビュー履歴は R4 時点の「4 ラウンド」記載のまま） |
| #57 | CTO/PMO レビューゲート手順のスキル化 | squash `4533988`、`.github/skills/cto-agent-review/SKILL.md` | CTO エージェント 2 ラウンド（R1 是正→R2 APPROVE） |
| #58 | PR 作成〜マージ・ブランチ削除手順のスキル化 | squash `28579a3`、`.github/skills/pr-workflow/SKILL.md` | **PMO エージェント 5 ラウンド**（R1 major 2・minor 5→R5 指摘事項なし） |

### マージ記録

- PR #56 マージ記録（新規追記 2026-11-29）: README アーキテクチャ図。squash `daac564`・2026-11-29 14:17Z マージ・CI GREEN（main run `46271980414`）・CTO ゲート通過。
- PR #57 マージ記録（新規追記 2026-11-29）: cto-agent-review スキル。squash `4533988`・2026-11-29 14:16Z マージ・PR チェック全項目 pass（当該 commit の main push 実行は cancel-in-progress でキャンセルされたため main GREEN は未確認。main の最終 GREEN は検証結果節の注記参照）。
- PR #58 マージ記録（新規追記 2026-11-29）: pr-workflow スキル。squash `28579a3`・2026-11-29 14:47Z マージ・CI GREEN・PMO ゲート通過。

- 全 PR でリモートブランチをマージ後に削除。各 PR は CI GREEN 確認後に squash マージ。
- pr-workflow スキル記載の git 挙動（`git push --delete` の非実在 ref 混在時の全体中断）は scratch リポジトリで実測確認（git 2.56.1）。

### 検証結果

- PNG は SVG 再レンダリング＋`<text>` 要素抽出により全ラベルの存在を機械検証。**目視確認は未実施**（ラベル重複・配置の崩れは未検証）。Issue **#59** の項目 3 として目視確認を依頼済み（2026-11-29 に #59 へ依頼コメント投稿・PO（GitHub: tinaba）をアサイン。CTO 助言・既知の制約）。
- 本更新時点（2026-11-29・`origin/main` `28579a3`）で main CI GREEN。#56/#57/#58 の各 PR で CI 全チェック pass を確認。なお #57 push 直後の main 実行（run `46271952613`／commit `4533988`）は、直後の #56 squash push（`daac564`、run `46271980414`、GREEN）により `cancel-in-progress` でキャンセルされ、当該 commit の main GREEN は未確認。その後 #58 push（`28579a3`、run `46274796541`）が GREEN で、main の最終状態は GREEN。
- 「現在地」節と「残課題の所在」表を 2026-11-29 実態に更新（#5/#8/#11/#12/#17/#25 は 2026-11-27 クローズ済みとして履歴化、OPEN は #36/#40/#48/#54/#59）。

### ゲート判定

- CTO ゲート（#56/#57）・PMO ゲート（#58・本 PR）はいずれも**指摘事項ゼロの APPROVE を確認後に PR 作成**する運用で閉じた。レビューゲート手順と PR 運用手順（作成〜マージ〜ブランチ削除）はスキルとして正本化済み（次回以降 `.github/skills/` を参照）。
- 残る論点: PaaS 採用は参考案のまま（別途人間判断）、アーキテクチャ図の用語残存是正・README 再生成前提の graphviz 要否実測・図の目視確認（**#59**）、#54 の E2E flake（CI 品質）、#40 の実ランタイム人間承認。

## 第11弾：開発進捗書のサマリー追加・現在地追随と README 整合（2026-11-30／PO 依頼）

### 背景・依頼

- PO 依頼（2026-11-30）: 「進捗詳細が書かれていることはよいですが、サマリーが最初にないため、どのフェーズが完了しているのか、フェーズ内で何が showstopper となっているかわかりません。それを踏まえ開発進捗書と README の整合性を維持しつつ、ブラッシュアップしてください。この作業は PMO の業務と思いますので、PMO スキルも併せて作成してください。」

### 実施

- 進捗書タイトル直後に `## サマリー` 節を新設（フェーズ状態表・Release Gate 状態表・Showstopper 一覧・読み方注記）。状態語は開発指示書（2026-11-29 改訂版・PR #64）の「フェーズ一覧」「Release Gate 対応」表に追随。HEAD SHA・CI run ID は現在地節に置く二層化とし、サマリーには載せない。
- 「現在地」節を 2026-11-30 実態に追随: main HEAD `28579a3`→`1ff45ad`（PR #64）、マージ済み PR 一覧に #64、直近 CI run `46285353740`、OPEN Issue を #36/#40/#48/#54/#61/#62/#63 に更新（#59 は履歴表へ、#61/#62/#63 は 2026-11-29 起票の新規）。
- 残課題の所在: #61/#62/#63 行追加、#59 行を履歴表へ降格（クローズ 2026-11-29T15:33:01Z・3 項目とも PO 確認済み）、履歴表見出しの日付範囲を「2026-11-29 まで」へ更新。
- README 整合: 「開発の現状」の旧「PH1〜PH9 完了」を実態に是正（PH8・PH9 は完了扱い保留、PH10 進行中・阻塞 #40、Gate 状態 1 行追加）、「制約と既知の問題」表に #54/#61/#62/#63 を追加、「ドキュメント」表の進捗書役割に冒頭サマリーを追記。

### スキル化（別 PR）

- `.github/skills/pmo-progress-doc/SKILL.md` を作成（PMO 業務としての進捗書維持手順: サマリー必須要素、事実収集コマンド、指示書/README 整合、機械自查、PMO レビューゲート反復）。**PR #65**（番号確定済み・2026-11-30 時点でマージ待ち。スキル専用 PR とする PO 常置指示により分離）。
- PR #65 マージ記録（新規追記 2026-11-30・上項「マージ待ち」は執筆時点の記述）: squash `2dbcead`・2026-11-30T00:34:14Z マージ・remote ブランチ削除済み。

### ゲート判定

- PMO エージェント・レビューゲート（手順の正本は `cto-agent-review`）を指摘事項ゼロで通過後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。

### マージ記録（新規追記 2026-11-30）

- PR #66 マージ記録: 本進捗書サマリー新設・README 整合。squash `3baa253`・2026-11-30T00:34:05Z マージ・remote ブランチ削除済み（PO 明示指示によりマージ）。
- PR #65 マージ記録: 上「スキル化（別 PR）」項の追記どおり（squash `2dbcead`）。両 PR squash マージ後、main 最終 HEAD `2dbcead` の CI GREEN を確認（run `46329688004`）。

## 第12弾：#65/#66 マージ後の現在地追随（2026-11-30／PO 依頼）

### 背景・依頼

- PO 依頼（2026-11-30）: 「是正してください」＝#65/#66 マージ後に判明した未追随点の是正（依頼経緯の写しは本 PR 本文参照）。具体には ① スキル登録行の「PR #65＝マージ待ち」注記がマージ済み実態と乖離、② 「現在地」節の main HEAD・直近 CI が #64 マージ時（`1ff45ad`・run `46285353740`）のまま、#65/#66 マージへ未追随。

### 実施

- 「現在地」節: main HEAD `1ff45ad`→`2dbcead`（PR #65・squash。直前 squash `3baa253`＝PR #66。マージ順序は #66＝成果物 PR 先行→#65＝スキル、`pmo-progress-doc` の順序準拠）、マージ済み PR 一覧に #60 欠落を補って #52〜#66 の実在 PR として再掲（欠番 #54/#55/#59/#61/#62/#63 の内訳を注記）、直近 CI run `46329688004`（完了 2026-11-30T00:37:11Z・コード変更無しの HEAD でフル検証ジョブが GREEN）へ追随。`3baa253` の main 実行（run `46329673726`）は cancel-in-progress でキャンセルされたため、GREEN は最終 HEAD の run で確認した旨を注記。
- 「現在地」の直近検証行の経路注記を、比較基準 `1ff45ad..2dbcead` を行内明記したものへ是正（同範囲の実変更ファイルは `README.md`／`docs/development-progress.md`／`.github/skills/pmo-progress-doc/SKILL.md` の 3 件）。
- 「現在地」スキル登録行の `pmo-progress-doc/SKILL.md` 項（PR #65）について「マージ待ち」→「2026-11-30 マージ済み」へ是正（`SKILL.md` 本文に当該文言は無いため、進捗書の登録行のみが是正対象）。
- 第11弾へマージ記録を追記（#65＝「スキル化（別 PR）」項直後の 1 行がマージ時刻・ブランチ削除状態の正本、#66＝「マージ記録（新規追記 2026-11-30）」小節が正本。小節内の #65 項は行の追記を参照し、括弧の SHA は突合用、行に無い補足（両 PR マージ後の main 最終 HEAD の CI GREEN＝run `46329688004`）のみを記すため二重管理ではない）。これにより第11弾本文の「マージ待ち」記述は当時の時点記述であることが読み取れるようになり、過去条目を改変せずに実態へ追随する。
- OPEN Issue は再確認し「残課題の所在」の OPEN 表（7 件）に変動なし。サマリー節はフェーズ・Gate 状態に変化なしと確認し無変更（HEAD SHA・run ID は現在地節の二層化運用どおりサマリーに不記載）。

### 検証結果

- 記録値の再確認: main HEAD＝squash `2dbcead`（PR #65）、PR #66＝squash `3baa253`、main 最終 CI run `46329688004`＝success（typecheck／unit／integration／build／e2e Chromium の単一ジョブ）。OPEN Issue 7 件（#36/#40/#48/#54/#61/#62/#63）は「残課題の所在」表と `gh api` 実測が一致。README は「開発の現状」、「制約と既知の問題」表、「ドキュメント」表の 3 箇所を照し、追随点で実態一致と判断し変更不要。

### ゲート判定

- PMO エージェント・レビューゲート（手順の正本は `cto-agent-review`）を指摘事項ゼロで通過後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。

### マージ記録（新規追記 2026-11-30）

- PR #67（本第12弾）: squash `f26e3b4`・2026-11-30T01:32:46Z マージ・remote ブランチ `tinaba-progress-followup-12` 削除済み（PO の明示指示によるマージ）。マージ後 main の CI フル検証 GREEN（run `46335517675`・2026-11-30T01:35:48Z 完了）。

## 第13弾：P13 承認判断の反映と #68/#69 起票（2026-11-30／PO 承認）

### 背景・依頼

- PH8 完了扱い保留の主因である P13（使用量上限の人間承認値への置換）について、PO より 2026-11-30 に承認判断が提示された（稼働時間上限・Tool 回数の原文は Issue #68、費用面の原文は #69 に記載）。実施者が細部を追加確認し、同日中に①ローカル LLM×コード開発の稼働上限=8 時間、②クラウド月次予算の適用単位=ワークスペース、③2026-12-11 の baseline 判定は「実装後の稼働条件実測検証」へ変更、を確定した。

### 実施

- GitHub Issue 起票: **#68**（稼働時間上限の環境×作業種別条件化・Tool 呼出し回数上限 engineer 3→5・2026-12-11 稼働条件実測。PH8 出口条件の残りを包含）、**#69**（クラウド LLM 月次予算 既定 10 万円／ワークスペース・管理者設定画面。費用計測の前提実装と管理者ロール別途検討を含む）。
- `docs/design.md` §7 に 2026-11-30 項を新設（承認原文ベースの判断記録・マトリクス表・人間承認である旨の明記）し、§8 P13 行の判断欄へ承認記録を追記。§7 の 2026-11-27 項末尾へ暫定上限値は差し替え済みの注記を追記。更新日を 2026-11-30 に更新。
- `docs/development-instructions.md` の冒頭サマリー（追随基準日時を #69 起票時点 2026-11-30T01:58:58Z へ更新）・フェーズ一覧 PH8 行・PH8 状態詳細・AT33 反映項目・「完了済みフェーズ（実績）」PH8 行・2026-11-30 追記節へ承認を反映（根拠 main を `f26e3b4` へ更新）。
- `docs/g3-evidence.md` の使用量・上限（AT20/26/33）行の「実環境での実施」列を「承認値の実装（#68）と実装後の稼働条件実測（2026-12-11）」に、「状態」列を「⏳（上限値は 2026-11-30 PO 承認済み）」へ追随（本台帳は生存ステータス文書のため過去弾保持ルールの対象外）。
- 本進捗書: サマリー（PH8 行・Showstopper P13 項）、現在地（HEAD `f26e3b4`／直近 CI run `46335517675` への追随、第12弾マージ記録の追記、未クローズ論点・OPEN 表へ #68/#69 追加）、本弾新設。
- README は P13・稼働上限・使用量上限への言及がないことを grep で確認し変更不要。要件定義書は不変（NFR05「数値は Q05 で確定」の確定判断として承認値を design.md §7・§8 に記録）。
- 過去弾記録・追加決定記録（2026-11-27/28 等）内の「engineer 15 分・暫定」「2026-12-11 baseline で確定」等の P13 記述は**記録時点の状態**であり、追記のみルールにより保持する（現在の状態はサマリー・現在地節が正本）。

### 検証結果

- 承認記録の相互参照: design.md §7 同日項・§8 P13 行／開発指示書 PH8 状態／Issue #68・#69 の数値・項語（マトリクス項語は #68 定義版と一致確認）が一致（オンプレ×コード開発 480 分・オンプレ×コード開発以外 240 分・クラウド×コード開発 60 分・クラウド×コード開発以外 30 分・猶予窓 15 分据置・Tool 回数 5・クラウド月次予算既定 10 万円／ワークスペース・集計窓 UTC 暦月）。
- PH8 完了扱い保留の解消条件を「**#68 実装＋2026-12-11 稼働条件実測通過**」に統一した（費用に暫定値は無く元来「継続棚上げ」だったため #69 は解消条件外。クラウド接続前に必須）。Q05 の「±20% 超乖離なら再承認」経路は本上限値の最終化手順には適用しない旨を design.md §7 に明記。
- 第12弾マージ記録（PR #67・squash `f26e3b4`・run `46335517675` GREEN）を `gh` 実測から追記し、「現在地」の HEAD・CI 行と一致。

### ゲート判定

- CTO エージェント・レビューゲート（手順の正本は `cto-agent-review`）を指摘事項ゼロで通過後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。

### マージ記録（新規追記 2026-11-30）

- PR #70（docs：P13 承認判断の反映）を `main` へ squash マージ（squash SHA `ab499df`・2026-11-30T03:15:17Z・リモート機能ブランチ削除済み）。マージ後の `main` CI は GREEN（run `46345900634`・2026-11-30T03:17:59Z 完了）。

## 第14弾：#68 承認値実装部反映（稼働時間上限マトリクス化・Tool 呼出し 5）（2026-11-30／PO 承認）

### 背景・依頼

- PO 指示: PH8 の完了扱い保留のうち解決可能な #68（P13 承認値の実装部）を実装し、CTO 実装レビュー・QA テストレビュー・PMO ドキュメントレビューを指摘ゼロまで反復後、PR ワークフローを実施。QA エージェントのスキル化は実装 PR とは別 PR（スキル PR は第15弾相当で別途）。#68 の稼働条件実測（2026-12-11）分は残るため本 PR で #68 はクローズしない。出力・ドキュメント・コメントは英語または JIS コード準拠の日本語。

### 実施

- migration 008（新規）: `usage_limit_policies`（環境×作業種別を主キーとし人間承認値 4 行を seed）、`agent_slots.runtime_environment`（`on_prem`/`cloud`・既定 `on_prem`）、`agent_definition_versions.work_type`（`code_development`/`non_code_development`・既定 `code_development`）、engineer v1 の暫定 15 分の正規化 UPDATE（ガード付き）。環境・作業種別はプロバイダ名の文字列マッチではなく属性列で持つ。
- 実効上限の意味論（全箇所で統一）: 定義 `max_active_minutes`=0 ならマトリクス値、>0 なら LEAST(定義値, マトリクス値)。マトリクス行欠落時は定義の明示上限（>0）をフォールバックに使う（fail-safe、無制限にしない）。強制の二層（worker の claim 側除外条件と `enforceUsageLimits` の警告 interaction）と usage API の overLimit 集計・policy 文言を同一のマトリクス JOIN 式へ追随。警告文言・`session_events`・監査イベント詳細に環境／作業種別と実効値を記録。猶予窓 15 分は不変。
- Tool 呼出し回数 5: 新定義版 **engineer v2**（seed・active 化、v1 は retired。再実行安全なガード付き。active 化は他に active な engineer 版が無い時だけ、かつ昇格が実際に効いた時だけ監査イベント 1 行（`agent_definition_activated`・`triggeredBy=seed`）を書き、3→5 の発火点を追跡可能に）で適用。稼働中セッションの定義ピンは不変。`tool-calls` API の強制ロジック自体は不変。
- テスト追随: unit 4 件新規（workType は契約が role から導出——engineer→code_development・他 role→non_code_development、明示指定は両方向に優先——未知値拒否、maxToolCalls レンジ検証（20 は受理・21 は拒否、承認値 5 はレンジ内））、`usage-check` は 9 時間 backdate で 480 分超過警告＋マトリクス承認値の正方向検証（cloud×non_code 30 分、on_prem×non_code 240 分、cloud×code 60 分を警告文言までアサート）、LEAST 双方向（定義 5 分はマトリクス 30 分より短くても定義が優先＝有効 5 分、定義 120 分はマトリクス 30 分に抑えられ有効 30 分）、マトリクス行欠落時の定義上限フォールバックと双方未定義のみ無制限（文書化された動作）で無制限時も非判断系 command が claim され自動進行すること（QA R3 追加）、経過 29/30 分の境界両方向アサート（ちょうど上限＝警告を pin・QA R4 追加）、猶予窓 15 分の長さ・窓中の再警告免除・満了後再警告、deny→blocked、API `limits.overLimitActiveSessions` とマトリクス超過セッション数の整合、警告保留中の上限超過セッション 2 件（engineer・executive・合成状態でない）の API 集計との自然状態突合、`workflow-check` は engineer v2 ピン・Tool 上限 5 の動的アサート（上限値はピン中定義版から読み返し、上限内受理側＋既成呼出し数が上限未満の前置アサート付き。QA R4 追加）、`defineAgent` API→DB の `work_type` 永続化読み返し（engineer→`code_development`／pm→`non_code_development`＝列既定値と diverge する方向を含む）と `agent_definition_drafted` 監査 `details`（maxToolCalls・workType）アサート（QA R3 追加）、`contract-check` の定義版参照を v2 へ追随、`database-check`（`test:integration`）は engineer 昇格状態（v2 active・max_tool_calls=5、v1 retired、engineer active 1 件）、シード昇格監査 1 行の再実行安全性（同一プロセス内の `ensureDatabase` はメモ化で no-op のため、別プロセス 2 連打＝`test:integration` で担保）、承認マトリクス 4 セルの値（60/30/480/240）を検証。
- ドキュメント追随: `docs/design.md`（更新日行・§1 構成図のマイグレーション番号 002〜008・§7 同日項末尾に「実装反映」段落・§8 P13 行）、`docs/development-instructions.md`（PH8 状態語・PH8 記録・AT33 行・現フェーズ状態行（根拠 main `ab499df` へ追随）・更新日行の履歴と追随基準／PR 反映状況の注記・2026-11-30 追記節）、`docs/g3-evidence.md`（使用量・上限行）、`README.md`（開発の現状 PH8 語彙・db 表のマイグレーション 002〜008・残課題表に #68/#69）、本進捗書（サマリー・現在地・残課題表・第13弾マージ記録（PR #70・`ab499df`・run `46345900634`）の追記・本弾）。

### 検証結果

- ローカル Postgres 環境で `npm run typecheck`・unit（47 件・新規 4 件含む）・`test:integration`（database-check の別プロセス 2 連打）・`test:usage`・`test:workflow`・`test:contract`・`test:interaction`・`test:events`・`test:kill`・`test:fault` すべて PASS。e2e は CI に委譲。

### ゲート判定

- CTO 実装ゲート・QA テストゲート・PMO ドキュメントゲートをそれぞれ指摘事項ゼロで通過後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。
- マージ記録は `pr-workflow` の慣例どおり本 PR マージ後に次弾で追記（PR 番号の予測記入はしない）。

### マージ記録（新規追記 2026-11-30）

- PR #71（本第14弾＝#68 承認値実装部反映）を `main` へ squash マージ（squash SHA `cd0dd98`・2026-11-30T08:10:43Z・PO の明示指示によるマージ・専有ブランチ `tinaba-p13-impl` 削除済み）。マージ後 `main` の CI フル検証 GREEN（run `46379463342`・2026-11-30T08:13:42Z 完了）。
- #68 は本 PR ではクローズしない（2026-12-11 稼働条件実測分が残るため OPEN 継続）。

## 第15弾：QA エンジンスキル化と既存スキル磨き込み（2026-11-30／PO 依頼）

### 背景・依頼

- PO 依頼（第14弾と同一依頼の残り工程）: 実装作業（P13 承認値 #68）の三ゲート・PR ワークフロー実施後、QA エンジニアをスキル化する。CTO／PMO／PR ワークフロースキルの磨き込みは必要なら実施。各スキルの `main` 反映は実装 PR とは別 PR とする。出力・ドキュメントは英語または JIS 準拠の日本語。

### 実施

- `.github/skills/qa-engineer-review/SKILL.md` 新設: QA テストレビューゲート手順。ゲート順序（実装→CTO→QA→PMO→PR）、ペルソナ起動・指摘→対応表／蒸し返し禁止リストの反復、観点（恒真検出・正方向アサート・境界両方向・副作用・集計整合の自然状態対・再実行安全性）。**ミューテーション検証を標準手順化**（連続量は境界位置まで・離散量は境界演算子までの pin 効果の非対称性、**実施主体は実装者で QA は編集禁止**のため実施ログを起動時に受け渡す、復元確認必須）。実例パターンとして承認マトリクスの両建て突合（実表読み `database-check.ts` と警告文言 `assert.match` の対）、API 入力→DB 読み返し対（列既定値と diverge する方向を必ず含む）、メモ化初期化関数の no-op 注記、時刻依存アサートの鮮度（flake 一次容疑）、CASE 式複数箇所複製の恒久策引き継ぎ、引用識別子の grep 実在確認を追加（うち環境×作業種別抽出は**方向案・未実施**と明記。実施時のみ進捗書へ追記）。実施ログは実施時点コミット SHA 同付を必須化。
- `.github/skills/cto-agent-review/SKILL.md` 磨き込み: レビュアーの差分範囲を `git fetch` 済みの `origin/main...HEAD` と明示（陳腐化ローカル `main` 起因の既マージ混入誤検出を防止）、「制約」へ PR 本文・レビュー依頼文は実在パスのみ引用を追加。
- `.github/skills/pmo-progress-doc/SKILL.md` 磨き込み: 「PR 前に自査する頻出指摘」へ (1)「ドキュメント追随」列挙は diff hunk 一覧から機械導出し**自弾自身の追記節**まで含める項（列挙漏れが 3 度発生＝スキル本文と一致）、(2) 追随した既存行の相互参照（run ID・弾番号・日付ラベル）は `gh` 実測で再確認し権威行は追記のみ、(3)「第 N 弾に記録」の弾番号は記録を追記した弾を指す、の 3 項を追加。「機械自査」へ引用識別子の grep 実在確認、日時項へ CI 完了時刻は run `updated_at` 基準を明記。さらに今弾 (4) 簡体字自査を単字 8 字（「節・時・関・実・開・発・們・陳」に対応する簡体字形）まで拡張し自査対象を `.github/skills/*/SKILL.md` へ拡大（検出パターン行のみ除外運用）、(5) 「追随列挙は hunk と 1:1 で印を付けて消し込む」運用と番号引用の覆い自査を追記、(6) ゲート手順の正本を「共通骨格=`cto-agent-review`／固有項=各スキル」基準へ統一、(7) スキル登録行の追記タイミングを「PR 番号確定後の次弾進捗書 PR」と明記、(8) 機械自査へ Markdown 強調の成立自査（追加行抽出→`-F` レンダリング→code span 除外→一時ファイル片付けの単一手順。フレーキング条件は句読点・記号まで網羅、一度赤はコミットしない一時ファイルで確認）、手順 8 へ常置指示の境界表述（境界=実装成果物とスキルの分離で、進捗書追随は同梱可）を追記。(9) 簡体字自査を JIS 非エンコードスキャン（`iso2022_jp`）主検査＋ブラックリスト副検査へ体系化（`U+9648`＝「陳腐」の先頭字の簡体字形を自査で検出自例として blacklist へ追加）。その後、自査の反復で単字 9 字目に U+67E5（origin/main 既存・導入 `3baa253`・第11弾条目の 736 行の誤字）を追加。本弾の自査で U+5F53 のような日本語共用字形を単字にすると 47 行の誤検出を生むことを実測し、単字は日本語共用字形を禁止する不変条件と、JIS で符号化可能な共用字形は主検査の不可避の死角であり語列でも補えないため人手確認で扱う旨をスキル:41 に明文化した。(10) 過去条目の編集不可線を制約節に明文化（非 JIS 字・誤字の是正可否は PO 判断事項で判定確定まで不可。実例: 第11弾条目の 1 字改変を revert）、(11) pmo スキル 8 行目の同段落強調の交差ペアリング破綻を修復（GFM レンダ実測により）。(12) 進捗書へレビューラウンド番号（Rn）を記録しない制約を制約節へ追記（一次キーは弾番号・コミット SHA・Issue/PR 番号。以後の追記に適用し、編集不可の過去条目の既存 R 表記・スキル本文のラウンド実例引用・R0/HR13 等の要件番号は対象外）。(8) の Markdown 強調自査へ mktemp はリポジトリ外・ゲート起動直前に `git status --short` 空再確認・リテラル `**` 検出は Python 必須（BSD grep は `-oP` 非対応で末尾ステータスを握り潰すと偽緑）・編集可能域の全文レンダ HTML（code/pre 除去後）でも 0 確認、の 4 点を追記。
- `.github/skills/pr-workflow/SKILL.md`: 第14弾（PR #71）で手順を追従した結果、手順自体の追加磨き込みは不要。ただし本弾で QA ゲート新設に伴い、「レビュー手順の正本」参照を「共通骨格・PR 本文レビュー履歴の正本=`cto-agent-review`。ゲート固有の観点・必須項目・蒸し返し禁止事項は各スキル（実装・設計=`cto-agent-review`／テスト=`qa-engineer-review`／進捗書=`pmo-progress-doc`）」へ 1 行更新（番号引用は覆い不足を招くため削除。本弾中間コミットで生じた同文中の強調破れ 1 箇所も同一行で是正。origin/main 比較では当該破綻は見えない）。
- 本進捗書: 現在地（HEAD `cd0dd98`・直近 CI・#68 の PR #71 反映注記）、残課題表 #68 行へ PR #71 マージ注記、第14弾マージ記録追記、本弾新設。既知事項の閉じた集合化（U+XXXX 列挙＋行番号。検証結果節）。
- スキル登録行（現在地）: QA スキルの行は本弾の PR 番号確定後の**次弾進捗書 PR** で追記（本弾 PR 内への予測記入禁止の慣例）。

### 検証結果

- 新設・変更スキル 4 件と本進捗書について、JIS 非エンコードスキャン主検査（`iso2022_jp`。code span 除外・全文状態機械によるフェンス除外・閉じたホワイトリスト適用後に JIS 非エンコードの文字を網羅検出。ただし万・号・体のような日本語共用簡体字形は JIS で符号化可能で主検査の不可避の死角になるため、語列でも補えない共用字形の死角として明示し、疑義時は中国語語単位で人手確認）・全角括弧対応・表セル数・コードフェンス閉じ・引用識別子の grep 実在確認、Markdown 強調の成立（追加行抽出→`-F` レンダリング→code span 除外→Python で `**` 計数）の機械自査を実施。なお既存の強調破綻（本進捗書 637/640/643 行。pmo スキル:8 の同段落交差ペアリングは本弾で修復し全文レンダのリテラル `**` 0 を実測）と過去条目の非 JIS 漢字・既存誤字は既知事項＝閉じた集合として列挙する（非 JIS 漢字 7 字 9 箇所: 161 行 U+6267・191 行 U+8D25・212 行 U+7ADE・256 行 U+89C4・411 行 U+5F52・U+7EDC・440 行 U+5F52・458 行 U+8FC1・473 行 U+5F52＋第11弾の誤字 U+67E5:736（導入 `3baa253`）。いずれも編集不可域。657 行 U+0192 は非漢字のためこの漢字集合の外、ホワイトリスト記号は別建ての例外処理。JIS 主検査は追加行基準で緑。副検査ブラックリスト grep は行単位除外（`grep -v` による除外マーカー語除外。除外マーカー語の字面は検出パターン行以外に出力しない運用）後に閉じた集合の行番号照合で許容域内のみ許容（現行の実ヒットは 736 の U+67E5 1 行のみで許容域内のため緑）。是正可否は PO 判断で、判定確定までの間は過去条目内のこの種の文字も不可として統一）。内容整合は CTO（スキル内容）・PMO（進捗書）ゲートで確認する（明細は PR 本文が正本）。

### ゲート判定

- CTO ゲート（スキル内容）・PMO ゲート（進捗書）を指摘事項ゼロで通過後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。
- マージ記録は `pr-workflow` の慣例どおり本 PR マージ後に次弾で追記（PR 番号の予測記入はしない）。

### マージ記録（新規追記 2026-11-30）

- PR #72 マージ記録: squash コミット `6fce035`、2026-11-30T14:26:12Z マージ、PR チェック green（run `46437343781`・2026-11-30T14:20:11Z 完了）、マージ後 `origin/main` HEAD `6fce035` のフル検証ジョブも GREEN（push run `46438931860`・2026-11-30T14:29:21Z 完了）。専有ブランチ `qa-skill` は削除済み。レビュー反復は PO 指示により打ち切り（blocker/major ゼロ、残 minor は打ち切り前に同一コミットへ反映。ラウンド明細は PR 本文が正本）。なお上「ゲート判定」の「指摘事項ゼロ」は blocker/major のゲート基準での表現で、打ち切り時点の残 minor への読み分けは本項が補足する。

## 第16弾：PR #72 マージ記録の追記と現在地追随（2026-11-30／常置慣例）

### 背景・依頼

- 第15弾（PR #72）マージ後、`pr-workflow` の「手順・注意点」および `pmo-progress-doc` の「手順・制約」に基づく慣例（スキル登録行・マージ記録は PR 番号確定後の次弾進捗書 PR で追記）に従い、#72 のマージ記録追記と現在地追随を実施。

### 実施

- 「現在地」節: ブランチ行を main HEAD `6fce035`（PR #72・squash）へ追随しマージ済み PR 一覧に #72 を追加、直近の検証行を main push run `46438931860` 基準へ追随（PR チェック run との書き分けを明記）、スキル登録行へ `qa-engineer-review` を登録（#72 で磨き込みした 3 スキルの注記付き）。
- 第15弾節: 定型見出し `### マージ記録（新規追記 2026-11-30）` に PR #72 の squash SHA・マージ／PR チェック／push run とレビュー打ち切り注記を追記。
- 本進捗書: 第16弾節を新設（本弾マージ記録は次弾追記）。

### 検証結果

- 機械式セルフチェック: 追加行の JIS 非エンコードスキャン（iso2022_jp）0 件、全角括弧対応一致、Markdown 強調成立（追加行を GitHub markdown API でレンダ→HTML から code/pre 除去後リテラル `**` 0 件・`<strong>` 4 組＝スキル登録行を行ごと追随するため当該行の太字 4 組と一致）。run ID・SHA の相互参照は `gh run list`／`gh pr view` で event・head_sha を個別実測し帰属を確認。
- OPEN Issue は `gh api` で再確認し 9 件（#36/#40/#48/#54/#61/#62/#63/#68/#69）で「残課題の所在」OPEN 表と一致。サマリー・残課題表・README はフェーズ／Gate 状態に変化なしと確認し無変更（HEAD SHA・run ID は現在地節の二層化運用どおりサマリー不記載）。

### ゲート判定

- PMO ゲート（進捗書）の指摘対応後に PR 作成。ラウンド数・指摘→対応の明細は PR 本文が正本。
- 本弾マージ記録は `pr-workflow` 慣例どおり本 PR マージ後に次弾で追記（PR 番号の予測記入はしない）。

### マージ記録（新規追記 2026-12-01）

- PR #73: squash コミット `5bbcff3a836f4a1f84cadafa7fa507d8afae956a`、マージ 2026-11-30T23:53:28Z（PO 承認）。PR チェック green は run `46476693193`・2026-11-30T17:47:30Z 完了、main push CI green は run `46540564660`・2026-11-30T23:56:18Z 完了。remote ブランチ `qa-skill-record` は削除済み。

## 第17弾：PH10/M3 実ランタイムゲート（#40）エンジニアリング側準備——live driver・リハーサル drill・エスカレーションエンジニアスキル

### 背景・依頼

- 依頼元: tinaba。「PH10/M3 実ランタイムゲート: G3 出口項目の実環境実施（人間承認待ち）」（#40）の解決を実施。技術相談は CTO、レビューはエスカレーションエンジニアが実施。併せてエスカレーションエンジニアのスキル化も行う。
- #40 の本体（本番エンドポイントでの実環境実施・人間証人・PO 承認）は人間側ブロッカー（実エンドポイント URL／キー、preview Entra グループ OID／期間、PO 残余リスク承認）が残るため OPEN のまま。本弾は CTO 指示どおり**エンジニアリング側準備**を完了する——実環境でそのまま動かせる driver、fake バックエンドでのリハーサル drill、人間証人が実行可能な手順書の整備。
- 誠実性制約: リハーサルは fake OpenAI 互換サーバーによるもので **G3 の証拠ではない**（`docs/g3-evidence.md` に境界注記）。証拠の捏造なし。HR13 につき自動承認は一切なし。

### 実施

- CTO 相談（CONSULT: CHANGES）: 全指摘を吸収——2 段 claim（lease／claim_token フェンシング）、プロバイダー呼び出しを DB トランザクション外で実施、driver からの route handler import 禁止、専用の実行主体（`strata-runtime`）、drill シナリオ追加、migration の CHECK 拡張、PII 最小化、fake サーバーの listen 制限強化。
- `db/migrations/009_strata_runtime.sql`（新設・`src/server/db.ts` 登録）: `strata_turns`（ターン単位の lease／claim_token／state・session 外部キー・lease_seconds）と `usage_records` の CHECK 拡張（`tokens_prompt`／`tokens_completion` 指標＋`strata_runtime` 出所）。
- `src/domain/tool-proposal.ts`（新設）: tool 呼出し提案の正規化をドメイン層に抽出。`src/app/api/v1/sessions/[id]/tool-calls/route.ts` で共用（mock 経路のバイト互換は維持）。
- `worker/process.ts`: live／mock 分岐。session_events の観測出所を `runtime_observed`／`mock_observed` で区別し、監査ログ `runtime_delivery_observed` を追加。
- `worker/strata-runtime.ts`（新設・live driver）: claim（トランザクション）→ プロバイダー呼び出し（トランザクション外）→ commit（advisory xact lock＋live 再確認＋settleTurn を `state='in_progress' AND claim_token` でフェンシング）の tick ループ。kill switch は tick 開始時と commit 直前の二箇所で検査（commit 前に検知すれば破棄し turn は `in_progress` のまま）。lease 切れの `in_progress` は再取得可能（`runtime_turn_reclaimed`、フェンス条件は行自身の `lease_seconds`）。HR13 の `waiting_approval` はプロバイダー呼び出しを停止。usage は token 数が有限値≥0 のときのみ記録（source=`strata_runtime`）。
- `scripts/fake-openai-server.ts`（新設）: 127.0.0.1 限定のスクリプト型 fake バックエンド。未スクリプトのトラフィックを検知する exhausted カウンターで「想定外の通信なし」を立証。
- `scripts/strata-runtime-check.ts`（新設・リハーサル drill S1〜S9・pid 別専用 DB）: S1 正常ターン＋監査、S2 tool 呼出し全フロー（未認証 400／operator 403／approver のみ承認可＝自動承認なしを検証）、S3 ハング driver の SIGKILL→lease 切れで再取得（子 driver は spawn 時に `AGENTSTACK_STRATA_DRIVER_MAIN='true'` を上書き、ログは pid 別 `/tmp/strata-child-<pid>-N.log` へ）、S4 競合 claim のフェンシング、S5 ターン上限 enforcement（Postgres の `GROUP BY ＋ FOR UPDATE OF` は不正のため sessions を個別ロックする方式へ再構成）、S6 turn 中の kill switch→`in_progress` 保持、S7 同一応答の並列 tool_calls は先頭のみ提案・残りは `runtime_tool_calls_discarded` 記録、S8 finish_reason 欠落は `'stop'` 仮定せず turn 失敗、S9 Provider 応答中の lease takeover は commit 前クレームフェンスで台帳を書かない。
- `package.json`: `worker:strata`・`test:runtime:strata` を追加。`.github/workflows/ci.yml`: 「Strata runtime drill」ステップを障害注入チェック後に追加（fake バックエンド drill ≠ G3 証拠と注記）。
- `.github/skills/escalation-engineer-review/SKILL.md`（新設）: エスカレーションエンジニア・レビューゲート手順（本番障害想定での再現性、フェンシング、データ整合、証跡十分性、VERDICT 書式、蒸し返し禁止、指摘ゼロまでの反復）。
- `docs/g3-evidence.md`: 契約試験／障害注入／rollback・kill switch の 3 行にリハーサル・プローブの証跡を追記し、境界注記を新設（fake drill は G3 証拠ではない。実エンドポイント＋runbook §6＋人間証人が必要）。
- `docs/runbook-rollback.md`: §6 追記（driver の起動手順と env、fail-closed 注記、commit フェンス、HR13、kill switch 挙動、slot モード切替 SQL と `slot_mode_switched` 監査、リハーサル手順は非証拠と明記、実環境 drill 6 手順と #40 への証跡添付＋PO 承認で終える流れ）。
- 本進捗書: 更新日、#40 Showstopper 注記、スキル登録行、本弾節。

### 検証結果（2026-12-01・ローカル。Postgres はローカルコンテナ `tinaba-cautious-lamp-postgres-1`・5432）

- `npm run typecheck`・本番 build・vitest 47/47 パス（mock 経路の回帰＝バイト互換を維持）。
- 既存チェック全緑: integration／workflow／interaction／events／usage／contract／fault。`contract:strata` は未設定のため SKIPPED（実設定時は実行）。新規 `test:runtime:strata` は S1〜S9 すべて end-to-end green（fake OpenAI 互換サーバー・**非証拠**）。kill switch チェック（`test:kill`）も緑。
- drill デバッグ中に修正した重要不変条件: session_events INSERT のバインド数、claim 候補の ORDER BY（sessions に `created_at` はなく `started_at`）、`runtime_turn_completed` は完了分岐すべてで `markTurnCompleted` 経由の厳密 1 回、reclaim のフェンスは行自身の `lease_seconds`、enforceTurnLimit のロック方法（前述 S4・S5 の不変条件は「技術詳細」として driver 側コメントに反映済み）。

### ゲート判定

- CTO 追随レビュー（差分全体）とエスカレーションエンジニア・レビューゲートを指摘事項ゼロで通過後に PR 起案。ラウンド数・指摘→対応の明細は PR 本文が正本。
- **マージは PO の指示のみ**（本弾ではマージせず、自動承認なし）。#40 は人間ブロッカーが残るため OPEN のまま。マージ記録は `pr-workflow` の慣例どおりマージ後に次弾で追記。

### マージ記録（新規追記 2026-12-01）

- PR #74: squash コミット `cfebc804fe29180e795c42b18b5aac12967c61a2`、マージ 2026-12-01T00:49:24Z（PO 承認）。PR チェック green は run `46546109612`・2026-12-01T00:36:06Z 完了、main push CI green は run `46548348149`・2026-12-01T00:52:33Z 完了。remote ブランチ `tinaba-strata-live-runtime` は削除済み。#40 は人間ブロッカー（本番エンドポイント・人間証人・PO 承認）が残るため OPEN のまま。

## 第18弾：PR #73／#74 マージ記録の追記と現在地追随（2026-12-01／常置慣例）

### 背景・依頼

- 依頼元: tinaba（PR #74 のマージ承認と同時に「開発進捗書の更新」）。`pr-workflow` の「手順・注意点」および `pmo-progress-doc` の「手順・制約」に基づく慣例（マージ記録・スキル登録行は PR 番号確定後の次弾進捗書 PR で追記）に従い、第16弾＝PR #73 と第17弾＝PR #74 のマージ記録を追記し、現在地を main HEAD に追随する。
- 第17弾節本体は PR #74 の作成ブランチで既に追記済みであり、本弾はその本文を変えずにマージ記録・現在地・残課題表のみ追随する。

### 実施

- 「現在地」節: ブランチ行を main HEAD `cfebc80`（PR #74・squash）へ追随しマージ順序を #72→#73→#74 に更新、直近のマージ済み PR 一覧へ #73/#74 を追加、直近の検証行を main push run `46548348149` 基準へ追随（PR チェック run との書き分けを明記し、第17弾で CI に加わった Strata runtime drill ステップを注記）、スキル登録行の `escalation-engineer-review` を「第17弾＝2026-12-01 追加」から「PR #74＝2026-12-01 マージ済み」へ更新し、あわせて同行の誤記「フェーシング」を第17弾本文・スキル実文（fencing）と揃えた。
- サマリー Showstopper の #40 行: PR #74 の状態を「PO 指示がないため未マージ」から「2026-12-01 に squash マージ済み（PR #74）」へ追随（#40 本体の実環境実施が引き続き人間承認待ちである点は不変。鮮度の落ちる SHA・run ID は現在地節へ置き「現在地」節の二層化運用を維持）。
- 「残課題の所在」: OPEN 集計日を 2026-12-01 に更新し、#40 行に準備 PR のマージ状況を補足。第16弾節末・第17弾節末へ `### マージ記録（新規追記 2026-12-01）` を追記。第18弾節を新設（本弾マージ記録は次弾追記）。

### 検証結果

- OPEN Issue は `gh api` で再確認し 9 件（#36/#40/#48/#54/#61/#62/#63/#68/#69）で OPEN 表と一致（#40 は OPEN のまま）。squash SHA・run ID の相互参照は `gh pr view`／`gh run list`・`gh api` で event・head_sha を個別実測し帰属を確認（PR チェック run と main push run を区別）。
- サマリーはフェーズ／Gate 状態語に変化なし（開発指示書が正本のため無変更）。README は進捗書のゲート詳細を二重管理しておらず無変更。
- 機械式セルフチェック: 追加行の JIS 非エンコードスキャン（iso2022_jp）0 件、全角括弧対応一致、GFM 表の行別セル数一致。ラウンド数・指摘→対応の明細は PR 本文が正本。

### ゲート判定

- PMO ゲート（進捗書）の指摘対応後に PR 作成。本弾マージ記録は `pr-workflow` 慣例どおり本 PR マージ後に次弾で追記（PR 番号の予測記入はしない）。

### マージ記録（新規追記 2026-12-01）

- PR #75: squash コミット `d3ce8dfc63b5aefa9ce3323e2ac7e0e879f61efe`、マージ 2026-12-01T01:28:34Z。PR チェック green は run `46552733039`・2026-12-01T01:25:17Z 完了、main push CI green は run `46553624369`・2026-12-01T01:31:47Z 完了。remote ブランチ `p17-record` は削除済み。

## 第19弾：アーキテクチャ図のカラーリング・大字号レイアウトへのブラッシュアップ（2026-12-01）

### 背景・依頼

- 依頼元: tinaba（「READMEやドキュメントに記載のアーキテクチャー図等について、UML だと図全体が小さくで稼働性が悪いことに気づきました。Azure や AWS の公式アイコンを活用しつつ、図のブラッシュアップを実施してください」＋追加指示「公式アイコン使うまでに時間がかかりそうなら、シンプルな図式で問題ないです」）。
- Azure/AWS 公式アイコンライブラリは外部 `!include` / `!includeurl` が必要だが、描画に使う PlantUML サーバ（1.2026.9beta4）はこれを拒否し、ローカルに Java もなくアイコン込み描画の実現手段がない。追加指示に従い、アイコンライブラリは使わず素の PlantUML の色分け・フォント・レイアウトで視認性を上げる方針と判断した。

### 実施

- `docs/images/architecture-local.puml`: dpi 160・fontSize 13・ノード名太字化、ゾーン別カラーリング（DEV ゾーン、実行環境群、Docker Compose ゾーン、PostgreSQL、Strata、.env）。レビュー是正として、未定義ステレオタイプ `<<container image>>` を ACR 成果物ノードの通常ラベル「コンテナイメージ」へ、Docker Compose ノードの誤用 `<<execution environment>>` を「コンテナオーケストレーション（Docker Engine 上）」へ、healthcheck ラベルをフル URL `http://127.0.0.1:3101/health` へ、ENW→PostgreSQL 辺のラベルのタイミング注記「初回接続時に」（design.md §1 と一致）を復元した。
- `docs/images/architecture-production.puml`: 同一パレット。TB レイアウトでは幅 4096px で右端がクリップされるため `left to right direction` へ変更。`note bottom of AZ` の内容（マネージド PaaS は一般ノード＋ラベル注記、Container Apps のみ `<<execution environment>>`、IaC・リージョン・サイジング・監視詳細は未決・別途承認）はタイトル 3 行目へ畳み込み。ACR 成果物は「コンテナイメージ」。
- `docs/images/architecture-local.png`（2367x953）・`docs/images/architecture-production.png`（3281x1812）を再生成して更新。
- README のアーキテクチャ節はパス・再生成コマンドともに有効なため無変更。`docs/design.md`（構成の正本）の Mermaid は不改変。

### 検証結果

- オンライン PlantUML サーバで毎回描画し PNG を目視確認: 構文エラーなし、ラベル切れ・4096px クリップなし。
- 図の内容は design.md の事実（healthcheck 経路、ENW→PostgreSQL の初回接続時のシークレット注入、サイジング未決＝「サイジング（別途承認）」表現の維持）と突合。
- CTO レビュー（バイナリ不可）はソース＋描画テキスト情報で実施し、描画確認は実施者側の PNG 目視で担保。

### ゲート判定

- CTO エージェント・レビューゲート 4 ラウンド。R1: `<<container image>>` 未定義ステレオタイプ・タイトルから「サイジング（別途承認）」欠落。R2: Docker Compose ノードのステレオタイプ誤用・healthcheck ラベルの接続先情報欠落。R3: ENW→PostgreSQL 辺の「初回接続時に」タイミング注記欠落。各ラウンド修正・再描画のうえコミットし、R4 で APPROVE・指摘ゼロ。明細は PR 本文が正本。

### マージ記録（新規追記 2026-12-01）

- PR #76: squash コミット `bfb5a52e5050eeee9a4c95fd76f23af60029e126`、マージ 2026-12-01T02:32:46Z。PR チェック green は run `46561522806`・2026-12-01T02:32:27Z 完了、main push CI green は run `46561894868`・2026-12-01T02:36:13Z 完了。remote ブランチ `tinaba-docs-arch-diagram-icons` は削除済み。

## 第20弾：PR #75／#76 マージ記録の追記と現在地追随（2026-12-01／常置慣例）

### 背景・依頼

- 依頼元: tinaba（PR #76 の「PRワークフローを実施してください」に伴う `pr-workflow` 手順 8）。慣例（マージ記録は PR 番号確定後の次弾進捗書 PR で追記）に従い、第18弾＝PR #75 のマージ記録を追記し、第19弾＝PR #76 の節を新設してマージ記録を伴記、現在地を main HEAD `bfb5a52` へ追随する。

### 実施

- 「現在地」節: ブランチ行を main HEAD `bfb5a52`（PR #76・squash）へ追随しマージ順序を #74→#75→#76 に更新、直近のマージ済み PR 一覧へ #75/#76 を追加、直近の検証行を main push run `46561894868` 基準へ追随（PR チェック run との書き分けを明記）。
- 第18弾節末へ `### マージ記録（新規追記 2026-12-01）` を追記。第19弾節を新設（PR #76 のマージ記録は番号確定済みのため本弾で伴記）。第20弾節を新設（本弾マージ記録は次弾追記）。
- サマリー・フェーズ／Gate 状態・Showstopper・「残課題の所在」表は状態変化なし（図のみの変更で新規 Issue の発生・クローズなし）のため無変更。

### 検証結果

- squash SHA・run ID・ブランチ名の相互参照は `gh pr view`／`gh run list -c <head_sha>` で event・head_sha を個別実測し確認（PR チェック run と main push run を区別）。OPEN Issue は 9 件（#36/#40/#48/#54/#61/#62/#63/#68/#69）のまま表と一致。
- 機械式セルフチェック: 全角括弧対応一致、GFM 表の行別セル数一致、追記行に JIS 非エンコード疑いなし。

### ゲート判定

- 本弾は数値・ID の機械的な追随と追記のみで、本依頼に PMO レビューゲートは含まれていないため、機械式セルフチェックまで実施。本弾マージ記録は `pr-workflow` 慣例どおり本 PR マージ後に次弾で追記（PR 番号の予測記入はしない）。

### マージ記録（新規追記 2026-12-01）

- PR #77: squash コミット `646ccbe13aec14b2a92fd422524ee57e5cd64e46`、マージ 2026-12-01T02:40:18Z。PR チェックとしての green は run `46562486145`・2026-12-01T02:40:05Z 完了、main push CI green は run `46562840863`・2026-12-01T02:43:28Z 完了。remote ブランチ `docs-progress-pr76-record` は削除済み。

## 第21弾：実 runtime 接続向け実行レベル lease／fencing トークン設計（Issue #36・2026-12-01）

### 背景・依頼

- 依頼元: tinaba（Issue #36「実 runtime 接続向け実行レベル lease／fencing トークン設計（PH9/PH10・G3）」の実施。各専門家エージェント同士で議論し決定権はプロダクト・オーナー エージェントが担う。リスク高い判断は tinaba へ提案型（2〜3 候補）で依頼）。スコープは設計のみ（コード実装なし）。#11 クローズ（PH7）後の「実 runtime では外部副作用が消せないため実行レベルの lease/fencing が必要」への設計応答。PH9 残課題「実行監視による申告漏れ監査」については CX-06 として G3 契約試験項目に配置したが、監査方式の設計自体は未着手で #36 に残置。

### 実施

- 専門家 4 エージェント（CTO アーキテクト／エスカレーションエンジニア／データ整合性／QA）が個別立場書＋相互レビューで議論し、PO エージェントが決定記録（セッション成果物）を統合。PO がリスク大と判断した 3 論点（U1: 実行中の reclaim 方針、U2: Provider 二重適用＝double-effect の受容、U3: 可用性 SLO）について候補 2〜3 を提示して人間へ依頼したが応答が得られなかったため、PO 推奨値を暫定適用し文書中に「暫定（ユーザー確認待ち）」と明示（U1=B: read クラスの自動 reclaim は既定 off、CX-09 と G3 の reclaim 訓練合格後にのみ ON。再キュー上限・回路遮断は U1 の回答にかかわらず PO 確定。U2=A: 冪等キー設計で二重適用を限定受容。U3=A: 可用性 SLO は課さない）。この協議・PO 決定はエージェント間のプロセスであり**人間の承認ではない**。U1〜U3 の人間承認は Limited preview 入口条件とした。
- `docs/ph9-execution-lease-fencing-design.md` を新設: 失敗モデル F1〜F11・不変条件 INV-1〜9（§2・§3）、設計 DDL＝effect_intents／execution_attempts・lease 拡張（§4）、claim／heartbeat／commit・read reclaim・in_doubt・ゾンビ commit 拒否・ops・外部作用・breaker の時系列と正典 SQL（§5）、共通述語 G-RUN（§5.3）、状態機械（§6）、reclaim 方針＝U1=B の暫定適用と PO 確定部分の切り分け（§7）、サイジングとタイムアウト定数（§8）、テストフックの非 live gate 化（§9）、outbox を lease 化しない方針とハング対処（§10）、PH9 入口条件チェックリストの正本（§11）、drill 28 本×Tier0/1/2 の着地計画（§12）、runbook・可観測性／アラーム（§13・§14）、残余リスク台帳と U1〜U3 判断待ち状況（§15・§16）、別 Issue 8 件（§17）、INV×SQL×drill 相互参照表と mutation 表（§18・§18.1）。
- `docs/design.md`: §7 に 2026-12-01 項を追記（PH9 入口サマリと U1〜U3 暫定記録を含む）、§7「2026-11-27: ワーカー強制停止の障害注入検証と lease/fencing 要否判断」の項末尾へ訂正注記を追記（旧判断「lease 導入はハングも同時に解消する」の撤回。ハングは可用性の問題であり lease では解消しない）、§8 P12 行に注記。design.md は技術判断の正本、ph9 文書 §11 が入口チェックリストの正本。
- 進捗書自身: 第20弾節末にマージ記録小節（PR #77・squash `646ccbe`）を追記、現在地を main HEAD `646ccbe`・直近検証 run・直近マージ済み PR 一覧へ追随、サマリー Showstopper・未クローズの主要論点・残課題表の #36 行を更新。
- 開発指示書は本弾で変更しない（#36 の入口条件を指示書のゲート条件へ反映するか否かは CTO 承認事項で未実施のため）。次の指示書改版で #36 の状態（設計書提出済み・意思決定者承認待ち）を追随予定とする。

### 検証結果

- CTO エージェント・レビューゲート 3 ラウンド。指摘は計 major 4／minor 13（FI-E02 の Tier 不整合、in_doubt 残存時の claim-head starvation、人間応答往復後の Idempotency-Key 衝突、design.md §7 と ph9 文書 §11 の入口条件不一致、サイジング計算式、migration タイムアウト、Idempotency-Key の対象 body 範囲、G-RUN のスコープ語、drill 数 23 の機械照合方法、Tier2 と execution-intent-check の境界等）。各ラウンドの指摘を修正・コミットし、最終ラウンドで APPROVE・指摘なし。レビュアーは §4 DDL を postgres:16.6-alpine に 3 回適用、Mermaid 4 図を mermaid@11 でパース、sessions.state の全 UPDATE 経路を grep し G-RUN の 5 経路網羅を独立検証。明細は PR 本文が正本。
- APPROVE 後、レビュアー助言 3 件を反映（§11 導入文と design.md の統一、§6 の running 復帰経路を §5.3 参照に統一、sub-assert 採番 FI-E02b-5 欠番の注記）。
- 機械式セルフチェック（本弾追記行）: JIS 非エンコードスキャン・全角括弧対応・GFM 表の行別セル数一致。

### ゲート判定

- CTO ゲート指摘ゼロ APPROVE を確認後に PR 作成。QA／エスカレーションのレビューゲートはテストを伴う実装 PR 向けであり、本弾は設計のみ・テスト追加なしのため未実施（専門家は設計プロセス内で参加済み）。PMO ゲート（進捗書）は指摘合計 major 3／minor 14（明細は PR 本文）を是正し、指摘ゼロを確認後に PR 作成。#36 は設計の意思決定者承認（U1〜U3 のユーザー確認を含む）と Tier0〜2 実装着手のため OPEN のまま（PR 本文は「Relates to #36」とし close しない）。本弾マージ記録は `pr-workflow` 慣例どおり本 PR マージ後に第22弾で追記（PR 番号の予測記入はしない）。

### PR #78 マージ記録（新規追記 2026-12-01）

- PR #78 = 第21弾（Issue #36 実行レベル lease／fencing 設計書＋design.md 注記）の squash コミット `69d780e4e83871edc7e25e2067fc13bed0b1ad0c`、マージ 2026-12-01T05:43:31Z。main push CI green は run `46585051370`（2026-12-01T05:46:41Z 完了）。専有 remote ブランチ `tinaba-runtime-lease-fencing-token` は削除済み。Issue #36 は設計の意思決定者承認（U1〜U3 のユーザー確認を含む）と Tier0〜2 実装着手が残るため OPEN のまま。

## 第22弾：HR13 承認取り消し（revoked）実装（Issue #61・2026-12-02）

### 背景・依頼

- 依頼元: tinaba。開発指示書に基づく Issue #61（HR13 Human Approval の revoked 状態遷移・照会・UI 実装、AT28 補完）の実装。
- 同日の追加依頼: **PR はマイルストーン単位で提出する**（手戻りとコミット内容の肥大化を防ぐ）。これに伴い本弾は #61 の実装コミット（`3b7aba7`・7 ファイル）のみを origin/main から切った専有ブランチ `tinaba-ph10-61-hr13-revocation` に切り出して PR 化し、セッションブランチで進行中の #62（AT29 標準 UI 非依存の正式受け入れテスト記録）は本弾マージ後に別途 PR（次弾）として提出する。セッションブランチ自体からは PR を作らない。

### 実施

- `db/migrations/010_hr13_revoked.sql`: `interaction_requests` に `revoked` 状態を追加。`tool_approvals` に `revoked_at`／`revoked_by`／`revoke_reason`（all-or-nothing 制約）と取り消し可能な承認の部分インデックスを追加。
- `POST /api/v1/approvals/[id]/revocations` を新設: 承認者のみ・理由必須・監査キーによる冪等リプレイ。worker とはセッション advisory ロックで直列化。いかなる副作用よりも先に Tool 呼出しを rejected・承認要求を revoked とし、セッション状態を復帰し、監査＋イベント行を書き込む。
- Dashboard: 承認済み未実行の Tool 呼出しを一覧化し、取り消しダイアログ（理由必須・リセーブ安全な意図リストア）から操作可能にした。契約（`src/contracts/interactions.ts`）と Dashboard API にも反映。

### 検証結果

- CI: PR #79 のチェック run `46830775868`（typecheck／unit／integration／build／e2e Chromium の単一ジョブ）GREEN（2026-12-02T07:15:43Z 完了）。マージ後の main push run `46834075712` も GREEN（2026-12-02T07:40:09Z 完了）。
- `scripts/workflow-check.ts` に AT28 リグレッションを補完: ドレイン前の取り消しでは何も実行されない、リプレイ／deny／consumed／キーなし／非承認者の拒否、監査と Dashboard への表示。

### ゲート判定

- 本弾の依頼はマイルストーン単位 PR の作成とマージであり、レビューゲート（CTO／QA／PMO）は依頼に含まれていないため未実施。PR #79 は #61 の実装コミットのみを含み（後続マイルストーン #62 は含まない）、依頼者の明示指示により squash マージした。Closes #61 により Issue #61 はクローズ済み（2026-12-02）。
- G2 保留項への #61／#62 の配置は指示書の提案（CTO・PO 承認待ち）のまま。#61 は実装済みとなったが保留項からの解除可否は CTO・PO 承認に含まれるため、サマリー・Gate 対応表ではその旨を併記した。開発指示書は本弾でも変更しない（第21弾の慣例どおり「要件 v1.3 新設反映項目」表の #61「未実装」記述等は次の CTO 承認済み改版で追随予定）。

### PR #79 マージ記録（新規追記 2026-12-02）

- PR #79 = 第22弾の実装本体（Issue #61・7 ファイル）の squash コミット `76bc3fc9c0a3bc9859ff63831ad2137bd5b33cd5`、マージ 2026-12-02T07:36:38Z。Issue #61 クローズ。専有 remote ブランチ `tinaba-ph10-61-hr13-revocation` は削除済み。本弾（進捗書・README の更新 PR）のマージ記録は `pr-workflow` 慣例どおり第23弾で追記する（PR 番号の予測記入はしない）。

## 第23弾：#36 実行レベル lease／fencing Tier0 実装（red-first）と e2e クリーン再走（2026-12-02）

### 背景・依頼

- 依頼元: tinaba（第22弾と同依頼の継続）。第21弾設計書 `docs/ph9-execution-lease-fencing-design.md` に従い、Tier0〜2 のうち **Tier0 のみ**実装した（設計の意思決定者承認＝人間 3 判断点 U1〜U3 は保留のまま着手可能な範囲。U1=B・`AGENTSTACK_STRATA_AUTO_RECLAIM` 既定 off の PO 推奨 B/A/A 暫定適用は変更しない）。Tier1〜2（heartbeat 更新・execution_attempts・sweeper・Idempotency-Key・agent_slots halt・breaker・ops コマンド・effect_intents・§14 監査）は設計承認後でなければ着手しない。

### 実施

- マイグレーション `db/migrations/011_execution_lease.sql`（新設・`src/server/db.ts` 登録。設計 §4 は連番 010 を想定していたが、第22弾 #61 が 010 を先に使用したため本弾は 011 に繰り下げ）: 設計 §4.1 どおり `strata_turns` へ lease_epoch／heartbeat_at／lease_until／attempt_deadline／effect_class／reclaim_count を追加、CHECK 6 種の置換（state 語彙に in_doubt・abandoned を追加、lease_seconds 1〜3600、in_progress は lease 3 列必須、lease_until<=attempt_deadline）と partial index `strata_turns_lease_open`。既存行回填（read 宣言）も設計コメントどおり。`effect_class` 既定は fail-closed の external_write で、chat turn の claim が `'read'` を明示宣言。
- ワーカー改修（`worker/strata-runtime.ts`）:
  - 起動検証（§8）: `runtimeConfig` にサイジング数式（0<L*1000<=3600000、0<H かつ 4H<=L*1000、L*1000<=C、C>=4*provider_timeout+30000〔テストフックゲート時のみ timeout<C へ緩和〕、tick_deadline>=C+30000）。新規 env `AGENTSTACK_STRATA_HEARTBEAT_MS`（既定 10000）／`_ATTEMPT_DEADLINE_MS`（150000）／`_TICK_DEADLINE_MS`（180000）／`_AUTO_RECLAIM`（off|read・既定 off・不正値は起動時 reject）。lease 既定は従来の 120 秒から 40 秒へ変更（設計 §7 の表どおり。変更前は 120 秒だった）。
  - 候補クエリ（§5.1 全文）: caps turn 2／session 4（INV-6）、abandoned 終端、in_doubt 除外、`AUTO_RECLAIM=read` のとき read クラスの lease 過期分のみ候補化（判定は DB 時計 `clock_timestamp()` のみ＝INV-5）。
  - claim: session あたり `pg_advisory_xact_lock` で直列化し、同一 txn 内で epoch+1・lease 列書込み。reclaim/retry は §5.2 の WHERE（lease_until 過期＋reclaim cap）どおり。slot が claim 時点で live でなければ throw→ROLLBACK＋`runtime_claim_aborted_slot_not_live`。
  - commit／settle／failTurn: lease_epoch＋DB 時計の二重フェンス。フェンス拒否は `CommitFenceRejected` で throw→ROLLBACK（台帳増分 0）とし、別 txn に `runtime_commit_rejected` を 1 行だけ残す（INV-1／INV-3）。turn は in_progress のまま（正当な reclaim 側が確定）。
  - §9 フックゲート: `src/server/test-hooks.ts`（新設）に集中実装。AGENTSTACK 系テストフック env は `AGENTSTACK_ENABLE_TEST_HOOKS=1` でのみ有効。ゲートなしのフック env は起動 throw、ゲート on でも NODE_ENV=production または非 loopback BASE_URL なら起動拒否、faultInjection API のパラメータはゲートなしで 400。
  - §10: worker 専用プール（statement_timeout 15s／lock_timeout 5s／idle_in_transaction_session_timeout 30s）を分離、`ensureDatabase` をプール外化。tick 超過検知は in-process watchdog（外部ファイルレベル watchdog は Tier1）。
- drill・テスト:
  - `scripts/lease-fencing-check.ts`＋`scripts/lease-fencing-child.ts`（新設・`npm run test:lease`・CI step 追加）: **FI-T01**（claim 中の advisory lock ハング→`lock_timeout`（55P03）で有界失敗・lock 待ち中 Provider 0 回・kill 後 claim txn ロールバック 0 行）、**FI-C01/C01a**（DB 時計で有効な lease は reclaim しない・Provider 0 回。過期 read turn は reclaim され epoch 2・reclaim_count 1・同一 tick で commit・Provider ちょうど 1 回）、**FI-C01b**（候補確定〜claim の割り込み窓で親が reclaim すると reclaim ちょうど 1 回・takeover された側の UPDATE 0 行・二重叩き禁止）、**FI-E01**（lease 過期後の commit fence 拒否→ROLLBACK・台帳／usage 増分 0・`runtime_commit_rejected` 1 件）、**FI-E01b**（Provider 失敗経路の failTurn も同一フェンス→failed 確定・usage・失敗発 interaction 作成none・拒否 1 件のみ）、**FI-E02a**（reclaim cap turn 2／session 4 到達で候補からも reclaim SQL でも 0 行）、CHECK 境界。drill 次元は timeout 1s／L 2s／C 6s。
  - 既存スイートへの追加: **FI-G01**（`test:kill`: ゲートなしフック env は起動拒否・faultInjection はゲートなし 400 で台帳書込み 0・ゲート on 起動時のみ監査 1 行）、**FI-L09**（`test:workflow`: 承認有効期限切れの消費試行は失敗確定）、**FI-L10=S13**（`test:runtime:strata`: 応答なし Provider を provider_timeout で失敗確定・質問 1 件・自動再試行なし。S3／S4／S9 を lease 対応へ更新）。
  - `worker/strata-runtime.test.ts` に単体 14 件追加（config 数式境界・AUTO_RECLAIM 拒否・CHECK 境界）。
- red-first: 先に赤試験（vitest 12 failed・例: expected 120 to be 40）をコミットし、別コミットで実装して緑へ。CI は red を通さない（赤の証拠ログは PR 本文に記録）。
- P12 前提の起票: 承認有効期限 `approval_ttl_minutes`（既定 240）・DB 時計判定・FI-L09d を **Issue #81** として登記。
- ローカル Playwright Chromium headless shell の欠損復旧（下記検証結果）。

### 検証結果

- 全 CI 同等スイート green（typecheck・unit 61 件・test:integration・test:workflow〔FI-L09 含む〕・test:acceptance・test:interaction・test:events・test:fault・test:usage・test:contract・test:contract:strata〔未設定につき SKIPPED〕・test:kill〔FI-G01 含む〕・test:runtime:strata〔S1〜S13・FI-L10 含む〕・test:lease〔FI-T01／C01／C01a／C01b／C02／C03／E01／E01b／E02a／E03 全 PASS〕）。
- test:e2e: 第22弾後にローカルで 10 failed が再現したが、原因は Playwright Chromium バイナリ（chromium_headless_shell-1194）のローカルキャッシュ欠損でありコード不退行ではないと特定。復旧後、本弾ツリーで **10 passed（37.7s）** を確認。
- 設計からの逸脱（意思決定者承認時の確認事項）: (1) Tier0 は heartbeat 更新者を持たないため lease は claim 時 L 秒固定（fail-closed。延長は §5.3 の Tier1）、(2) watchdog は in-process のみ（外部ファイルレベル watchdog は Tier1）、(3) 追加テストフック IN_CLAIM／AFTER_CANDIDATE（§9 ゲート配下）、(4) `AUTO_RECLAIM` 空文字は off とみなす、(5) fence 喪失時は `CommitFenceRejected` で throw し turn は in_progress のまま正当 reclaim に委ねる、(6) マイグレーション連番は設計 §4 の 010 に対し実装は `011_execution_lease.sql`（010 が使用中のため。設計書反映時に統一）、(7) lease 既定 40 秒に対し運用が `AGENTSTACK_STRATA_TIMEOUT_MS`>lease を `AUTO_RECLAIM=read` と併用すると Provider 二重呼び出し窓が開く（既定 T=30s<L=40s は安全。サイジング制約 L*1000<=C は検証済みだが T と L の関係は起動検証対象外）。

### ゲート判定

- CTO→QA→エスカレーション→PMO のレビューゲートを指摘ゼロになるまで反復し、通過後に PR 作成（レビュー明細は PR 本文が正本）。**#36 は Tier0 実装ではクローズしない**（設計の意思決定者承認＝U1〜U3 と Tier1〜2 が残るため PR 本文は "Relates to #36"）。PR は作成のみでマージしない（マージは人間の承認ゲート）。#40 実環境実施・Limited preview 立会い等の人間承認ゲートはそのまま残る（エージェントは代行しない）。マージ記録は `pr-workflow` 慣例どおり PR マージ後に後弾で追記（PR 番号の予測記入はしない）。
- 同一依頼の carry として **#62**（AT29 標準 UI 非依存の正式受け入れスクリプト `npm run test:acceptance`・CI 組み込み）も本ブランチに含む（第23弾実装）。main の第22弾（PR #79）は #61 のみで、#62 の日付記録は本節をもって代える。

### 第23弾追記：レビューゲート通過状況（2026-12-03）

- CTO・QA・エスカレーションエンジニアの各レビューゲートを指摘ゼロになるまで反復して通過した（最終是正コミット `e37c3a4`＝2026-12-02T22:39Z。裸日付の規約どおり見出しは JST で 2026-12-03）。判定と指摘→対応の明細は PR 本文が正本。ここには是正で追加した事実のみ記す。
- 追加した台帳イベントと検証（`worker/strata-runtime.ts`・drill `scripts/lease-fencing-check.ts`）:
  - `runtime_lease_expired_awaiting_human`（既定 `AUTO_RECLAIM=off` で自動復帰不能な lease 過期 turn を人間待ちとして可視化。turn+epoch+mode の summary 完全一致で dedup・FI-E03）。診断用の `strata_turns.lease_owner` 列を追加（マイグレーション `012_execution_lease_owner.sql`）。
  - `runtime_commit_db_error`／`runtime_fail_turn_db_error`（commit・failTurn トランザクションが DB エラーで失敗したとき、Provider 課金が発生済みの可能性があるため自動再試行せず有界 1 行の痕跡を残して再 throw。台帳増分は COMMIT 応答喪失（in-doubt）窓があり得るため「未確認」と表現し、観測 Provider usage を添記。drill FI-C02／FI-C03。テストフック `AGENTSTACK_STRATA_TEST_FAIL_IN_COMMIT`／`AGENTSTACK_STRATA_TEST_FAIL_IN_FAILTURN` は `AGENTSTACK_ENABLE_TEST_HOOKS=1` の中央ゲート配下）。`src/server/db.ts` の `withWorkerTransaction` は ROLLBACK 失敗で元の DB エラーをマスクしない。
  - `runtime_commit_rejected`（fence 拒否）は summary 完全一致 dedup と観測 usage 添記へ強化。kill switch 破棄窓は台帳に残らないため、破棄 stdout に観測 usage を添記し runbook §6 に証跡なし窓として明記。
- 監視・運用（`docs/runbook-rollback.md` §6）: 「driver／ワーカーの停止と監視」節（watchdog の exit(1)・TCP 接続不能＝停止と 503＝kill switch の分離監視。停止中は announce も走らない。常駐は supervisor 必須）、診断 SQL（滞留 turn・人間待ちイベント・台帳増分確認）、`abandoned` 化の暫定手順（監査 `strata_turn_abandoned` を残す。ops コマンドと sessions→suspended は Tier1 実装まで）を追記。worker／driver の `/health` は kill switch 発動中 503（drill S6b／S6c）。
- その他: モック worker ループに try/catch と backoff（一時的 DB 失敗 `55P03`／`57014` での無言全停止防止）。lease 過期 announce に session 合計 cap（4）判定を追加（FI-E03 s5）。drill が正典 SQL を driver から import する形に統一（写し退化防止）。docs 追随（diff hunk から機械導出の全列挙）: 開発指示書は G2 行・要件 v1.3 残課題表の #61／#62 の 2 行・更新日行・対応版行（design 更新日参照）、基本設計書は §3 内部API案 revocations 行 1 行・更新日行・§8 未実装事項の revoked 条目（解消追記）、`docs/r0-approval-support.md` は AT 表ヘッダ行・AT29 行の 2 行、README は残課題表 #81 行・開発の現状（既追随。同節のゲート状態語の正本宣言文を開発指示書基準へ是正）・ビルドとテスト表の `npm run test:acceptance`／`npm run test:lease` 2 行と CI 実行順の列挙行、`docs/runbook-rollback.md` は §6、進捗書は更新日行・サマリー・現在地・残課題表と本弾記録（下記 PR #80 マージ記録小節を含む）。
- 検証（是正含む）: typecheck・unit 61・test:integration（マイグレーション 012 含む 2 連打）・test:workflow・test:acceptance・test:lease（FI-E03／FI-C02／FI-C03 含む）・test:runtime:strata（S6b／S6c 含む）green。

### PR #80 マージ記録（新規追記・2026-12-03）

- PR #80 = 進捗書・README 追随（第22弾マージ記録と現在地追随）の squash コミット `50eba7f530a8cbb8cc0a102dd48947bc66d2e097`、マージ 2026-12-02T09:08:25Z。専有 remote ブランチは削除済み（remote ブランチは `main` のみ）。

## 第24弾：PO 承認 3 件の記録追随と PR #82 マージ（2026-12-03／承認者: PO）

### 背景・依頼

- PO が保留項目 3 件を承認した（2026-12-03、各 Issue に承認記録コメントを転記。3 件とも 04:17:24Z）:
  - **Issue #40**（PH10/M3 実ランタイムゲート・G3 出口項目の実環境実施）: **方針側**の承認。実施には認証情報・エンドポイント設定の整備、実施日程と人間立会いの手配、残存リスクの CEO 承認という人間ゲートが引き続き必要。
  - **Issue #36**（実 runtime 接続向け実行レベル lease／fencing 設計）: 設計の意思決定者承認が完了（第21弾の設計書はそれまで PO エージェントの模擬協議だった）。ユーザー 3 判断点 U1〜U3 は PO 推奨（B/A/A）を採り暫定追随適用（同ユーザー確認は本弾内で完了。下記実施参照）。
  - **Issue #62**（AT29 標準 UI 非依存の正式受け入れテスト記録）: モックレベル（部分成立）の記録を受理。
- 併せて PR #82（第23弾の実装本体）に対し「マージしてください」の指示が出た。
- マージ指示の後、同日にユーザー 3 判断点 U1〜U3 の確認も受領（PO が B/A/A を確定。2026-12-03T08:16:59Z に Copilot セッション上で承認表明、2026-12-03T08:20:09Z に Issue #36 の承認記録コメントへ転記）。確認内容は暫定値どおりで PO 推奨と一致したため、設計切替と影響する drill の再実行は不要。

### 実施

- PR #82 は CI green・マージ可能状態を確認のうえ squash マージ（下記 PR #82 マージ記録小節）。専有 remote ブランチ `tinaba-ph10-release-gate-g3` を 2026-12-03T04:23Z に削除（本記録 PR のブランチ `tinaba-po-approval-record` はその後ろに push したもので、マージ時に削除される予定）。
- 3 Issue に承認記録コメントを投稿（承認の境界を明記: #40 は実施ゲート継続、#36 は Tier1〜2 と実環境適用を #40 と連係の実装継続事項としてクローズ、#62 は G2 保留項からの解除は G2 総合判定に含まれるとしてクローズ）。Issue #36（2026-12-03T04:24:14Z）・Issue #62（2026-12-03T04:24:17Z）をクローズ。
- design.md §7 の 2026-12-01 lease／fencing 項を追随: 状態に 2026-12-03 更新として意思決定者承認完了を注記。**DR-LEASE-01 を付与**（既存 DR 命名規約 DR-CMR-01／DR-DEPLOY-01 に従う）。U1〜U3 は PO 推奨の暫定追随適用とし、Limited preview 入口での人間確認で推奨と異なる判断が出た場合は設計変更として再承認する。
- docs 追随（全箇所は本節末の追随列挙）。
- U1〜U3 確認完了の受領後、ph9 設計書の「暫定（ユーザー確認待ち）」注記と design.md の確認未了注記を確定（PO 2026-12-03）へ追随し、§11 の U1〜U3 関連 2 項目（PH9 入口の記録項目と Limited preview 入口条件）を充足に更新した。§16 の再評価条件（CX-09 と G3 の reclaim 訓練合格後に read のみ ON 等）は技術条件として維持。

### 検証結果

- PR #82 マージ前後の検証: PR チェック run `47027370902` GREEN（通過後にマージ）、マージ後 `origin/main` push run `47034838688` GREEN（2026-12-03T04:26:10Z 完了）。squash コミット `f6124349`。
- 本弾はドキュメントと Issue 記録の追随のみでコード・テスト変更なし（CI 同等スイートの再実行は行わない。ドキュメントの機械自査は実施）。

### ゲート判定

- 本弾はゲート通過判定そのものではない。**G2 総合判定は PO・CEO 承認待ちのまま**（#61／#62 は解消済みだが保留項からの解除可否は G2 総合判定に付す。AT30〜AT32 は未出現）。**G3 は進行中**: #40 の実環境実施（認証情報・人間立会い・残存リスクの CEO 承認）、Limited preview 立会人、P13（2026-12-11）の稼働条件実測、#48、#63 が人間・環境ゲートとして残る（エージェントは代行しない）。
- 本弾（記録追随 PR）のマージ記録は `pr-workflow` 慣例どおり次弾で追記する（PR 番号の予測記入はしない）。

### PR #82 マージ記録（新規追記・2026-12-03）

- PR #82 = 第23弾の実装本体（Issue #62 AT29 正式受け入れスクリプト `npm run test:acceptance` の CI 組み込み＋Issue #36 Tier0 lease／fencing 実装〔FI-T01／C01／C01a／C01b／C02／C03／E01／E01b／E02a／E03 drill 含む〕＋CI レース修正 `scripts/interaction-check.ts`）の squash コミット `f612434981c98c81148828d497472f55cb03685d`、マージ 2026-12-03T04:22:59Z。Issue #36・#62 クローズ。専有 remote ブランチ `tinaba-ph10-release-gate-g3` は削除済み。レビューゲートと drill の明細は第23弾と PR 本文が正本。

### 第24弾 docs 追随列挙（diff hunk から機械導出）

- 開発指示書 `docs/development-instructions.md`: 更新日行、フェーズ一覧 PH7 行、Release Gate 対応表の G1 行（#36 クローズ注記）・G2 行（#62 マージ・PO 受理追随）・G3 行（#36 クローズ追随）、要件 v1.3 新設反映項目表の AT29 行（#62 マージ・クローズ追随）、完了済みフェーズの PH7 行（#36 クローズ追随）、revoked 行の提案配置セル（#36 クローズ注記）、PH7 記録の状態行（2026-11-27 時点の #36 表記への補充注記）、PH9 記録の状態行末尾と PH10 残出口条件行の #36 記述（同型の 2026-12-03 クローズ注記）。
- 基本設計書 `docs/design.md`: 更新日行、§7 技術判断記録の 2026-12-01 lease／fencing 項（意思決定者承認追随・DR-LEASE-01・U1〜U3 暫定追随適用と確認未了の注記＝項末尾への 2026-12-03 追記 2 段（2 段目は U1〜U3 確認完了の再更新注記）、PH9 入口条件要約リストの migration 番号行・U1〜U3 記録行・#36 意思決定者承認行への注記を追加）、§3 内部API案 revocations 行（#61 の解除判定主体を G2 総合判定へ統一）。
- lease／fencing 設計書 `docs/ph9-execution-lease-fencing-design.md`: 冒頭状態行末尾（2026-12-03 承認完了の更新注記と U1〜U3 確認完了の再更新注記）、§4 見出し下へ実 migration ファイル名（011・012）の注記、暫定注記の確定追随（冒頭の表記規約段＝冒頭表・§16 表の「暫定値」列が確定後の値を指す説明を含む、§5.2 見出しと本文＝既定 `off` が U1=B の確定規定である旨、§5 の再 dispatch 本文、§7 見出しと選択肢表 B 行、§14 alarm 文、§15 残余リスク R-01／R-03／R-05 行＝R-01・R-05 の再評価条件セルに確定帰結を追記、§16 更新注記の新設と表 3 行）、§11 PH9 入口条件チェックリスト（意思決定者承認項目と U1〜U3 確認記録項目の充足反映、migration 010 参照行へ実ファイル 011・012 の補足、および Limited preview 入口の U1〜U3 確認完了項目の充足）、§17 の migration 010 参照へ同趣旨の補足。
- R0 承認支援 `docs/r0-approval-support.md`: AT29 行（PR #82 マージ・CI 常時検証組み込み追随。部分成立の格上げはせず）。
- README: 開発の現状 2 行（PH10 行・Release Gate 行）、残 Issue 表の #36 行削除・#62 行削除・#40 行更新。
- 進捗書: フェーズ状態表 PH7 行、Gate 状態表 G1／G2／G3 行、Showstopper 一覧（#40 更新・#36／#62 を解消済みに）、現在地 4 行（フェーズ・ブランチ・直近の検証・未クローズ列挙）、残課題の所在 OPEN 行と OPEN 表（#36／#62 を履歴へ降格・#40 更新）、履歴表見出し（2026-12-03 まで）と行 2 行 prepend（#62／#36）、および本弾記録（上記 PR #82 マージ記録小節と U1〜U3 確認完了の背景・実施追記を含む）。
