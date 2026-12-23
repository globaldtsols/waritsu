# Waritsu（和律）開発進捗書（引き継ぎ文書）

更新日：2026-12-24。同日：実環境投入前のローカル完結化バッチ（#159/#162/#170/#153/#160）——V1〜V6 の事前チェック表を `docs/runbook-iac-execution.md` §3.1 に追加（事前チェック済／実環境のみ未を区別・実環境検証は未実施のまま #159 はクローズしない）。ローカル復旧演習は Docker／Postgres バイナリ・`.env.local` 不在のため blocked（`docs/runbook-recovery.md` §7.1・RTO/RPO は未確定のまま）。監視・TLS/DNS 設計の整合確認で Private DNS zone 未実装・App Gateway listener/証明書参照未定義を是正（`docs/design-monitoring-dns.md` §3〜§4）。#170/#153 の検証 PR 実測は本 PR マージ後の作業として Issue に記録する。Azure アクセス・実 deploy・What-If 実実行は未実施。要件・ゲート状態は変更していない。同日（前）：IaC 後続の依頼者指示 5 点の反映（記録は集約 Issue #154 のコメント）——①**docs-only PR 阻塞の恒久対策を実施（#170・依頼者承認）**: `ci.yml` に `push: branches: [main]` トリガーを追加。fast-forward マージされる docs-only PR はマージ後に PR head SHA 系チェックが生成され、必須チェック（4 context）を充足して BLOCKED が解消される。squash マージでは head SHA が残らないため通常 CI は pull_request トリガーが正本（結論: 阻塞は恒久対策済み。旧い `workflow_dispatch` 回避策は不成立のまま）。②**design.md の文書凍結を IaC 関連内容について一時解除（依頼者）**: §5「IaC による環境構築」の冒頭に実装反映の追随（Q2=A・Q3=C 承認済み、`infra/`・`npm run test:iac`・CI 統合は main 反映済み、実適用は未実施）を追加し、§7 の DR-IAC-04〜08 の **Status 列のみ**を実装状況へ追随（判断内容列は不変。DR-IAC-01〜03 は更新済みだった）。③**要件ベースライン v1.4 全体の承認を受領**（依頼者・#154）。④**ドメイン決定**: 開発・ステージング＝waritsu.dev、本番＝waritsu.ai（#160・design-monitoring-dns.md §4/N5 を追随。Q04 の制約は維持し公開 DNS レコードは切らず private DNS 解決専用）。⑤**IaC 実行手順書を新設**: `docs/runbook-iac-execution.md`（What-If・staging／production 適用・実環境検証 V1〜V6・ロールバック。DR-IAC-05 の制約＝未信頼 PR に資格情報を渡さない・What-If 詳細を公開経路に出さない・適用は人間の明示承認後を明記）。README・infra/README に参照を明記。PjM／PMO での議論（runbook の運用改善案）は #157 のコメントに記録。**Azure へのアクセス・What-If 実行文書・デプロイはいずれも未実施。要件・ゲート条件・ゲート状態は変更していない（v1.4 承認は受領記録のみ）**。同日（前）：夜間自律開発バッチ v3——#157（IaC 基盤）の実装着手と関連下地を本 PR に同梱。**infra/ 初期実装**: `infra/contracts/`（アプリ↔IaC 契約の単一正本: 環境変数名一覧・命名規約・イメージ digest 昇格・環境分離境界。実シークレット値なし）、`infra/modules/`（ネットワーク層＝Q3=C 準拠の private-only Application Gateway WAF_v2＋内部ロードバランサ＋内部 ACA environment で公開エンドポイントを作らない構成、アプリ層＝ACA・Postgres Flexible Server・Key Vault 参照、production は DR-IAC-08 の (a)〜(f) 充足前提を明記）、`infra/environments/`（staging／production パラメータ。平文シークレットなし）、**`npm run test:iac`** の静的検証（bicep 構文／型検証・命名規約・contracts 整合・平文シークレット混入検出・公開エンドポイント検出。CI `verify` ジョブに DB 不要の位置で統合済み）。**#158 の実装まで進行**: web／worker 両方の認証4変数を Key Vault 経由で解決する経路（既存 `AGENTSTACK_KEY_VAULT_URL` 対応を再利用。未設定時は fail-closed 維持。実 Key Vault への接続確認は未実施＝未検証・#158 はクローズしない）。**運用文書3種**: 費用見積り骨子（#161・推測値と根拠付き値を区別・Budgets 実作成なし）、復旧・バックアップ演習手順書（#162・実演習なし・RTO/RPO 照合表付き）、監視・TLS・ドメイン・DNS 設計案（#160・Q04「公開配置不可」充足条件を満たす構成・ドメイン選定と実 TLS 検証は人間の判断として保留）。**文書の事実追随**: design.md §5 の実装状況記述（`test:ddl` は CI 統合済みだが実環境検証は未実施）と README の監査ジョブ記述（必須ステータスチェック設定済み・阻塞すると明記）。**docs-only PR 阻塞回避の実測結論（#170）**: `workflow_dispatch` でのフル CI 実行は必須チェック阻塞を解消しないことを実測（branch protection は PR に紐づくチェックランのみ評価し、dispatch run のチェックランは rollup に入れず `mergeStateStatus` は BLOCKED のまま）。回避策は**未成立として保留**（恒久対策は人間の承認事項）。運用結論として docs 変更はコード変更を伴う PR に同梱する（本 PR がその形）。**#153 指名ゲート実測**: リポジトリ変数 `AI_REVIEWER_LOGINS` の読込と出所ログを確認、エージェント／CLI 側からの Bot 指名は行えない（reviewer 指定 API が 422・`devin-ai-integration` は存在しない）ためゲートは `no-ai-reviewer` 経由でフル CI に倒れる挙動を再現確認。**Azure へのアクセス・デプロイ・What-Ifはいずれも未実施**。ローカル検証（typecheck／unit／skills／iac／build）は green（build は CI と同じダミー `DATABASE_URL` 環境変数を設定して実行）。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。2026-12-19。同日：CI 監査スクリプトの改善と CI 検証の組み込み——`scripts/ci-run-audit.ts` の run jobs 取得を全ページ対応へ更新（`filter=latest&per_page=100` の先頭ページだけでなく後続ページもページ数ガード付きで全取得。100 job を超える実行での取りこぼしを解消・#170、`collectRunJobs` の単体テスト追加）。未使用フィールド `AuditSummaryInput.repo` を除去（呼び出し側とテストを追随）。CI `verify` ジョブに `npm run test:skills`（Workflow check の後・DB 不要）と `npm run test:ddl`（Lease fencing check の後・#159(c)。CI の postgres サービス `POSTGRES_USER=workstack` はコンテナの superuser のため scratch role/DB 作成が可能。結果は本 PR の CI と #159/#170 で追跡）を追加。pr-workflow SKILL の手順 8 に**凍結アーカイブ除外**（旧開発指示書・旧進捗書・フェーズ計画・要件定義書の 4 書は台帳更新の対象外、原地更新のみ）を明記。README にリポジトリ変数（`AI_REVIEWER_LOGINS`・`CI_GATE_STALL_HOURS`）の実効値と出所（`environment`／`command-line`／`default`）のログ・サマリー出力、および `workflow_dispatch` では `--ref <branch>` 必須（非指定時はデフォルトブランチ実行）を文書化。Q1=A・Q2=A・Q3=C 承認（2026-12-19・記録は集約 Issue #154 のコメント）を反映——design.md の DR-IAC-02（クラウド=Microsoft Azure・IaC=Bicep）と DR-IAC-03（Front Door 案不採用・private-only Application Gateway WAF_v2＋内部ロードバランサ）は **Status 列への注記のみ**（承認済み文言は原文のまま）。マイルストーン「2. G4 前提: 本番環境構築（IaC）」と「4. Backlog（横断・並行・継続）」の description に補足行を追加（表示接頭辞は GitHub milestone number と別物である旨・着手前提。承認済み原文は削除せず保持）。監査ジョブ（`CI run audit (skip inspection)`）を `required_status_checks` に追加する件は Q1=A で承認済み（実施と実測は #170 に記録。docs のみ変更 PR では監査 fail となるのは仕様どおり）。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。2026-12-18。同日：IaC による環境構築の要件化（依頼者指摘・集約 Issue #154）——要件定義書 v1.4（§1.6「NFR-IaC による環境構築の要件」新設・NFR01-IaC-01／02・NFR03-IaC-01・NFR05-IaC-01・NFR06-IaC-01〜03・AT35〜AT38・参照 R27〜R34）と設計書 §5「IaC による環境構築（提案・未承認）」・§7 を改訂。クラウド採用と IaC ツール（CTO 判断・#155）、入口構成（Azure Front Door 案は Q04「公開配置不可」と不整合・#156）は人間承認待ち。集約 Issue #154（human-gate）と子 Issue #155〜#162 を起票、マイルストーン「2. G4 前提: 本番環境構築（IaC）」を作成。#126 は IaC umbrella として整理し、IaC 以外のスコープ（Registry・CD・リリース自動化）を #163 として切り出し（3. G4 準備（Production・go/no-go 判定材料）側・#126 はクローズしない）。**技術選定・実環境構築・Azure へのアクセスはいずれも未実施（承認待ち）**。同日：マイルストーン整理（依頼者承認済み・案A）。milestone を統合せず、タイトルと description を改訂してゲート語彙を G3／G4 の 2 系統へ整理した（統合はしない。PR はマイルストーン単位で提出する運用があり、統合すると IaC PR と判定準備 PR の提出先の区別が消えるため）。空のマイルストーンを open／closed ともに 0 件を確認のうえ削除し、旧 G3 出口 milestone に所属していた Issue（#68・#94・#111〜#114）を新規の「1. G3 出口（Contract/Preview・PH10）」へ移行のうえ旧 entity を削除した（移行と削除の台帳は PR 本文）。未割当 open Issue を #152→3. G4 準備／#153→4. Backlog／#166→2. G4 前提 へ割当（#166 は #159 の本番前アプリ改修 (a)〜(f) に紐付き、残作業が IaC 側の role 投入と実環境 probe 検証であるため IaC 側へ置いた）。milestone の記述規約は pr-workflow SKILL の「注意点」に追加。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。同日その後ろ: 本番前アプリ改修 (a)〜(f)（#159）の実装状況を「main 反映済み」へ追随（設計書と残課題表に、実装 PR が draft 段階で書いた「未マージ」記述が残っていた事実誤り。**是正実装は main 反映済みだが、実環境での検証と DR-IAC-08 の段階導入は未実施のため本番前ゲートの再評価は成立していない**。クローズ判断と Q&A 承認は人間の権限・#159 は open のまま）。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。同日：レビューゲート繰り越し minor（Issue #118・[rc-checklist-g4.md](rc-checklist-g4.md) §3）を再確認し、4 副項目を処理——①管理画面の予算 GET（`/api/v1/admin/settings/budget`）が当月の cost 計測記録件数 `usage.recordCount` を返すようになり管理画面にも表示（HR14-05 の「0 件」と「0 円」の区別をUI で確認できるようにする。追加フィールドのみで後方互換・既存 E2E は予算パネルを参照しない）。②予算管理ルートの認可テスト `route.test.ts`（GET/PUT/DELETE の 403/401・DB 非依存）と `npm run test:usage` §7 の HTTP レベル検証を追加。③`src/app/api/v1/usage` の policy 文言から stale な「Issue #69 で未実装」記述を除去し承認済みの予算方針（ワークスペース単位・月次既定 100,000 円・UTC 暦月・approver 変更可・HR14-05）へ更新（design.md §7 の同じ記述も事実訂正）。④ApiError レイヤリングは `src/server/api.ts` の `errorResponse()` が既に例外→HTTP の単一の変換口として充足しており変更なし。併せて「`responding` 状態の dedup 未テスト」との繰り越し記述は事実と不一致（`scripts/interaction-check.ts` で 2026-11-26・commit `417e74a` から検証済み）と訂正。詳細は Issue #118。同日：CI の `image-build` ジョブについて main 上の同一 SHA 連続 2 回の workflow_dispatch 実測で `type=gha` キャッシュの 2 回目ヒットを確認（1 回目: cache manifest import のみ・CACHED 0 層・132 秒、2 回目: manifest import＋CACHED 14 行・57 秒）。証拠は Issue #143。同日：Issue #94 の実環境検証を完了し Issue クローズ（design.md §7 投入前の手動検証——RBAC 確認・`AGENTSTACK_KEY_VAULT_URL` 設定・シークレット名誤り／認証失敗／平文 env での起動拒否・実 Key Vault＋実 Strata エンドポイントでの driver 起動確認。秘密値は不出力。詳細は #94 コメント）。実運用設定（依頼人 TODO #1）と本番投入時 identity の RBAC 付与は #113・#126 で追跡。同日：CI の skip 穴を塞ぐ監査ジョブを追加（#170・#157 §4 の要求）。`pull_request` トリガの run は検証ジョブが skipped でも run 結論が success になるため（実測: PR #167・#169 の run で verify / image-build が skip のまま success）、`run-audit` ジョブ（`scripts/ci-run-audit.ts`・単体テストあり）が常に必須ジョブの結論を照合し、skipped／cancelled／未実行／失敗を fail として検出する。意図的なスキップは `workflow_dispatch` の `allow_skipped` 指定のみの例外で、許容した旨をログとジョブサマリーへ残す。**docs のみ変更の PR ではこの check が red になる（意図どおり・マージ可否の基準は従来どおり head SHA でのフル CI green）**。既存の gate / verify / image-build の定義と `required_status_checks` は変更していない。あわせて AI レビュワーゲート設定（`AI_REVIEWER_LOGINS`・`CI_GATE_STALL_HOURS`）の実効値と出所（リポジトリ変数か既定フォールバックか）を check／poll 両モードのログとサマリーへ出力し、リポジトリ変数を既定値と同じ値で作成（#153 の運用整備。判定は不変。指名 PR での実測は残作業）。**要件・ゲート条件・ゲート状態・承認状態は変更していない**。監査ジョブを `required_status_checks` に加えて機械的に阻塞するか否かは人間の承認事項（#170）。2026-12-17：管理画面の TOTP issuer ラベルを「AgentStack」から「Waritsu」へ統一（Issue #137・UI 表示のみの軽微修正）。2026-12-16：CI レビュワーゲートの運用検証と是正（Issue #143）——`scripts/ci-gate.ts` の open PR 一覧取得を `gh api --paginate` の継続取得へ変更、reviewThreads 切り詰め（hasNextPage）時の workflow annotation 化、head リポジトリ削除済み PR を dispatch skip 側へ整理、`bootstrap-script-absent`（ワークフロー側フォールバックの理由値）を `CiGateReason` 型へ追加。`actions/checkout`/`actions/setup-node` を v5 へ更新（Node.js 20 非推奨警告の解消）。Docker image build の `type=gha` キャッシュ無効は修正済み——原因はインラインの `docker buildx build` では cache service 環境変数が runner に露出しないこと（実測で確認）。Docker 公式ドキュメント推奨の `crazy-max/ghaction-github-runtime`（SHA ピン留め）と `id-token: write`（image-build ジョブ限定）で露出し、workflow_dispatch 実測でキャッシュ import／全レイヤー CACHED を確認。証拠は Issue #143。同日：進捗書の #116 状態を PO 決定（2026-12-07）と整合化。2026-12-08：ローカル実行環境を Docker Compose 化（app / worker コンテナ＋`Dockerfile`。Issue #141）。README・runbook・設計書・ロールバックランブックの起動／運用手順をコンテナ基準へ更新。同日：CI ワークフロー再編——AI レビュワーゲート導入（`ci.yml` の gate ジョブ＋`ci-review-poll.yml` ポーリング。追跡 Issue #143）。同日：10専門スキルの共通契約正本参照化・役割固有品質ゲート追加・成果物テンプレート共通部集約を実施。2026-12-07：システム名称を「Waritsu（和律）」へ改称（PO 指示）。文書・UI の名称表示のみ更新。GitHub リポジトリ名は同日に PO 承認のうえ `globaldtsols/waritsu` へ変更済み（旧 URL `globaldtsols/agentstack` は GitHub リダイレクトで有効）。環境変数・コンテナ名等の識別子は旧名を維持。

