# agentstack 開発指示書（フェーズごと）

- 更新日：2026-12-07（構造再編。日付付き改版履歴・承認／実施記録の詳細・完了済みフェーズの実績と PH5〜PH9 詳細・PH10 の日付付き状態 bullet・マイルストーン対応表・旧§13チェックリストらを[指示書アーカイブ](development-instructions-history.md)（凍結）へ逐語移設し、見出し・状態セル・運用注記を圧縮した。**ゲート条件・フェーズの入口／出口条件・フェーズ状態・ゲート結果・承認状態は本改版で変更しない**。）
- 対応版：[要件定義書](requirements.md) 文書版1.3（2026-11-27）、[基本設計書](design.md) 更新日2026-12-06
- 位置付け：開発着手の指示書。共通の使い方・安全条件・作業ルールと、CTO承認済みのフェーズ分割（PH1〜PH10）と各フェーズの入口・出口ゲート、および要件 v1.3 の Release Gate G0〜G4 との対応を定義する。運用上のゲート体系は本書の **PH番号が正本**（基本設計書§4との約束）。
- 要件の正本は[要件定義書](requirements.md)（受入条件・テスト条件は同文書が唯一の正本）。技術設計・仮判断は[基本設計書](design.md)。実績記録は[開発進捗書](development-progress.md)（引き継ぎ文書。フェーズごとの逐語記録は[開発進捗書アーカイブ](development-progress-history.md)）。日付付き改版履歴・承認／実施記録の詳細は[指示書アーカイブ](development-instructions-history.md)（凍結）。
- 承認状態：フェーズ分割（PH1〜PH10）は **2026-11-26 CTO承認済み（承認記録: PR #18 スレッド）**。要件 v1.3 新設反映項目のフェーズ割当は PO 承認を反映済み——#61／#62 の G2 保留項への配置（G2 総合判定・Issue #84・2026-12-03）と #63 の G0 但し書き化（PO 承認記録コメント 7376417417・2026-12-03。#61／#62 と異なりエージェント レビューゲート通過の記録はなく、根拠は当該 PO 承認記録のみ〔詳細はアーカイブ参照〕）。人間 CTO 承認は 2026-12-04 に反映（承認記録コメント 7398991005。承認者 Takashi Inaba は PO・CEO 兼務のまま CTO を追加宣言し独立の CTO 判断として承認。承認範囲は #61／#62 の配置と #63 の但し書き化に限定し、除外事項は同コメント §4 に明記）。エージェントは承認を代行しない〔本書の原則〕。G0 の合格状態（2026-11-27）自体は変更しない。それ以外の v1.3 反映項目のフェーズ割当変更は従前どおり CTO・PO 承認を要する（「要件 v1.3 新設反映項目」節参照）。承認の全履歴は[指示書アーカイブ](development-instructions-history.md)。

## 目次

