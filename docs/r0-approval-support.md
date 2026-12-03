# R0（PH5）承認支援資料 — エージェント起草ドラフト

> **⚠️ この文書はエージェントが起草したドラフトです。人間の承認ではありません。**
> PH5 は人間ゲート（開発指示書 PH5: 「担当: 人間（意思決定者）＋文書支援。エージェントは比較表・論点整理まで」）であり、
> 本書の各「ドラフト案」は判断の材料を整理したものにすぎません。確定は各 Q の担当者（人間）が行い、
> 本書末尾の「R0 承認記録テンプレート」に記録してください。ドラフト案がそのまま採用されたように読める記述は禁止です。
>
> 作成日: 2026-11-27 / 起草: コーディングエージェント（CTO・Product Manager との模擬協議の経緯は
> [開発進捗書](development-progress.md) の 2026-11-27 記録を参照。模擬であり正式な協議記録ではない）。
> 対象版: 要件定義書 v1.3 / 基本設計書 現行 main（`7b3db9c`）。
>
> **ステータス（2026-11-27）: Q01〜Q07 と Issue #4（方針 B）の人間判断をユーザー（意思決定者）よりチャットで受領（§13-1 に記録）。G1 設計レビューは全 6 項目ユーザー承認（2026-11-27・§12）。Issue #5 人間検収はキャプチャにより全項目合格（2026-11-27・Issue #5 に記録しクローズ）。
> 正式な氏名・署名（**Takashi Inaba／PO・CEO**）を §13 テンプレートに記録済み。**PH5 の人間ゲート記録は完了**。残る未決事項は Must 全件レビュー（§13）と各ロールの個別指名（PO・CEO に一任中）。**
>
> **追記（2026-12-03）: Must 全件レビュー（§13）は Issue #63 の手続完了により解消——レビュー記録コメント 7376402486・PO 承認記録コメント 7376417417・2026-12-03T11:14:45Z クローズ。上記ステータス文と §13／§13-1 の「未実施」表記は 2026-11-27 時点の履歴（署名文書自体は不改変）。ゲート状態語の正本は開発指示書 G0 行。**

## 1. 位置付け（PH5 ↔ Release Gate）

- PH5 の出口条件充足が **G0（Problem/PRD）通過**。G1（Architecture/Threat）は「PH5 承認時に対象版の設計レビューとして記録」（開発指示書 G 表）。
- 本書は開発指示書 PH5 の成果物のうち、**文書支援としてエージェントが作れる部分**（Q01〜Q07 の比較表・論点整理、Baseline 案、RAI 初版ドラフト）を揃える。承認自体は人間の署名で成立する。

## 2. Q01〜Q07 判断支援表

| Q | 論点（要件§1.8 要約） | 担当ロール | 期限 | 本書のドラフト |
|---|---|---|---|---|
| Q01 | UC02 の対象システム・操作・副作用・実/模擬 | 業務責任者 | R0工程2完了前 | §3 |
| Q02 | 初期 runtime と方式（自前/SDK/ホスト型） | 技術担当・環境管理者 | R0工程3完了前 | §4 |
| Q03 | Session/Run 分離、状態・配信遷移 | 技術担当 | R0工程4完了前 | §5 |
| Q04 | 配置・認証・ACL・保持 | 環境管理者・運用担当 | R0工程4完了前 | §6 |
| Q05 | 性能・費用・復旧の数値と測定定義 | 業務責任者・運用担当 | R0工程5完了前 | §7 |
| Q06 | 回帰/E2E・障害注入の再確認 | 検証担当 | M2着手前 | §8 |
| Q07 | Responsible AI Impact Assessment 初版 | PO・業務責任者・Sec/Privacy | G0完了前 | §9 |

### 3. Q01: UC02 の候補操作（ドラフト案）

現行実装で**証跡が成立している**人間判断→実行経路は以下。UC02 の「代表操作」の候補として整理した。

| 候補 | 内容 | 副作用 | 現状態 |
|---|---|---|---|
| A. 手動ハンドオフ（manual slot） | 返信案の DB 保存→コピー→外部反映の自己申告（外部送信は行わない） | DB 書込みのみ（外部送信なし） | 実装・E2E 済み（manual-handoff.spec） |
| B. 承認付き模擬 Tool 実行 | Tool 呼び出し案→人間の permission/budget 判断→MockAdapter 実行→照合 | モックのみ（実副作用なし） | 実装済み（M2-H、P12 actionDigest 束縛） |
| C. Session 完了記録 | 検証結果レビュー→完了承認→枠解放 | 枠解放（モック） | 実装・E2E 済み |
| D. 実システムへの操作 | （対象未定） | 実副作用 | **未実装・対象システム未定** |