> **位置付け（2026-12-05 再編・PO 指示）**: 本書は次セッション（エージェントまたは人間）へ引き継ぐための**引き継ぎ文書**であり、「現在の現在地・次セッションに引き継ぐ内容・依頼人が何をするか」を整理して保持する。追記専用の日付付き履歴記録（旧開発進捗書の第1〜29弾とフェーズ別アーカイブ）は [development-progress-history.md](development-progress-history.md) へ逐語移設して凍結済み。個別の検証明細は PR 本文と Issue コメントに置き、本書には要約と参照のみを書く。**タスク・進捗管理は 2026-12-06 より GitHub Issues 正本**（PO 指示）: 残タスク・ゲート後続処理・リリース工程（G3 → G4 → 本番リリース）は GitHub Issue（#111〜#119 等）で追跡し、本書は要約・参照・引き継ぎの整理を保持する。

> 読み方注記: 「阻塞」「保留」は**通過に人間判定（承認・検収）が必要**という意味であり、開発停止を意味しない。状態語の正本は[フェーズ計画・ゲート管理書](development-phase-gates.md)（旧開発指示書）の「フェーズ一覧」「Release Gate 対応」表。日付は Z 付きを除き JST 基準。

## 依頼人の TODO（人間判断・PO 作業）

エージェントはこれらの実施・承認を代行しない。