- [共通の使い方とプロンプト](#共通の使い方とプロンプト)
- [GitHub Copilotへの作業ルール](#github-copilotへの作業ルール)（[開発中に整備するファイル](#開発中に整備するファイル)／[完了報告の書式](#完了報告の書式)）
- [フェーズ計画（PH1〜PH10）](#フェーズ計画ph1ph10)：[使い方](#使い方)／[フェーズ一覧](#フェーズ一覧)／[入口/出口条件（PH5〜PH9）](#各フェーズの入口出口条件ph5ph9)／[Release Gate 対応](#release-gate-対応)／[PH10](#ph10-m3-実ランタイム連携検証最終ゲート)／[要件 v1.3 新設反映項目](#要件-v13-新設反映項目)／[依存関係](#依存関係)／[リポジトリ運用注記](#リポジトリ運用注記)／[旧§13チェックリストとマイルストーン対応](#旧13チェックリストとマイルストーン対応)

## 共通の使い方とプロンプト

このファイルを対象リポジトリに置き、GitHub Copilotの会話に添付するか、ファイルを明示的に参照して以下を依頼してください。ファイル名だけによる自動読込みは前提にしません。

初回モック開発用プロンプト（M0/M1の履歴用）は[指示書アーカイブ](development-instructions-history.md)へ移設済み。

### 継続用プロンプト

```text
requirements.md と現在の実装・テスト・開発進捗を確認してください。
要件整理R0と実装マイルストーンを区別し、明示的に依頼・承認された範囲だけを進めてください。
R0の未決事項を実装担当者の推測で確定せず、実装時は直前までの未完了項目を優先してください。
安全条件を弱めず、未検証の接続は無効のままにしてください。
実行していないテストや実サービス連携を「完了」と報告しないでください。
```

## GitHub Copilotへの作業ルール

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
11. Human Approval（HR13）はAI出力・リクエスト本文のactorIdだけでは成立させない。stale／expired／consumed／actionDigest不一致の承認を再中使用せず、副作用Tool実行直前に承認とPolicyを再検証し、確認できない場合は Fail Closed とする。UI・Channel側の承認だけでゲートを外さない。
12. Standard UI／AgentStack API 経路に Optional Integration や Copilot Managed Runtime（DR-CMR-01）の必須依存を作らない。Channel／Integration を追加する場合は AgentStack API→Governance Plane 経由とし、UI と同じ Risk分類・承認・5枠・予算・版・actionDigest・監査を適用する（HR14）。
13. AT28〜AT34 や Release Gate（G0〜G4）の通過を、文書改訂・モック構成・AIレビューだけでは「通過」と扱わない。実施した版の証跡を記録する。

### 開発中に整備するファイル

- README.md：セットアップ、モック起動、テスト、制約。
- .env.example：変数名と説明のみ。秘密値や実在のテナント情報を含めない。
- docs/requirements.md：要件定義書（要件・受入条件・テスト条件の唯一の正本）。
- docs/design.md：基本設計書（現行構成・実装構成提案・内部API案・目標構成・運用・Provider Readiness・技術判断・仮判断）。
- docs/development-instructions.md：開発指示書（本書。共通ルールと作業ルール、フェーズ別の入口・出口ゲート、Release Gate 対応、現在のフェーズ状態）。
- docs/development-progress.md：開発進捗書（引き継ぎ文書：依頼人の TODO、現在地、次セッション引き継ぎ、残課題のIssue対応表）。タスク・進捗管理は 2026-12-06 より GitHub Issue が正本（PO 指示）で、本文は要約と参照のみ保持する。日付入りの詳細記録は PR 本文と Issue コメントへ書く（過去の追記専用記録は development-progress-history.md に凍結・改変しない）。
- docs/development-instructions-history.md：指示書アーカイブ（凍結。本書から移設した日付付き改版履歴・承認／実施記録の詳細・PH5〜PH9 フェーズ詳細・旧§13チェックリストの逐語保存。以後改変・更新しない）。
- 必要に応じて短いリポジトリ用Copilot指示ファイルを作る。ただし本指示書の全文を常時読込用へ重複コピーせず、安全条件と本書への参照に絞る。

### 完了報告の書式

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

## フェーズ計画（PH1〜PH10）

状態: **承認済み（2026-11-26 CTO承認。承認記録: PR #18 スレッド）**。
作成日: 2026-11-26。根拠: [要件定義書](requirements.md) のマイルストーン（M1/M2/M2-H/M3）・ゲート（Q01〜Q06・R0）と、作成時点の `main`（`ea54edf`）の実績。要件 v1.3 で Q07・Release Gate G0〜G4 が追加され、対応は下記「Release Gate 対応」および「要件 v1.3 新設反映項目」に反映（2026-11-27）。
フェーズの状態は下記「フェーズ一覧」表の状態列が正本。日付付きの状態更新履歴は[指示書アーカイブ](development-instructions-history.md)。

### 使い方

- フェーズの完了扱いは「出口条件」の全項目が**実行済みで記録されている**こと。目標のチェックリストを実績へ転記しない。
- 進捗の細部は PR 本文と Issue コメントに記録し、要約と現在地は [開発進捗書](development-progress.md) へ反映する。このファイルにはフェーズの合格/保留状態のみ更新する。タスク・進捗管理（残タスク・ゲート後続処理・リリース工程 G3 → G4 → 本番リリース）は 2026-12-06 より GitHub Issue が正本（PO 指示・追跡 Issue #111〜#119）で、本書と進捗書は要約と参照のみ保持する。
- 人間承認が必要な出口（R0承認/G0・G1設計レビュー、Q02〜Q05、Q07 RAI初版レビュー、PH6以降の人間検収）は、エージェントが承認を代行しない（暫定判断として P## に記録するにとどめる）。

### フェーズ一覧

| PH | 名称 | 状態 | ゲート種別 |
|---|---|---|---|
| PH1 | M0 基盤・安全条件・データ | 完了 | — |
| PH2 | M1 操作可能なモック＋実ブラウザE2E | 完了 | — |
| PH3 | M2/M2-H モック最小実装（R0前仮実装） | 完了（仮実装扱い） | — |
| PH4 | #5/#4後続対応＋QAハードニング納品ループ | 完了（#5 人間検収 2026-11-27 合格・クローズ済み） | — |
| PH5 | R0 要件ベースライン承認 | 完了（2026-11-27・G0 合格（但し書き解消（2026-12-03）・Must全件レビュー #63 は PO 承認・クローズ、G0 表参照）／G1 合格） | 人間承認 |
| PH6 | CI・技術負債・UX微修正 | 完了（2026-11-27・CI側Chromium検証済み） | 自動化 |
| PH7 | 障害注入・障害時挙動（AT07/AT22系） | 完了（2026-11-27・#11 クローズ。実runtime相当は #36 が 2026-12-03 クローズ＝設計承認・Tier0 反映済み。実環境適用の後続追跡は #113（#40 は 2026-12-05 PO 決定でクローズ済み）） | 検証 |
| PH8 | 使用量台帳・時間/費用上限（AT20/AT26） | 実装・検証完了（2026-11-27・#12 クローズ）。**完了扱い保留**＝P13 は 2026-11-30 PO 承認済み（環境×作業種別マトリクス・design.md §7 同日項）。承認値の実装 #68 は同日実装部反映済み（マトリクス表 `usage_limit_policies` 等）。2026-12-11 稼働条件実測待ち | 人間承認値（承認済み・#68 実装部反映済み・12-11 実測待ち） |
| PH9 | 実ランタイム準備・子エージェント検知/隔離（AT13） | 実装・検証完了（2026-11-27・モック契約レベル・#8 クローズ）。**完了扱い保留**＝選定runtime契約試験実行中（後続追跡は #113。#40 は 2026-12-05 PO 決定でクローズ済み） | 人間承認 |
| PH10 | M3 実ランタイム連携検証 | **進行中**（阻塞Issue #40 は 2026-12-05 PO 決定でクローズ済み。実環境実施と g3-evidence 記録は PO 側で継続） | 最終ゲート |

### 各フェーズの入口/出口条件（PH5〜PH9）

フェーズの完了扱いは「出口条件」の全項目が実行済みで記録されていることで判定する（「使い方」参照）。PH10 の入口/出口条件は下記「PH10」節。日付付きの状態・実績は[指示書アーカイブ](development-instructions-history.md)。PH8・PH9 は完了扱い保留（「フェーズ一覧」表の状態列参照）。

#### PH5: R0 要件ベースライン承認
- 入口条件: なし（直ちに開始可能）。
- 出口条件:
  - Q01（R0担当・UC02操作）確定。
  - R0承認そのものの記録・追跡は Issue **#17**。Issue #4 は Q02/Q04 依存論点（検証Task reviewer枠・P09方針）として PH5 の出口条件に含む（枠割当方針は PH5 の人間判定フローで確定）。
  - Q02 初期runtime/方式の比較と契約試験計画の承認（PH9の入口）。
  - Q03/Q04 Session/Runと版、状態遷移、認証/隔離/保持境界の確定（PH7の入口）。
  - Q05 性能・費用・復旧・保持の数値とMVP/backlog確定（PH8の入口）。
  - Q07 Responsible AI Impact Assessment 初版レビュー完了（G0出口条件。Product Owner・業務責任者・Security／Privacy担当）。
  - Must全件（HR13/HR14、AT28〜AT34 を含む）の受入条件・検証方法のレビューと人間承認。
  - G1 設計レビュー（trust boundary、データフロー、Human Approval、5枠、結果不明、Cost boundary）の合格と対象版の記録。

#### PH6: CI・技術負債・UX微修正
- 出口条件: CIが全PR必須チェックとして機能し、**#9、#10、#13〜#16**がクローズ。E2EがCI側Chromiumで再現合格。

#### PH7: 障害注入・障害時挙動
- 入口条件: PH6のCI基盤、Q03/Q04方向性（session/run境界が障害時挙動の定義に効く）。
- 出口条件: **#11** クローズ（プロセスkill・切断注入で予約維持・自動再送なし・照合が確認できる）、結果不明POSTの受け止め方針が [design.md](design.md) から人間判断済みへ昇格。

#### PH8: 使用量台帳・時間/費用上限
- 入口条件: Q05の数値（上限・保持期間）。PH6のCI。
- 出口条件: **#12** クローズ、暫定P##の数値が人間承認値へ置換。AT33のベースライン指標（UC01完遂率、Time to Intervention、Cost per accepted outcome、Traceability completeness）がPH5で確定した母数・測定窓で算出できること。未取得を0にしない（HR14-05）。

#### PH9: 実ランタイム準備・子エージェント検知/隔離
- 入口条件: Q02で選定した runtime 1つの承認。PH6。
- 出口条件: **#8** クローズ、選定runtime契約試験計画の実行、未確認能力のdisabled維持が検証される。

### Release Gate 対応

運用ゲートの正本はPH番号。要件側 Release Gate（G0〜G4）との対応は下表（詳細は [基本設計書](design.md) §4「段階導入」）。Gate通過は成果物と証跡に紐付け、文書改訂・モック合格・AIレビューのみで次Gateへ進まない。

| Release Gate | 目的 | 本書での対応 | 現状態 |
|---|---|---|---|
| G0 Problem/PRD | 顧客課題と成果の合意 | **PH5**（R0承認）。Q01〜Q07、Product Brief、Responsible AI Impact Assessment初版レビュー | **合格**（2026-11-27。#4／#17 クローズ済み。正式署名「Takashi Inaba（PO・CEO） 2026-11-27」を r0-approval-support.md §13 に記録。RAI v1.0 承認・Q07 解消。**但し書き解消**（2026-12-03）: Must 全件（HR13/HR14/NFR07・AT28〜34）の受入条件・検証方法レビューは Issue **#63** のレビュー記録コメント 7376402486 に逐条記録し、PO 承認（同 Issue コメント 7376417417）のうえクローズ。`docs/r0-approval-support.md` §13 の未決事項表記は同手続の完了により解消（署名文書自体は履歴として不改変。レビュー充足は受入条件・検証方法のレビューの充足であり、HR13 の provider 側（実環境）検証は PH10 残出口条件として残る）。PO 以外のロール（業務責任者・Security/Privacy 等）は PO・CEO 一任（RAI §9 参照）。日付付き詳細履歴は[指示書アーカイブ](development-instructions-history.md)参照） |
| G1 Architecture/Threat | 境界と失敗モードの合意 | PH5承認時に対象版の設計レビューとして記録（trust boundary、データフロー、Human Approval、5枠、結果不明、Cost boundary。入力は基本設計§3・§4） | **合格**（2026-11-27。設計レビュー全項目 PO・CEO 承認。事前点検報告 `docs/g1-design-review-precheck.md`・PR #28 `dcc30c2`。残論点は Issue 管理＝#36（2026-12-03 クローズ）、#61（2026-12-02 クローズ）） |
| G2 Mock/Integration | Safetyの決定論的検証 | PH2/PH3のモック・DB統合・E2E証跡＋未実行項目と理由の可視化（PH6のCIで再現） | **通過判定合格**（PO 承認 2026-12-03。承認記録受け皿: Issue #84（記録後にクローズ）。承認者 tinaba（PO。進捗書 2026-11-27 署名記録のとおり CEO 兼務。CEO キャパシティを要する実施後残存リスク承認は #40 の別項目として切り分け）。承認条件「CI で問題なし」は main push run `47087046420` GREEN〔HEAD `eeae1f4`・CI ワークフロー単一ジョブ typecheck / unit / integration / build / e2e（Chromium）・`npm run test:acceptance` を含む〕で充足。保留項 #61／#62 は本判定で解除。AT30〜AT32（実Integration 対象未出現・出現時に契約試験とセットで判定）は通過判定合格と別に継続条件として保持。人間 CTO 承認は 2026-12-04 に反映済み（承認記録コメント 7398991005。ただし同記録 §4 は「G2 通過判定合格の再判定」を明示留保）。旧保留項の経緯と証跡の詳細は[指示書アーカイブ](development-instructions-history.md)参照） |
| G3 Contract/Preview | 実Provider能力の検証 | PH7（障害注入）・PH9（契約試験）・PH10（Limited preview、rollback／kill switch） | **進行中**（準備マージ済み：kill switch（環境変数方式・即時失効機構は現状なし。README に記載の認証の既知の穴 4 項目（セッション即時失効を含む）の方針決定は Issue #85）、`docs/runbook-rollback.md`・`docs/g3-evidence.md`＝PR #41 `2a69bf6`。Strata 実_probe 初回 2026-11-28：6 PASS／0 FAIL／1 SKIPPED（PR #49 `f5bfc7b`、#50 `437a773`）。Azure 認証方式は決定①「strata-client に Cloudflare Access サービス トークン対応」を採択（PR #89 マージ済み）。エンドポイント／サービス トークン設定は開発中の管理画面から設定する形（Issue #94・実装は PR #97 にてマージ済み。秘密値の保管は Azure Key Vault 対応 PR #109・実環境投入待ち）。Cloudflare サービス トークン発行は PO 決定により不要（Zero Trust 不使用）。M2-H ゲート充足確認（R0 承認状況の最終確認。2026-11-28 の充足承認は据え置き）は #111 で追跡。Issue #40 は 2026-12-05 クローズ（決定記録コメント 7433204674）; 実環境実施と g3-evidence 記録（#113）および実施後の残存リスク承認と G3 完了判定（#114・PO・CEO）は依頼人側の人間作業として継続〔エージェントは代行しない〕。工程トラッキングは 2026-12-06 より GitHub Issue 正本: #111（M2-H ゲート充足確認）・#112（Limited preview 範囲定義）・#113（実環境実施と g3-evidence 記録）・#114（残存リスク承認と G3 完了判定）・#119（リリース工程トラッキング）、詳細は開発進捗書参照。日付付き詳細履歴は[指示書アーカイブ](development-instructions-history.md)参照） |
| G4 Production | 本番運用可否の判断 | PH10出口以降（M4運用採用判断。現行PH体系では未分割、着手前にフェーズ追加をCTO承認） | 未着手（工程トラッキングは 2026-12-06 より GitHub Issue 正本: #117（G4 準備・先行フェーズ追加の CTO 承認と運用採用判断）・#118（レビューゲート繰り越し minor 事項的一括対応）。判断材料は docs/rc-checklist-g4.md） |

> 注記: PH3のM2/M2-Hは R0承認前・G1未通過の**仮実装**として実施したもので、G1/G2の通過実績とは扱わない。G1/G2の正式通過判断はPH5の承認とPH6のCI証跡で行う。

### PH10: M3 実ランタイム連携検証（最終ゲート）

- 目的: 要件書のM3。選定runtime1つの承認済み範囲だけを実接続で検証。
- 入口条件: PH7〜PH9完了、実認証/隔離の準備、M2-Hゲート（R0承認＋M2基盤）充足。
- 出口条件: AT/HRの該当Mustが実環境で合格、残存リスクの人間承認。G3出口項目（対象版の契約試験、障害注入、Limited preview、rollback／kill switch）の実環境での実施記録。**本番公開は別途判断（G4＝M4運用採用は現行PH体系では未分割）**。
- 状態（進行中）:
  - 入口条件「PH7〜PH9完了」は**未充足**（PH8・PH9 が完了扱い保留のため）。本フェーズは**準備作業のみ先行実施**（kill switch・runbook・probe 等）であり、出口ゲート判定は残作業と PH8/PH9 完了扱い確定後の人間承認を待つ。先行実施の可否は 2026-11-28 の PO・CEO 決定（Strata 接続・M2-H 充足承認）で担保。
  - 準備マージ済み: kill switch（環境変数 `AGENTSTACK_KILL_SWITCH` で worker の claim と新規 Session 起動を停止＝自動進行のみ停止、人間の判断系 API は常に通過。実装 `src/server/kill-switch.ts`。admin token 失効との連動は未承認提案で**未実装**。セッション即時失効（kill switch と admin token 失効の連動の可否を含む）の方針決定は Issue #85 で追跡中）、運用レベルrollback runbook `docs/runbook-rollback.md`、G3 証跡台帳 `docs/g3-evidence.md`（PR #41 `2a69bf6`）。
  - 2026-11-28 の PO・CEO 決定: 接続先 runtime＝オンプレ **Strata**（ホスト型・OpenAI 互換エンドポイント）、秘密管理（開発＝環境変数、本番＝Azure Key Vault／AWS Secrets Manager＋managed identity、公開はHTTPS必須）、M2-H ゲート充足は承認済み、Limited preview 対象ユーザーは **Entra ID security groups** で定義（上流 SAML federation→Entra ID ゲートウェイ→OIDC groups claim）。
  - #48（グループ→role→LLMモデル許可）は設計とも**PO 承認済み**: 2026-12-03 PO 決定（初期設計は最上位ロール 1 つのみ。決定記録コメント 7376348765）、設計提案 v0 は 2026-12-06 に PO 承認（設計の正本は design.md §7 2026-12-06 項・Entra ID 設定手順は docs/runbook-idp-setup.md。Phase 1 実装は PR #105 で main 反映済み、ロール×provider 許可マトリクスも PO 承認済み＝コメント 7455405312。Issue #48 クローズ済み）。PR #51 の管理者アカウントのみログイン可能（`eb3b269`）は IdP 障害時の**緊急ログイン（break-glass）**として正式化（2026-12-06 PO 決定・Issue #106）: `AGENTSTACK_EMERGENCY_LOGIN_ENABLED` フラグ（既定 off・fail-closed）でのみ有効。解消範囲外となった項目（パスワードローテーション・セッション即時失効・有効期限切れ自動ログアウト・MFA 代替）は Issue #85 で追跡。
  - エンドポイント（2026-12-05 提供）: ローカル `http://tinaba3:8080`（OpenAI 互換 `/v1`・API キー付きで疎通確認済み・契約プローブ PASS=7／FAIL=0／SKIPPED=1）と Azure 展開時 `https://llm-harumi-01l.globaldtsols.com/`（Cloudflare Access 背後）。Azure 認証方式は決定①「strata-client に Cloudflare Access サービス トークン対応（`CF-Access-Client-Id`／`CF-Access-Client-Secret` ヘッダー）」を採択（案②の Access ポリシー回避は非採択。片方のみの設定は fail-closed で拒否。実装は PR #89（squash `e6bcd62`）マージ済み。技術決定記録は design.md §7 の 2026-12-05 項）。**Cloudflare サービス トークン発行は PO 決定により不要**（Zero Trust 不使用・Issue #94 コメント 7458263201・7458451238 参照）。管理画面エンドポイント設定（Issue #94・開発中の管理画面から設定する形）は PO が開発指示済みで PR #97 にて実装マージ済み（秘密値の保管は Azure Key Vault 対応 PR #109・実環境検証と実運用設定待ち）。
  - 残出口条件: lifecycle 能力（`answer`/`approval_decision`/`complete`/`reconcile`/`child_agents`）の Strata 接続 → HR13 provider側テスト（provider 側 Approve 経路の不存在、非特権 actor の権限昇格拒否）→ 実障害注入（timeout／結果不明／順序逆転＋台帳整合性）→ kill switch 操作訓練 → **Limited preview** 実施 → 残存リスクの人間承認。並行で #36（実行レベル lease/fencing。2026-12-03 注記: 設計承認・Tier0 反映済みでクローズ。実環境適用は残作業で継続）。恒久的な公開HTTPSエンドポイント＋正当なTLSが必要（2026-11-28 の probe は一時的トンネル経由で、トンネル障害はテストFAILではない）。g3-evidence（Azure エンドポイント実測記録）と実施後の残存リスク承認は PO 側の実作業〔エージェントは代行しない〕。
  - **本節の出口条件は変更しない**。工程トラッキングは GitHub Issue 正本（#111〜#114・#116・#119。詳細は開発進捗書「残課題（OPEN）」表参照）。日付付きの状態更新記録の過去分は[指示書アーカイブ](development-instructions-history.md)（凍結・追記しない）。新規の記録は PR 本文・Issue コメントへ書く。

### 要件 v1.3 新設反映項目

要件 v1.3 の統合で生じた新要件・未実装項目（細目は [基本設計書](design.md) §8「未実装のまま残したもの」）。下表のPHへの組み込みは本書の提案であり、実装着手は Issue 起票と CTO・PO のフェーズ承認の後。R0承認を待たずに安全に進められるかを基準に配置する。

反映状況（2026-11-27 提案／#61・#62・#63 は 2026-11-29 起票済み）: フェーズ割当は PO 承認を反映済み——#61・#62＝G2 総合判定に包含で 2026-12-03 通過判定合格、#63＝G0 但し書きとして 2026-12-03 解消。人間 CTO 承認〔承認記録コメント 7398991005・2026-12-04〕は #61／#62 の配置と #63 の但し書き化に限定して反映済み。G2 通過判定合格の再判定・AT30〜AT32・実環境実施・#85・#48・フェーズ分割本体は承認対象外〔承認記録 §4〕。

| 項目 | 根拠 | 現状 | 提案配置 |
|---|---|---|---|
| Responsible AI Impact Assessment 初版 | Q07/NFR07/AT34 | **作成・承認済み**（`docs/responsible-ai-impact-assessment.md` v1.0、2026-11-27 に PO・CEO レビューで承認＝Q07 解消、§9 にレビュー完了記録） | PH5 完了 |
| Human Approval の revoked 遷移・照会・UI | HR13/AT28一部 | 拒否・期限切れ・消費済み・actionDigest不一致の拒否は実装済み（P12）。**revoked は 2026-12-02 マージ済み**（PR #79。`db/migrations/010_hr13_revoked.sql`・`POST /api/v1/approvals/[id]/revocations`・ダッシュボードの承認カード／取り消しダイアログ・workflow-check に AT28 リグレッション。Issue #61 クローズ） | **#61 解消**（HR13の7状態はv1.3でMust確定。Q03/Q04依存の拡張（Run境界・隔離）は #36（2026-12-03 クローズ。実環境適用の後続追跡は #113・#40 は 2026-12-05 PO 決定でクローズ済み）と調整） |
| AT29 Standard UI Independence 受入試験 | HR14-01 | 現行モック構成は実質 Local Runtime 単独。**恒久スクリプトは 2026-12-03 マージ済み（PR #82・squash `f612434`。実装 2026-12-02・進捗書第23弾）**（`scripts/acceptance-check.ts`＝`npm run test:acceptance`。API のみで UC01/UC02 完走＋API 直呼び同一 Governance の負例＋Optional Integrations 全環境変数未設定と mode=mock をアサート。CI 常時検証に組み込み済み）→ **#62 は 2026-12-03 クローズ** | **#62 解消**（モックレベル＝部分成立の記録は PO が 2026-12-03 受理。G2 保留項からは 2026-12-03 の G2 総合判定通過判定合格で解除） |
| AT30〜AT32（Integration隔離・Channel等価性・Cost/Lifecycle独立） | HR14-02〜06 | 実装対象Integrationなし。「対象がいない」ことを通過と扱わない | Integration候補出現時（PH9以降）。契約試験記録とセットで判定 |
| AT33 Product outcome・追跡性計測 | 要件§0.5/NFR04〜06 | 指標・母数・測定窓は Q05（PH5）で確定、計測実装済み（PH8 `/api/v1/usage`: UC01完遂率・介入平均待機・追跡完全性。Strata probe で usage（token）取得は検証 PASS。費用はオンプレ構成で該当なし＝未取得（未取得を0にしない＝HR14-05））。正式 Baseline は 2026-12-11 の稼働条件実測で確定（2026-11-30 PO 承認で baseline 判定は実装後の実測検証へ変更・#68。P13 上限値への Q05 ±20% 再承認は不適用だが、AT33 Baseline 正式値の確定は別途人間承認を要する） | 定義・実装完了。残は Baseline 正式値（P13 承認済み・#68 実装部反映済み・12-11 実測待ち） |
| DR-CMR-01（CMRをStandard UI／必須Hosting Runtimeに不採用） | 要件§1.9 | 承認待ちのProduct Decision。開発ではCMR介在経路を作らない | 作業ルール化（「GitHub Copilotへの作業ルール」ルール12） |

### 依存関係

```mermaid
graph LR
  PH5[PH5 R0承認（Q01-Q07・G0）] --> PH7[PH7 障害注入]
  PH5 --> PH8[PH8 使用量・上限]
  PH5 -->|Q02| PH9[PH9 ランタイム準備]
  PH6[PH6 CI・技術負債] --> PH7
  PH6 --> PH8
  PH6 --> PH9
  PH7 --> PH10[PH10 M3 実連携]
  PH8 --> PH10
  PH9 --> PH10
```

### リポジトリ運用注記

- マージは `.github/skills/pr-workflow/SKILL.md`（PR #58 `28579a3` でマージ済み）に従い `gh pr merge <n> --squash`。**依頼者（意思決定者）の明示的なマージ指示がないまま実行しない**（GitHub の review approve は指示の代用にならない）。#50 以降 squash が慣例化し pr-workflow スキルで明文化。本リポジトリは head ブランチの自動削除がオフ（`delete_branch_on_merge=false`）で、マージ直後に `gh pr view <n> --json state,mergedAt,mergeCommit` を照合してから `git ls-remote --heads origin <branch>` で残存確認し `git push origin --delete` で手動削除する（ブランチ先削除はPRを自動CLOSEDする。復旧は同一HEAD再push→`gh pr reopen`→再マージ）。PR #6 事故の教訓: `-m` はマージ戦略選択のオプションで、件名・本文は `-t`/`-b`（`--merge-message` は存在しない）。日付付きの履歴（PR #6 事故の経緯・squash 移行記録）は[指示書アーカイブ](development-instructions-history.md)。
- エージェントによる文書レビューでは、依頼内容に応じて `cto`、`pmo`、`qa-engineer` 等の専門スキルを起動し、指摘の重大度とAPPROVEを明示する。
- PR本文のIssue参照は原則 `Related to #N`（閉じない）。クローズ意図のある `Closes #N` は人間方針が確定しているIssueのみ。
- 検証結果の明細はPR本文/コメントに置き、ドキュメントにはコミットSHA・PR番号・日付・結果の要約のみ書く（SHAは短縮形でも検索可能だが実在するもののみ）。

### 旧§13チェックリストとマイルストーン対応

旧§13チェックリスト（各段階の仕様チェックリスト）と「マイルストーンとPHの対応」表は v1.2 体系で編成されたもので、v1.3 の新要素（Release Gate G0〜G4、HR13/HR14、AT28〜AT34、Q07、DR-CMR-01、Product outcomes）を反映していない。両者は[指示書アーカイブ](development-instructions-history.md)へ移設し、履歴・対照用として使用する（旧§13本文は原文保持の規則により不改変。旧表記「M」は旧§13チェックリストと旧進捗記録でのみ使用する）。実運用のゲート判定は本書の「フェーズ一覧」「Release Gate 対応」「要件 v1.3 新設反映項目」を優先し、PH5〜PH9 の実施詳細は同アーカイブ参照。