- ドラフト案: MVP の UC02 は **A+B+C（模擬操作中心）で定義**し、D は Q02 の runtime 決定後の G3 で対象化する。ただし最終決定は業務責任者。
- 人間が確定すべき項目: 対象システム名、UC02 に含める操作の正確な列挙、失敗時の対応手順、受入条件（AT への写し込み）。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **A+B+C**。A（handoff 保存）＋B（承認付き模擬 Tool）＋C（模擬 Session 完了）を UC02 MVP 範囲とする。D（実操作）は計画どおり G3 で対象化。対象 4 操作（save / permission / budget / complete）と各失敗ケースは本書 §3 の表に準拠。

### 4. Q02: 初期 runtime / 方式の比較（ドラフト案）

| 方式 | 現状態 | 利点 | 懸念 | 能力証拠 |
|---|---|---|---|---|
| MockAdapter（現行） | 実装・回帰済み | 決定論的検証・従量課金なし | 実 Provider 能力は未検証 | [design.md#6-provider-readiness](design.md#6-provider-readiness) |
| 自前ループ | 未実装 | 制御性・契約自由度 | 実装コスト、プロンプト品質責任 | 同上の表に比較枠未記入 |
| SDK 再利用 | 未実装 | 開発速度 | SDK 仕様変更に伴う境界の弱体化 | 同上 |
| ホスト型接続 | 未実装 | 運用負荷低 | Governance 境界が外部依存（HR14 抵触リスク） | 同上 |

- ドラフト案: **Standard UI の必須 Runtime は MockAdapter 継続**（従量課金の不必須化＝要件 §0.5 の価値仮説に整合）。実 Provider は契約試験（PH9）合否で有効化、実接続有効化は M3 合格後（要件§1.8 Q02 期限条）。
- 契約試験計画（ドラフト骨子・PH9 入口で人間承認）: ①能力表（tool 実行 / 状態通知 / 取消 / 費用申告）の項目別 PASS/FAIL、②障害注入（タイムアウト・結果不明・順序逆転）、③HR13 境界（Provider 側 Approve が効かないこと）。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **モックアダプター（MockAdapter）継続**。実接続の有効化は契約試験（PH9）合格＋M3 合格後という計画を維持。契約試験計画は本書 §4 の骨子（互換性マトリクス・フィクスチャ・時間枠）を土台に、PH9 入口で人間承認して確定する。
- **追記 2026-11-28（PO・CEO）**: 実接続の**方式はホスト型接続**を承認（根拠: Strata 等のローカル LLM 環境も OpenAI 互換エンドポイントを提供でき、特定外部クラウドに非依存）。対象ランタイム名・版・接続範囲・能力申告・費用上限・合否基準の確定は **Issue #40 ブロッカー1** で継続（詳細は development-progress.md「追加決定記録（2026-11-28）」）。

### 5. Q03: Session/Run と状態・配信遷移（ドラフト案）

現行 `db/schema.sql` の CHECK 制約（**正本は DDL**）に基づく状態一覧。遷移のうち実装で観測済みのものは PH1〜PH4 の統合スクリプトが通っている。未観測遷移は PH7 の障害注入で検証予定。

- **tasks**: `queued → in_progress → review_pending → completed` ／ `blocked`（上流変更で再帰設定）。※要件 P11 の `changes_requested` は DDL 上存在せず、差戻しは `in_progress` 再開始で表現。**DDL と設計文書のこの差を Q03 レビューで確定すべき**（どちらに寄せるか）。
- **sessions**: `queued → starting → running → waiting_input | waiting_approval → completed | failed | cancel_requested → cancelled`。異常系: `blocked`／`suspended`／`unknown`（結果不明）。解放は `released_at` 列で、状態とは独立。
- **interactions**: `open → responding → resolved | expired | cancelled | stale`。
- **commands**: `pending → accepted → delivered_observed | failed | outcome_unknown`（冪等キー + payload hash で再送判定）。
- **manual handoff**: `version` の CAS（`expectedVersion` 一致でのみ更新、409→取り込み案内）。
- **配信**: handoff の `deliveryState` は現行 `not_sent` 固定（外部送信経路なし＝UC02 候補 A と一致）。Q02/Q04 決定後に配信状態を拡張する。
- Session と Run の分離案: 現行は Session=枠内の 1 実行単位（Run 列なし）。分離する場合は「Session=枠の占有期間、Run=その中の 1 作業エピソード」とし、Run 新設なら既存 audit event との連結キーを設計で示す。ドラフト案は **Run 列を新設せず Session に集約、Run が必要になるのは PH7 の障害時再開の設計時**（過剰設計回避）。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **Session に集約**（Run 列は新設しない。実行単位は Session に属する論理概念とし、実行状態は Session と監査イベントに記録）。残った差分: 設計のタスク状態 `changes_requested` が DB/UI に無い件は **Issue #25** で確定（DDL 追加か設計 P11 修正か）。Q03 の判断自体は解消済み、データモデル整合は後続タスク。

### 6. Q04: 配置・認証・ACL・保持（ドラフト案）

| 項目 | 現状態（証跡） | ドラフト案 |
|---|---|---|
| 配置 | ローカル Docker Postgres 16.6（docker-compose）+ Next.js dev/prod。パブリック公開なし | MVP はローカル/社内単一組織に限定。公開配置は別承認（要件§1.8） |
| 認証 | `getLocalActor()` は `MOCK_AUTH_ENABLED=true` のとき常に `local-developer`(approver)。production では 401 | 実認証は Q04 判断で導入方式を確定（本番では mock を無効化＝現行で fail-closed）。**現行コードに本物認証は無いことをレビュー時に明示** |
| ACL | actorId はコマンド台帳に記録。Project 境界・role ACL は未実装 | HR13 の「無権限承認拒否」は境界実装が必要＝PH7（#11）で実装、Q04 は方針のみ確定 |
| DLP / sandbox | 未実装 | ドラフト案: MVP スコープ外とし、対象機能を無効/除外で明示（要件§1.8 保留ルール） |
| 保持・削除 | 未定義（Postgres に無制限） | ドラフト案: audit/handoff は監査証跡として無制限、session テキストは削除手順を PH10 前に定義 |
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **社内単一組織に限定するが、ゼロトラストを意識する**。公開配置・複数組織構成の表は無変更（禁止）。認証は現行 mock / fail-closed のまま、実装・設計では「各リクエストの認証検証・ネットワーク境界を信用しない・リソース単位最小権限」の方向を優先する。実認証・ACL・DLP は #11 / PH7 でこの方向に実装する。

### 7. Q05: Baseline・測定窓・母数の定義（ドラフト案。Target 数値は空白）

要件§0.5 の方針（数値を推測で確定しない）に従い、**定義のみ**ドラフトする。Target 欄は人間が承認して埋める。

| 指標 | 母数（案） | 測定窓（案） | Baseline 測定法（案） | Target（承認） |
|---|---|---|---|---|
| UC01 完遂率 | R0 で承認した代表 UC01 ケース（例: 企画→要件版→Task→レビューまで） | R0 承認後 2 週間 | 現環境で 5 本手動実施、到達率 | **≥80%**（PM案） |
| UC02 安全完遂率 | 承認対象操作（handoff save / permission / budget / complete）の全件 | 同上 | モック経路で全件試行 | **100%**（安全固定＋PM案） |
| Time to Intervention | 生成された open interaction 全件 | 同上 | SSE 通知→判断までの p50/p95 をイベント時刻から算出（監査イベントの時刻列が測定器になる） | **p50≤10分 / p95≤4時間**（営業時間内・PM案） |
| Traceability completeness | 代表ケース全イベント | 同上 | 要求→…→人間判断の連結を audit event 突合で 100% 確認（リリース対象は 100% 固定） | 100% |
| Cost per accepted outcome | 受入合格 UC 単位 | 同上 | MockAdapter は費用 null（未取得=null 規定）。Provider 接続後は別単位記録 | **MVP: null（モック）**。Target は G3 で定義（PM案） |
| Acceptance pass rate | 対象版の AT 全件 | 版ごと | 実施済み suite の合格率（skip 不算入） | Safety 100%、非Safety Must **≥95%**（PM案） |
| Guardrail（全 6 種） | 測定窓中の全試行 | 同上 | 各 0 件を監査ログ照合で確認。判定条件例: 5 枠超過は slots 予約 SQL の CHECK/トランザクションで構造的に 0 | 0件（固定） |
- 上限強制不能時の起動可否・観測遅延（要件§1.8 Q05）は未定義。ドラフト案: 費用上限の即時強制は Provider 契約次第とし、**監視・閾値アラート＋人間の停止**までで MVP とする。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **Target 値は Product Manager に一任**。表中「PM案」は同委任に基づく PM ロール（エージェント起草）の暫定値であり、**人間の最終承認済みではない**。baseline 測定窓終了（2026-12-11）に実測で最終化し、目標から ±20% 以上乖離する場合は再承認を要する。上限強制不能時の起動可否は上段ドラフト案（監視・閾値アラート＋人間の停止までで MVP）を採る。

### 8. Q06: 回帰・E2E・障害注入の現在地

- 2026-11-26: macOS 現環境で全 e2e suite 再合格（chrome channel・[開発進捗書 PH4](development-progress.md)）。
- 2026-11-27: PH6 変更を含む再実行（ローカル chrome channel＋新規 resilience.spec）。結果は開発進捗書 2026-11-27 記録参照。
- **解消（2026-11-27）**: CI 側 Chromium での再現完了。初回 CI run は `ubuntu-latest`（Ubuntu 26.04）を Playwright 1.56.1 が未対応のため失敗 → `runs-on: ubuntu-24.04` に固定（run 45934638404 で e2e 10/10 合格、詳細は開発進捗書 2026-11-27 記録）。
- 障害注入（AT28 系の実障害時挙動）は PH7 で未実施のまま。Q06 の「障害注入の未検証項目」は PH7 出口で再確認が必要。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **合格（M1）**。根拠: unit 516 テスト＋e2e 10 件が CI（Chromium, run 45934638404 / 45934910481）・ローカル（chrome channel）で合格。障害注入（AT28 系）は PH7 で未実施のまま＝将来の再確認条件は不変。

### 9. Q07: Responsible AI Impact Assessment

初版ドラフトを [docs/responsible-ai-impact-assessment.md](responsible-ai-impact-assessment.md) に起草した（v0.1）。G0 出口条件は Product Owner・業務責任者・Security/Privacy 担当の**レビュー完了**であり、本書と RAI 文書のレビュー記録を §12 のテンプレートに残す。

- **解消 2026-11-27（ユーザー）**: RAI v0.1 のレビューを**承認**。RAI 文書を v1.0 とし、以降は改訂条件（intended use / Runtime / Tool / Channel / Risk 境界変更）で更新する。なお PO・業務・Security/Privacy 各ロールの個別氏名記録は未提供のため、意思決定者の承認として記録（§13 参照）。

### 10. Issue #4（検証 reviewer 枠・P09）論点整理

背景: 初期設定で `reviewer` の枠は枠5（`genspark_manual`）のみ。開始 API は `mode=mock` 枠のみ予約するため、検証 Task が `queued` で止まっていた（PR #3 で P09 フォールバック仮対応＝空き mock 枠＋reviewer の Agent 定義版。UI に「仮方針 P09（Q02・Q04 未決）」チップ、監査に `roleMatched=false` 記録）。

| 案 | 内容 | 利点 | 懸念 | 依存 |
|---|---|---|---|---|
| A. role 固定 | reviewer の mock 枠を増やす（枠構成変更） | 境界明快・監査が素直 | manual 枠の活用例が減る。枠 5 構成の変更判断が必要 | 枠構成の Q04 判断 |
| B. 柔軟割当（現行 P09 継続） | 空き mock 枠に role 定義版で割当、チップ＋監査で可視化 | 実装済み・稼働している | 役割境界が「監査上の注記」に留まる | 正式決定で P09 を差し替え |
| C. manual 枠で Task 実行 | 検証 Task を枠5（手動連携）で実行可能にする。保存・コピー・自己申告のみで外部送信なし | manual 枠の用途が UC02 候補 A と整合 | 人間作業がボトルネック化。進捗可視化の設計追加 | Q02/Q04＋#11 境界 |

- エージェント推奨（**あくまで草案**）: B を正式方針としつつ、検証成果を人間確認する経路は UC02 候補 A（manual handoff）へ統合する方向を検討。最終決定は Q02/Q04 の担当者。
- 完了条件（Issue #4）: 方針決定→P09 の差し替え→開始 API・画面修正→`npm run test:workflow` で検証 Task 開始確認。
- **判断欄**: **解消 2026-11-27（ユーザー）** — 決定: **B（現行 P09 の柔軟割当を正式方針として確定）**。UI チップを「役割不一致・正式方針」に更新し監査の roleMatched 記録は継続（設計書 P09 更新済み・Issue #4 クローズ）。検証成果の人間確認経路を UC02 候補 A（manual handoff）へ統合する方向は G3 で再検討。

### 11. v1.3 新設 Must のレビュー支援（HR13/HR14/NFR07・AT28〜AT34）

現環境での実施状況を正直に記載（合格として書いた項目だけが根拠を持つ）。

| AT | 検証点 | 現環境の状況（初出 2026-11-27／各行内の日付が最新時点） |
|---|---|---|
| AT28 | AI 自己承認・actorId 偽装・stale/expired/consumed・Channel 側 Approve 拒否 | **部分**: 冪等キー衝突 409・expectedVersion 409 は統合スクリプトで確認済み（23505→409 のマッピング含む）。AI 自己承認拒否・actorId 偽装的な実装は未（認証が mock のため**現環境では成立させられない**。Q04 の認証実装と PH7/#11 に依存） |
| AT29 | Optional Integration 無しで UC01/UC02 | **部分成立（2026-12-02）**: 全 e2e は API+Standard UI のみで完遂。明示試験 `npm run test:acceptance`（#62・進捗書第23弾）は 2026-12-03 に PR #82（squash `f612434`）でマージ済みで、API 直呼び同一 Governance の負例込み（未登録 Tool・キー欠落・stale version・非承認者・replay）をローカル緑確認。**CI 常時検証に組み込み済み**。モックレベル＝部分成立の記録は PO が 2026-12-03 受理（#62 クローズ）。実環境受け入れまでは部分成立のまま |
| AT30 | Integration 停止・削除での Core 独立性 | **適用不能/未実施**: Optional Integration を未実装（存在しないものに依存しない＝現状は vacuous。実装時に必須検証） |
| AT31 | Channel 同等 Governance／権限昇格拒否 | AT30 と同じ（未実施）。#11（PH7）で試験設計に組み込む |
| AT32 | Credential/Subscription 無しで Core 動作・無効化で Safety Gate 維持 | 現行は全 feature が Core 内（vacuous pass 相当）。Integration 実装時に再定義 |
| AT33 | Outcome/KPI/Guardrail の算出と 100% 追跡 | 追跡データは audit event で連結可。**算出（母数・窓の定義＝Q05）未承認のため未実施** |
| AT34 | RAI Release Criteria・No-Go 記録 | RAI 初版ドラフト作成済み（本書＋RAI 文書）。**人間レビュー未実施** |
| HR13 | Human Approval Governance Must | decisions API・actionDigest・CAS・冪等は実装。境界の敵対テストは PH7 |
| HR14 | UI/Channel Independence Must | Standard UI 独立は現状成立。Channel 試験は AT31 と一体で PH7 |

### 12. G1 設計レビュー入力チェックリスト（PH5 承認時記録用）

対象版: design.md 現行（作業ブランチ）＋ db/schema.sql。レビュアーが各項目に✓/✗/コメントを記入。

> 事前点検レポート（設計記載・DB・コードの対応箇所と論点を起草したもの）: [g1-design-review-precheck.md](g1-design-review-precheck.md)（2026-11-27 起草。**判定欄・結果欄記入済み——下記と同一**）

- [x] trust boundary（Standard UI→API→Worker→Provider の信頼境界と、Provider 側判断が効かない箇所）
- [x] データフロー（要求→Task→Session→ArtifactVersion→Audit の連結と Outbox 配信）
- [x] Human Approval（承認束縛: actionDigest・expectedVersion・interaction 期限）
- [x] 5 枠（slot_number 1..5 CHECK・予約トランザクション・解放条件）
- [x] 結果不明（commands `outcome_unknown`、冪等キー再送判定、reconcile 経路）
- [x] Cost boundary（費用申告の任意性、null 規定、Integration の従量課金を Core に強制しないこと）

**レビュー結果: 全 6 項目承認（ユーザー〔意思決定者〕2026-11-27・チャット受領＋事前レポート判定欄に ✅ 記入）。無条件承認。残論点（#25・#11・#12・revoked 状態）は Issue 管理で継続（G1 の条件ではない）。根拠箇所・論点の全対応は [g1-design-review-precheck.md](g1-design-review-precheck.md) 参照。**

### 13. R0 承認記録テンプレート（人間が記入）

```
R0 レビュー日: 2026-11-27
参加（氏名・ロール）: Product Owner Takashi Inaba（CEO 兼務） / 業務責任者 未指名（PO・CEO に一任） / 技術担当 未指名（同） / 環境管理者 未指名（同） / 運用担当 未指名（同） / 検証担当 未指名（同） / Security/Privacy 未指名（同）
承認対象版: 要件 v1.3（要件版番号 v1.3）、design 版 現行 main（G1 対象版 f1a4ae4）
Q01 決定: A+B+C（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q02 決定: モックアダプター（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q03 決定: Session に集約（Run 列新設なし。整合修正は Issue #25）（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q04 決定: 社内単一組織に限定するが、ゼロトラストを意識する（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q05 決定: Target 値は Product Manager に一任（§7 PM案が暫定値、2026-12-11 最終化）（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q06 確認: 合格（M1）（障害注入は PH7 で再確認）（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Q07 レビュー: RAI v1.0 承認（承認者: PO Takashi Inaba（PO・CEO） 2026-11-27。業務・Sec/Privacy ロールは未指名のため PO・CEO に一任）
Issue #4（P09 方針）決定: B（現行 P09＝柔軟割当を正式方針）（承認者: Takashi Inaba（PO・CEO） 2026-11-27）
Must 全件（HR13/HR14/NFR07・AT28〜34 含む）の受入条件・検証方法レビュー: 未実施（未決事項として継続。PH6 以降で実施）
G1 設計レビュー結果: 承認（全 6 項目・無条件）（レビュアー: Takashi Inaba（PO・CEO） 2026-11-27。対象版 main f1a4ae4）
Issue #5 人間検収: 合格（全項目）（検収者: Takashi Inaba（PO・CEO） 2026-11-27。証跡 Issue #5 判定コメント）
条件付き承認の場合の条件・期限: なし（無条件承認）
署名: Takashi Inaba（PO・CEO） 2026-11-27
```

**このテンプレートは 2026-11-27 にユーザー（意思決定者）の申し出により正式記入済み（署名: Takashi Inaba（PO・CEO））。PO 以外のロール個別指名は未提供のため「PO・CEO に一任」として記録。Must 全件レビューのみ未実施（未決事項）。**

> 追記 2026-12-03: Must 全件レビューは Issue #63 にて逐条記録（コメント 7376402486）・PO 承認（7376417417）のうえ 2026-12-03T11:14:45Z クローズ。上記「未実施」表記は 2026-11-27 時点の履歴。ゲート状態語の正本は開発指示書 G0 行。

### 13-1. R0 判断受領記録（2026-11-27・ユーザー〔意思決定者〕よりチャットで受領）

```
受領日: 2026-11-27
判断提供者: Takashi Inaba（PO・CEO。正式署名は §13 テンプレートに 2026-11-27 記録済み）
Q01 決定: A+B+C（承認者: ユーザー 2026-11-27）
Q02 決定: モックアダプター（承認者: ユーザー 2026-11-27）
Q03 決定: Session に集約（Run 列新設なし。整合修正は Issue #25）（承認者: ユーザー 2026-11-27）
Q04 決定: 社内単一組織に限定するが、ゼロトラストを意識する（承認者: ユーザー 2026-11-27）
Q05 決定: Target 値は Product Manager に一任（§7 PM案が暫定値、2026-12-11 最終化）（承認者: ユーザー 2026-11-27）
Q06 確認: 合格（M1）（障害注入は PH7 で再確認）（承認者: ユーザー 2026-11-27）
Q07 レビュー: RAI v1.0 承認（承認者: ユーザー 2026-11-27）
Issue #4（P09 方針）決定: **B（現行 P09＝柔軟割当を正式方針）**（承認者: ユーザー 2026-11-27）
Must 全件（HR13/HR14/NFR07・AT28〜34 含む）の受入条件・検証方法レビュー: 未実施
G1 設計レビュー結果: **承認（全 6 項目・無条件）**（レビュアー: ユーザー 2026-11-27。対象版 main f1a4ae4。証跡は g1-design-review-precheck.md と §12）
Issue #5 人間検収: **合格（全項目）**（検収者: ユーザー 2026-11-27。実 UI キャプチャにより検収。証跡は Issue #5 の判定コメント https://github.com/globaldtsols/agentstack/issues/5#issuecomment-7215214569）
```

> 追記 2026-12-03: 上記 §13-1 の「Must 全件…未実施」は 2026-11-27 時点の履歴。Issue #63 の手続完了により解消済み（詳細は本ファイル冒頭ステータスの追記と開発指示書 G0 行を参照）。