**G3 完了への経路（2026-12-06 評価）**: 出口項目（対象版の契約試験・障害注入・Limited preview・rollback／kill switch の実環境実施記録と残存リスク承認）の残り作業は**全て本表（PO・人間作業）にあり、エージェント実行可能なクリティカルパス項目はない**。エージェント側の並行候補は認証ハードニング（#85・設計提案→CTO 承認制）のみで、G3 出口条件の直接要件ではない（secret PaaS への秘密値保管移行は #94: Azure Key Vault 対応 PR #109 として 2026-12-18 に実環境検証完了・クローズ済み）。実施手順の地図は [g3-evidence.md「G3 実環境実施手順」](g3-evidence.md) 節。

| 順 | 項目 | 概要 | 記録先 |
|---|---|---|---|
| 1 | エンドポイント設定（管理画面での API キー・モデル名設定） | 起動後の管理画面（#94 は PR #97 で実装済み。ダッシュボード「管理」メニュー・approver ロール）で Strata エンドポイント（API キー・モデル名等）を設定。Cloudflare Access サービス トークン発行は 2026-12-06 PO 決定により不要（Cloudflare Zero Trust 不使用・Issue #94 コメント 7458263201・7458451238 参照）。反映は Strata ワーカー次回起動時。秘密値の保管先は 2026-12-06 PO 決定の通りシークレット管理 PaaS へ移行済み（Azure Key Vault 対応は PR #109 で実装。design.md §7「投入前の手動検証」は 2026-12-18 に実環境で完了——RBAC 確認・`AGENTSTACK_KEY_VAULT_URL` 設定・起動拒否ケース確認・driver 起動確認。詳細は Issue #94 コメント。本番投入時 identity（マネージド ID）への RBAC 付与は #126 に合流）。#3 の前提 | Issue #113（旧記録先 #94・2026-12-18 クローズ済み） |
| 2 | Limited preview の範囲・対象ユーザー定義 | 承認済み範囲と対象ユーザー（Entra ID security groups・2026-11-28 決定）の定義と公開計画の策定。G3 実施の前提（他項目と並行可） | Issue #112・g3-evidence.md |
| 3 | 実環境実施（Azure エンドポイント）と g3-evidence 記録補記 | 対象版の契約試験・実障害注入・kill switch 発動／復旧訓練・Limited preview 実施。手順は g3-evidence.md「G3 実環境実施手順」節。2026-12-05 PO 決定により PO 側が自ら担当・人間立会い不要。PH10 の完了扱いは記録が揃うまで保留 | Issue #113（Issue #40 後続の受け皿）・g3-evidence.md・フェーズ計画・ゲート管理書の G3 行 |
| 4 | 2026-12-11 稼働条件実測結果の確認（P13） | 通過をもって PH8 の完了扱い保留を解消 | Issue #68 |
| 5 | M2-H ゲート充足確認（R0 承認状況の最終確認） | 2026-12-03 承認記録の継続事項として残る人間確認（2026-11-28 の充足承認は据え置き）。PH10 入口条件の一つ | Issue #111・フェーズ計画・ゲート管理書の G3 行 |
| 6 | 実施後の残存リスク承認 | #3・#4 の記録が揃った後に実施。暫定 PO・CEO（2026-12-04 承認記録コメント 7398365484。CEO のみとの記録との齟齬は人間確認で確定） | Issue #114（Issue #40 後続の受け皿） |
| 7 | G3 完了判定と PH10 完了扱い | #1〜#6 の記録が揃った後の人間ゲート。G3 合否と PH10 の完了扱いは人間が判定する（フェーズ計画・ゲート管理書の G3 出口項目・PH10 出口条件は本整理で変更しない） | Issue #114・フェーズ計画・ゲート管理書の G3 行 |
| 8 | 本番／ステージング環境の IaC 構築に関する承認（**G4 前提・G3 出口条件外**） | 依頼者指摘（2026-12-18）により「本番環境を IaC で構築する」要件を要件定義書へ追加した。**2026-12-19 承認反映（記録は集約 Issue #154 のコメント）**: ①クラウド採用と IaC ツール＝**Microsoft Azure・Bicep 承認済み（Q2=A・DR-IAC-02）**、②入口構成＝**Front Door 案は不採用。private-only Application Gateway WAF_v2＋内部ロードバランサへ差し替えを条件付き承認（Q3=C・DR-IAC-03）**（#155・#156 のクローズ判断は人間の権限）。③**要件ベースライン（要件定義書 v1.4）は 2026-12-20 に依頼者が承認済み（#154）**。実環境構築・Azure へのアクセス・デプロイはいずれも未実施（実行手順は `docs/runbook-iac-execution.md`・人間の承認後に実施） | 集約 Issue #154（human-gate・DR-IAC-01〜08） |

**恒久指示（PO）**:

- PR はレビューゲート指摘ゼロ APPROVE＋CI green をもって squash マージする（2026-12-05 恒久指示）。
- 進捗書は実装 PR と同一 PR 内で in place 更新し、マージ記録追記後の docs 専用 PR は作らない。文書更新は重要変更時のみ行い、軽微修正は次回の重要変更 PR に同梱する（2026-12-05 PO 指示）。
- 管理画面の Strata エンドポイント設定（#94）は開発指示済み（2026-12-05）→ PR #97 で実装マージ済み（2026-12-05）。管理者＝approver ロール保持者がダッシュボードの管理メニューから操作する。

## 次セッション引き継ぎ

### 現在地

- **文書体系再編（2026-12-07）**: 旧「開発指示書（フェーズごと）」は「フェーズ計画・ゲート管理書」（[development-phase-gates.md](development-phase-gates.md)）へ改名、恒常ガイダンス（作業ルール・Copilot用プロンプト・完了報告の書式・開発中に整備するファイル）は「開発ガイドライン」（[development-guidelines.md](development-guidelines.md)）へ切り出し、不変条件（MUST）は同書の専用節へ分離した。PR・レビューゲート・マージ運用の正本は pr-workflow スキルに一元化。**ゲート条件・フェーズ状態・ゲート結果・承認状態は変更しない**（PO 承認済み。Issue #133）。
- `origin/main` の内容: 管理画面からの Strata エンドポイント設定（Issue #94: approver 限定の「管理」メニュー・DB `admin_settings` 永続化・worker 起動時上書き・§8-4 保存時検証）と、それに追随する記録（要件 §5.6・設計 §7・措辞是正）がマージ済み。マージ記録（コミット SHA・マージ時刻・CI 状態）の正本は PR 一覧と git 履歴で、本書には記録しない（2026-12-05 規則更新）。
- **実装完了（2026-12-05）**: Issue #69（クラウド LLM 月次予算: `cost_jpy` 台帳・UTC 暦月窓・既定 100,000 円・`admin_settings` での上限変更・warn→allow/d）・Issue #81（P12 承認期限: `approval_ttl_minutes`・migration 014）はいずれもレビューゲート指摘ゼロ APPROVE＋CI green でマージ済み（記録の正本は PR 本文と git 履歴）。予算超過警告 open/blocked 中は判断系以外の command を claim しない除外を worker 実装済み。TTL・予算上限の管理画面設定 UI は実装済み（#69 は Budget パネル、TTL 設定 UI は #116 で実装・PR #123 を 2026-12-07 にマージ済み）。
- **G4 判断材料**: [rc-checklist-g4.md](rc-checklist-g4.md) を新設（RC 時点の状態概要・人間ゲート一覧・受け入れ済み繰り越し minor・運用 notes・検証ベースライン）。G4 本体（M4 運用採用判断）は未着手・人間判断。
- **完了（2026-12-06）**: Issue #48（IdP グループ→ロール→LLM 利用許可マッピング・Phase 1）は PO 承認済み（設計 v0: 承認記録コメント 7453051866）→ 実装マージ済み（PR #105・migration 016・OIDC コールバック・管理 API・起動時 fail-closed 検証・E2E）→ ロール×provider 許可マトリクス PO 承認済み（コメント 7455405312）→ **クローズ済み**。設定手順は [runbook-idp-setup.md](runbook-idp-setup.md)。
- **完了（2026-12-06）**: Issue #106——PR #51 の管理者ログインを「暫定（過渡措置）」から**正式な緊急ログイン（break-glass）**へ正式化（PO 決定: IdP 障害時の単独ログインを想定）。`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` フラグ（既定 off・fail-closed）でのみ有効、監査に `emergency: true` を付与。手順は runbook-idp-setup.md §3。
- **決定（2026-12-06）**: ①認証ハードニング（#85）: パスワードローテーション不採用、セッション即時失効（端末・セッション一覧 UI からの選択失効）、有効期限切れ自動ログアウト、カスタム認証 MFA 必須を PO 決定（記録は Issue #85 コメント 7453916312）。PH・ゲート割当は設計で提案のうえ CTO 承認制。②秘密値の保管先（#94）: DB 平文からシークレット管理 PaaS（Azure Key Vault / AWS Secrets Manager 等・ローカル Compose は DB 許容）への移行を PO 決定（記録は Issue #94 コメント 7453917451）。#94 の Azure Key Vault 対応は実装マージ済み（PR #109・実環境検証 2026-12-18 完了・Issue クローズ済み）。#85 は 2026-12-07 に実装完了（レビューゲート実施中・PR 待ち）。
- **完了（実装・統合まで）**: Issue #94 の管理画面設定は PR #97 でマージ済み。approver ロールがダッシュボードの「管理」メニューから Strata エンドポイント（base URL / API キー / モデル / タイムアウト / Access サービスートークン）を設定できる。設定は `admin_settings` テーブル（migration 013）へ永続化され、ワーカー起動時に環境変数をキー単位で上書きする（反映はワーカー次回起動時）。DB 内の秘密値は平文保持だが、保管先は 2026-12-06 PO 決定によりシークレット管理 PaaS（Azure Key Vault / AWS Secrets Manager 等・ローカル Compose は DB 許容）への移行へ更新済み（Azure Key Vault 対応は PR #109 で実装マージ・design.md §7 の投入前手動検証は 2026-12-18 に実環境で完了）。実運用への反映は依頼人 TODO #1（管理画面でのエンドポイント設定）。
- **完了（実環境検証・2026-12-18）**: Issue #94 クローズ。design.md §7「投入前の手動検証」を実環境で完了——検証用 identity（CLI user）への RBAC「Key Vault Secrets User」付与確認、`AGENTSTACK_KEY_VAULT_URL` 設定、シークレット名誤り（実在しない名前で実 Key Vault への実 404）・認証失敗（模擬）・平文 env 設定・参照未設定の各ケースでの driver 起動拒否、実 Key Vault＋実 Strata エンドポイントでの driver 起動と `/health` 応答確認（秘密値は不出力）。詳細記録は Issue #94 コメント。差異と残: 本番投入時 identity（マネージド ID）の RBAC 付与は #126 に合流、実運用設定（管理画面でのエンドポイント／シークレット名／モデル名設定とワーカー本格稼働）は依頼人 TODO #1・#113 で追跡。
- **ローカル実行環境のコンテナ化（2026-12-08）**: app（Web/API）／worker／PostgreSQL を Docker Compose（`docker-compose.yml`＋`Dockerfile`・worker は同一イメージ）で起動する。README クイックスタート・runbook-local-deploy・設計書 §1・§5 をコンテナ基準へ更新。ロールバックランブックの kill switch 手順は「`.env.local` 設定＋`docker compose up -d --force-recreate app worker`」に改訂（コンテナの env は作成時読み込みのため、シェル インライン指定はコンテナに伝わらない）。ネイティブ構成（`npm run dev`／`npm run worker`）はホットリロード開発の代替として残す。CI に Dockerfile の image-build ジョブを追加。本番パイプライン（レジストリ／IaC／Key Vault 注入）は従来どおり #126 で追跡。
- **CI ワークフロー再編——AI レビュワーゲート（2026-12-08）**: AI レビュワー（GitHub Copilot / Devin 等）が指名された PR は、全レビュースレッド解決かつ未処理 CHANGES_REQUESTED なしになるまでフル CI を延期する（`ci.yml` の gate ジョブ・判定ロジック `scripts/ci-gate.ts`・30 分ごとポーリングの `ci-review-poll.yml`・停滞 24h フォールバック（未解決指摘がある場合は延期））。AI 未指名 PR は従来どおり即時実行、docs のみ変更 PR はスキップ。push main トリガーを削除し、毎夜 18:30 UTC の schedule フル CI と workflow_dispatch（`pr_number` / `force`）で代替。image-build ジョブは GHA レイヤーキャッシュ導入。README・pr-workflow スキル・開発ガイドライン（MUST 実施メカニズム）を追随更新。ゲート条件・フェーズ状態・ゲート結果・承認状態は変更しない。
- **IaC による環境構築の要件化（2026-12-18・docs 改訂のみ）**: 依頼者（PO・CEO）より「本番環境はコンテナ＋クラウド リソースで構築する方針を要件定義書にまとめていたが、**その環境を IaC で構築する要件の組み込みを忘れていた**」との指摘を受けた。**前提の照合**: 要件定義書に IaC の記述はなかったが、Issue #126 のスコープには既に含めていた（＝Issue レベルでは脱落せず、要件定義書レベルで脱落していた）。#126 本文の「アプリ側 Dockerfile 未整備」は事実と相違（multi-stage `Dockerfile` と CI の image build ジョブは既存・app と worker は同一イメージ）ため訂正した。対応: 要件定義書 v1.4（§1.6 新設・AT35〜AT38）、設計書 §5・§7、本書。**技術選定・クラウド採用・実適用・入口構成の決定は未実施・未承認**。作業管理は Issue #154（集約・human-gate・DR-IAC-01〜08）と子 Issue #155〜#162、マイルストーン「2. G4 前提: 本番環境構築（IaC）」が正本。CD 側（Registry・デプロイワークフロー・リリース自動化）は #163（マイルストーン「3. G4 準備（Production・go/no-go 判定材料）」）で管理する。要件配置の選択肢は依頼者が 2026-12-18 に承認（原文転記は #154 の承認記録コメント。v1.4 全体は 2026-12-20 に依頼者が承認済み・#154）。
- **本番前アプリ改修 (a)〜(f) の是正実装（#159・main 反映済み・検証は未実施）**: migration 018／019、kill switch 状態の DB 共有化（プロセス環境変数から移行・DB 障害時 fail-closed）とログイン失敗制限、DDL／DML 接続分離（`DATABASE_URL_DDL`）、worker の liveness 分離（`/health/live`）と kill 中・停止中の起動時外部通信の抑止。検証は `npm run test:kill`・`test:throttle`・`test:runtime:strata`・`test:ddl`（**いずれも CI verify ジョブに常設**。`test:ddl` は CI の postgres サービスの superuser で scratch role/DB を作成して検証・2026-12-19 組み込み）。**ただし実環境での検証と DR-IAC-08 の段階導入（staging 適用前に (a)〜(d)／本番適用前に (a)〜(f)）は未実施のため、IaC 導入の前提条件は「コードは揃ったが実環境で検証済みではない」状態であり本番前ゲートの再評価は成立していない**。Q&A 承認とクローズ判断は人間の権限（#159 は open のまま・紐付きの成果報告は #166）。
- **専門スキル品質改善（2026-12-08）**: 10専門スキルの本文を、役割固有の入力・専門業務・成果物・品質ゲート・責任境界へ絞り、共通契約は [AIエージェント共通スキル仕様書](common-skill-specification.md) を正本参照する構成へ変更。成果物テンプレートの共通部は [専門スキル共通成果物テンプレート](skill-output-template-common.md) へ集約し、frontmatter description・UI metadata・役割分担表の略称索引を改善。pr-workflow はツール固有前提を弱め、状況依存の CI ゲート／事故復旧メモを references へ分離し、マージには依頼者の明示指示が必要なことを description へ明記。構造検査 `npm run test:skills` を追加。要件・設計・フェーズ／ゲート状態は変更しない。
- **CD パイプライン準備（2026-12-20・#163・リポジトリ側実装のみ・実環境設定待ち）**: CD 設計提案（[design-cd-pipeline.md](design-cd-pipeline.md）・未決項目と Decision 事項を包含）→ 事前検証スクリプト `scripts/cd-preflight.ts` 実装（対象 SHA の ci.yml ランで必須ジョブが actually green であることを GitHub API 照合。skipped 不可・`validate` モードで digest 昇格形式を検証。単体テスト 17 件。main SHA `5bc9385` の実 CI に対して PASS 実測）→ `image-release.yml`（`workflow_dispatch` 専用・main のみ。preflight 合格後に GHCR へ build & push し digest を記録）と `deploy.yml`（digest 昇格デプロイ。staging 自動適用は `workflow_run` 経由だがリポジトリ変数 `STAGING_AUTO_DEPLOY=true` がいるまで inert、production は GitHub Environment の required reviewers による人間承認が必須。`pull_request` トリガーは置かない＝未信頼 PR から Azure 資格情報へ経路なし。Azure OIDC は変数未設定なら fail-closed）→ `scripts/iac-check.ts` 検証項目 7（パラメータファイルの `containerImage` がプレースホルダまたは `sha256:<64-hex>` のみであることを機械検証。tag 指定時 fail の変異実測済み）→ README・runbook-rollback にポインタ追記。**未実施**: 実 Azure 環境設定（OIDC federation・Environments・reviewers・有効化変数）、実デプロイ実行、ロールバック実地訓練。承認事項は Decision ID（ND-20261220-01〜04）として Issue #163 コメントと翌朝報告 Issue に記録。
- ローカル検証環境（Windows worktree）: コンテナ実行では不要。ネイティブ開発・検証スクリプト用にポータブル Node.js v24.23.0（`%TEMP%\node-portable\node-v24.23.0-win-x64`。shell 呼び出しごとに `$env:Path` 先頭へ追加）。検証スクリプトは `--env-file=.env.local` が必要（ローカル `.env.local` にダミー `DATABASE_URL` を置く。コミットしない）。

### フェーズ状態

| PH | 状態 | 備考 |
|---|---|---|
| PH1〜PH3 | 完了（PH3 は仮実装扱い） | — |
| PH4 | 完了 | #5 人間検収合格（2026-11-27） |
| PH5 | 完了 | G0 合格（但し書きは 2026-12-03 解消・#63 クローズ）／G1 合格 |
| PH6 | 完了 | E2E flake＝#54（阻塞ではない） |
| PH7 | 完了 | 実環境適用は PO 側で継続 |
| PH8 | 実装・検証完了。**完了扱い保留** | 残阻塞＝2026-12-11 稼働条件実測の結果確認のみ（#68） |
| PH9 | 実装・検証完了（モック契約レベル）。**完了扱い保留** | 実環境適用は PO 側で継続（lease/fencing Tier1〜2 も #40 と連係の継続事項） |
| PH10 | **進行中** | #40 は 2026-12-05 PO 決定でクローズ。管理画面設定（#94・PR #97）とクラウド LLM 月次予算（#69）・承認期限（#81）は実装マージ済み（実運用設定は依頼人 TODO #1）。#48 は 2026-12-06 に実装マージ（PR #105）・マトリクス PO 承認済みでクローズ。#94 の秘密値 Azure Key Vault 対応も 2026-12-06 に実装マージ（PR #109）、実環境検証を 2026-12-18 に完了し Issue クローズ済み。入口条件（PH7〜PH9 完了）は依然未充足で状態は進行中のまま |

### Release Gate 状態

| Gate | 状態 | 備考 |
|---|---|---|
| G0 | **合格**（2026-11-27。但し書き解消 2026-12-03） | — |
| G1 | **合格**（2026-11-27。残論点は Issue 管理） | — |
| G2 | **通過判定合格**（2026-12-03・PO 承認。条件「CI で問題なし」は push run GREEN で充足。人間 CTO 承認は 2026-12-04 コメント 7398991005 で反映） | 旧保留項 #61／#62 は解除済み。AT30〜AT32 は通過判定合格と別に出現待ちの継続条件 |
| G3 | **進行中** | 実環境実施と g3-evidence 記録は PO 側で継続（#40 後続処理）。手順の地図は g3-evidence.md「G3 実環境実施手順」節（2026-12-06 整備）・本書「依頼人の TODO」。管理画面設定（#94・クローズ済み）は実装済み・実環境検証（design.md §7）を 2026-12-18 に完了、実運用への反映待ち（依頼人 TODO #1・#113）。工程トラッキング: Issue #119 |
| G4 | 未着手 | PH10 出口以降。判断材料は [rc-checklist-g4.md](rc-checklist-g4.md)（M4 運用採用判断は人間・先行のフェーズ追加は CTO 承認制）。準備トラッキング: Issue #117 |

### 残課題（OPEN）

詳細は GitHub Issue が正本。クローズ分の履歴は[アーカイブ](development-progress-history.md)「残課題の所在（履歴）」表。

| Issue | 内容（要約） | フェーズ |
|---|---|---|
| #54 | E2E flake: resilience.spec.ts の意思決定ダイアログ試験の CI 不定期失敗は修正済み（expect.poll による終端状態待ちへ変更。「処理中」無効ボタンと queue からの消失の両終端を許容。CI 検証は PR ブランチで実施） | CI 品質 |
| #68 | P13 承認値の実装は反映済み。残は 2026-12-11 稼働条件実測（通過で PH8 保留解消） | PH8 |
| #85 | 認証ハードニング。**方針は 2026-12-06 PO 決定済み**（ローテーション不採用・セッション失効 UI・自動ログアウト・MFA 必須。記録はコメント 7453916312）。**実装済み（PR 待ち・2026-12-07）**: サーバー側セッションレジストリ（`auth_sessions`・migration 017）＋失効検証を `src/proxy.ts` で集中実施（DB 障害時 fail-closed）、ログインは sid 付きトークン発行＋レジストリ登録（登録失敗＝503）、カスタム認証は TOTP MFA 必須（`AGENTSTACK_ADMIN_TOTP_SECRET`・未設定時 503）、セッション一覧／個別・全失効 API＋管理画面 SessionsPanel（approver のみ・監査 `auth.session_revoked` / `auth.sessions_revoked_all`）、AuthGate 60 秒ポーリングの自動ログアウト。デプロイ時は sid 無しの旧トークンが一括失効され（全員再ログイン）、MFA シークレットの事前投入が必須。TOTP 検証は ±1 ステップ（±30 秒）の許容窓で使用済みコードのキャッシュを持たないため窓内での再実行が可能（失敗 5 回／15 分のスロットルと併用し許容リスクと判断——design.md「スキーマと認証」と同じ記載）。設計は Issue #85 アーティファクト「Auth Hardening Design 85」。残作業: レビューゲート・PH／ゲート割当（CTO） | PH10（割当未定） |
| #94 | 管理画面からの Strata エンドポイント・Cloudflare Access サービス トークン設定。実装マージ済み（PR #97）。秘密値のシークレット PaaS への保管移行（2026-12-06 PO 決定・コメント 7453917451）は Azure Key Vault 対応として実装マージ済み（PR #109）。**クローズ済み（2026-12-18）**: 実環境検証（design.md §7 投入前手動検証・driver 起動確認）完了・詳細は Issue コメント。実運用設定（依頼人 TODO #1）と本番投入時 identity の RBAC 付与は #113・#126 で追跡 | PH10 |
| #111 | M2-H ゲート充足確認（R0 承認状況の最終確認・PH10 入口条件） | PH10 |
| #112 | Limited preview の範囲・対象ユーザー定義と公開計画の策定（G3 実施の前提） | PH10（G3） |
| #113 | G3 出口項目の実環境実施と g3-evidence 記録補記（PO 作業・Issue #40 後続の受け皿） | PH10（G3） |
| #114 | G3 残存リスク承認と G3 完了判定（PH10 完了扱い・Issue #40 後続の受け皿） | PH10（G3） |
| #115 | P16/P19 判断提案の承認待ち（判断欄記入）と承認後反映 | PH7 繰り越し |
| #116 | 承認 TTL（approval_ttl_minutes）の管理画面設定 UI。**実装・マージ済み（PR #123・2026-12-07）**: 管理画面上のワークスペース単位オーバーライド（`admin_settings['approval.ttl_minutes']`・行ありなら厳格検証でその値、行なしならピン中定義版 TTL にフォールバック。破損行は worker 起動時と消費経路で fail-fast）。オーバーライド優先順は PO が 2026-12-07 に承認（監査テーブル名 `audit_events` 採用も承認。決定記録は Issue #116 コメント参照） | PH10 繰り越し |
| #117 | G4（M4 運用採用）準備：先行フェーズ追加の CTO 承認と運用採用判断 | G4 |
| #118 | レビューゲート繰り越し minor 事項的一括対応（rc-checklist-g4 §3）。**トリアージ完了（2026-12-07）**: 文書対応 1 項目（「管理者ロール」定義→rc-checklist §4）・既存文書で充足 2 項目（runbook 注記・kill switch 経路/警告 notes）、コード変更 2 副項目と依存項目は G4 再検討（#117）まで保留。詳細は Issue #118 コメント | G4 繰り越し |
| #119 | リリース工程トラッキング（G3 → G4 → 本番リリース） | 全体 |
| #126 | 本番／ステージング デプロイパイプラインの整備。**2026-12-18 にスコープ整理**: IaC umbrella として残し、本文の事実誤認（Dockerfile 未整備）を訂正。IaC 以外のスコープ（Registry・CD・リリース自動化）は #163 へ切り出し。クローズしない | G4 前提 |
| #154〜#162 | IaC による環境構築（集約 #154・human-gate）。子: #155 技術選定（CTO）／#156 入口構成（人間）／#157 IaC 基盤／#158 シークレット注入／#159 本番前アプリ改修 (a)〜(f)／#160 監視・TLS・ドメイン／#161 費用統制／#162 復旧演習。**#159 の是正実装のみ main 反映済み**（残るは実環境での検証と Q&A 承認・クローズ判断で、いずれも人間の権限）。**2026-12-20 更新**: #157 は infra/ 基盤＋`test:iac` を実装（残課題と人間判断事項は #157 に記録）、#158 は認証4変数の Key Vault 解決経路を実装（実環境検証は未実施）、#160／#161／#162 は運用文書の骨子を作成（いずれもクローズせず・実環境検証待ち）。**実環境構築は未実施** | G4 前提 |
| #163 | IaC 以外の本番／ステージング デプロイパイプライン（Registry・CD・リリース自動化）。#126 から切り出し。**2026-12-20 更新**: リポジトリ側実装完了——CD 設計提案（design-cd-pipeline.md）／事前検証スクリプト `scripts/cd-preflight.ts`（単体テスト 17 件・実 CI 実測済み）／`image-release.yml`＋`deploy.yml`（dispatch 専用・実環境設定待ちで inert）／`scripts/iac-check.ts` 検証項目 7（digest 昇格形式の機械検証・変異実測済み）。**未実施**: 実 Azure 環境設定（OIDC・Environments・reviewers・`STAGING_AUTO_DEPLOY`）と実デプロイ実行。承認事項は Decision ID（ND-20261220-01〜04）として Issue #163 コメントに記録 | G4 準備 |
| #153 | AI レビュワーゲートの運用整備。**リポジトリ変数 `AI_REVIEWER_LOGINS`・`CI_GATE_STALL_HOURS` を既定値と同じ値で作成済み**（挙動不変）。check／poll 両モードで実効値と出所（リポジトリ変数か既定フォールバックか）をログ・サマリーへ出力する経路を追加済み。残作業は AI レビュワーを指名した PR での実測（運用者側・実環境）で、**クローズしない** | CI 品質 |
| #170 | CI ラン監査ジョブ（skipped／cancelled／未実行の必須ジョブを fail として検出）。#157 §4 のうち無課金範囲。**監査ジョブの実装済み・skip 検出の実測は Issue に記録**。監査ジョブは 2026-12-19 に `required_status_checks` へ追加済み（Q1=A・#154）で機械的に阻塞する。docs-only PR の阻塞（dispatch 回避策の未成立）は 2026-12-20 の `push` トリガー恒久対策で解消済み（#170） | CI 品質 |

### 主要決定指針

| 日付 | 決定 | 詳細の所在 |
|---|---|---|
| 2026-12-18 | 依頼者が IaC 要件の配置（新規 NFR08 は立てず既存 NFR06 主分類＋一意ID）、受入試験の新設（AT35〜AT38。要件への 1:1 紐付け）、マイルストーン再編（#126 の IaC umbrella 化・CD 側の #163 切り出し＝DR-IAC-06）の3点を承認。配置の反映は PjM が実施。**要件ベースライン v1.4 全体の承認は別途・未受領。技術選定・入口構成は未決定（CTO／人間の承認待ち）** | 集約 Issue #154 承認記録コメント 7831966788（原文転記・範囲外事項の記載あり）＋#154 本文 DR-IAC-01・A1・requirements.md §1.6・§16.2・design.md §5・§7（DR-IAC-01／06） |
| 2026-12-06 | ローカル管理者ログインを正式な緊急ログイン（break-glass・#106）へ正式化。`AGENTSTACK_EMERGENCY_LOGIN_ENABLED` 既定 off | Issue #106 本文（PO 決定の原文転記）・runbook-idp-setup.md §3・design.md §7 |
| 2026-12-06 | ロール×provider 許可マトリクスを PO 承認（初期マトリクス・#48 クローズ） | Issue #48 コメント 7455405312 |
| 2026-12-06 | 秘密値の保管先を DB 平文からシークレット管理 PaaS（Azure Key Vault / AWS Secrets Manager 等・ローカル Compose は DB 許容）へ変更。タイムアウト制約と保存後非再表示は承認 | Issue #94 決定コメント 7453917451（原文転記）・design.md §7 |
| 2026-12-06 | 認証ハードニング方針: ローテーション不採用・セッション即時失効 UI・自動ログアウト・カスタム認証 MFA 必須 | Issue #85 決定コメント 7453916312（原文転記）・design.md §7 |
| 2026-12-06 | #48 設計提案 v0 を PO 承認（3 点一括）。Entra ID 設定手順は別文書化（runbook-idp-setup.md）。対象グループ `RMG_Waritsu_admin`・識別子 UPN・preview 期間「当分の間」（依頼人指定） | Issue #48 承認記録コメント 7453051866（原文転記）・design.md §7 |
| 2026-12-05 | Issue #40 クローズ: エンドポイント設定は管理画面方式（#94）、実環境実施は PO 側担当・立会い不要 | Issue #40 コメント 7433204674（原文転記） |
| 2026-12-05 | 管理画面（#94）の開発指示。管理者＝approver ロール | Issue #94・本書「依頼人の TODO」 |
| 2026-12-05 | 恒久指示: レビューゲート APPROVE＋CI green で PR をマージ | アーカイブ第28弾 |
| 2026-12-04 | 人間 CTO 承認反映（#61／#62 配置・#63 但し書き化） | 指示書承認状態コメント 7398991005 |
| 2026-12-03 | G2 通過判定合格（PO 承認） | 指示書 G2 行・アーカイブ |
| 2026-12-03 | #48 初期設計＝最上位ロール 1 つのみ | Issue #48 コメント 7376348765 |
| 2026-12-03 | #36 lease／fencing 設計承認（DR-LEASE-01。Tier0 は PR #82 で反映） | design.md §7・Issue #36 |
| 2026-11-30 | P13 判断値 PO 承認 | design.md §7 |
| 2026-11-28 | 実接続の方式＝ホスト型接続 | r0-approval-support.md |

第1〜29弾の逐語記録と各 PR の詳細は[development-progress-history.md](development-progress-history.md)と各 PR 本文を参照。

## 文書体系と記録の書き分けルール

| 内容 | 書き込み先 |
|---|---|
| 要件・受入条件の変更 | [requirements.md](requirements.md)（唯一の要件正本）のみ |
| 技術構成・内部API・運用・公式技術判断 | [design.md](design.md)（技術判断記録節へ日付付きで追記） |
| フェーズ分割・入口・出口ゲート・フェーズ／ゲート状態 | [development-phase-gates.md](development-phase-gates.md)（旧開発指示書。CTO 承認制。承認なしにゲート条件を変えない） |
| 恒常作業ルール（不変条件 MUST を含む）・Copilot用プロンプト・完了報告の書式 | [development-guidelines.md](development-guidelines.md)（2026-12-07 切り出し。不変条件（MUST）専用節を含む。変更は CTO・PO 承認制） |
| 専門スキル共通契約・役割境界・共通成果物テンプレート | [common-skill-specification.md](common-skill-specification.md)・[role-responsibility-matrix.md](role-responsibility-matrix.md)・[overlap-and-conflict-review.md](overlap-and-conflict-review.md)・[skill-output-template-common.md](skill-output-template-common.md)（各スキル本文へ共通記述を複製しない） |
| 現在地・引き継ぎ・依頼人の TODO・残課題の状況 | 本書の該当節を**in place で更新** |
| 日付入りの作業・検証明細 | PR 本文と Issue コメント（本書には要約と参照のみ） |
| PR マージ記録 | 本書には記録しない（正本は PR 本文・Issue コメント・git 履歴）。現在地の内容は実装 PR と同一 PR 内で in place 更新（pr-workflow 手順 8） |
| 残課題・バグ | GitHub Issue のみ（ドキュメントへ二重管理しない） |
| タスク・進捗管理（残タスク・ゲート後続処理・リリース工程） | GitHub Issue が正本（2026-12-06 PO 指示）。本書は要約と参照のみ |
| 過去の追記専用記録 | [development-progress-history.md](development-progress-history.md)（凍結。過去条目は改変しない） |
| 旧開発指示書の履歴記録（改版履歴・承認／実施記録の詳細・PH5〜PH9 フェーズ詳細・旧§13チェックリスト） | [development-instructions-history.md](development-instructions-history.md)（凍結。2026-12-07 移設。過去条目は改変しない） |

## 検証と PR フロー

- 検証: `npm run typecheck`／`npm test`／`npm run build`／`npm run test:integration`／`npm run test:e2e`／`npm run test:acceptance`（ローカル実行時は `--env-file=.env.local` が必要）。スキルまたは共通スキル文書の変更時は `npm run test:skills` も実施する。
- PR 作成・レビューゲート・CI 確認・マージ・ブランチ削除は [.github/skills/pr-workflow/SKILL.md](../.github/skills/pr-workflow/SKILL.md) に従う。
- 本書の更新は重要変更（要件・技術判断・フェーズ／ゲート状態・依頼人 TODO・残課題・現在地を実質的に変える成果物）時のみとし、実装 PR と同一 PR 内で更新する。措辞・リンク等の軽微修正は単独 PR を作らず次回の重要変更 PR に同梱する。
