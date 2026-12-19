---
name: pr-workflow
description: Waritsu の PR 作成、レビューゲート、CI green 確認、squash マージ、リモートブランチ削除、main 反映検証を標準手順どおりに実施する。マイルストーンの作成・リネーム・記述・削除の規約も正本を担う。ユーザーが PR 作成・マージ・ブランチ削除、またはマイルストーン整理を指示した場合、または docs/コード変更を main へ反映する際に使用する。マージは依頼者（意思決定者）の明示指示がある場合のみ実行する。
---

# PR ワークフロー（レビューゲート → PR 作成 → マージ → ブランチ削除）

`main` を直接変更しない。変更は専有ブランチに切り、**レビューゲート APPROVE → PR 作成 → CI green → squash マージ → リモートブランチ削除 → main 反映検証** の順で実施する。

## 前提

- 作業開始・レビュー・PR 作成前に必ず `git fetch origin` とし、**差分は常に `origin/main...HEAD` で読む**（陳腐化したローカル `main` を基準にすると既マージの内容がスコープ外混入として誤検出される）。PR 作成前に `git merge-base --is-ancestor origin/main HEAD` が成功することを確認する。
- ブランチ名は `origin/main` から切る（`git switch -c <topic> origin/main`）。ブランチ名の変更が必要な場合は、利用環境が管理するブランチ操作を優先し、PR との対応を壊さない。
- レビューゲートが依頼に含まれる場合、**指摘ゼロの APPROVE を確認するまで PR を作成しない**。ゲートは変更のリスクで決め、複数条件に該当する場合は必須ゲートの和集合を実施する。
  - 実装コード／API／スキーマ: `principal-software-engineer` または `software-engineer` と `software-architect`、`cto` の技術レビュー、続けて `qa-engineer` のテストレビュー。
  - runtime 接続、フォールト注入、kill switch、台帳整合性、本番・証拠状態の記述: 上記に加えて `escalation-engineer` を必須とする。
  - 設計書・フェーズ計画・ゲート管理書（旧開発指示書）・承認記録・マージ記録: `cto` と `pmo`。承認者・立会い・CEO 判断・証拠の実施格を含む場合は `escalation-engineer` を加える。
  - 進捗書の現在地・サマリー・残課題・記録更新: `pmo` を必須とする。
  - 検証コマンド、実行手順、runbook、受け入れ手順、スキル本文の実行可能性を主張する変更: `qa-engineer` の抽出実走を必須とする。
  - スキル本文・レビュー骨格・ゲートルール: `cto` に加えて、変更が司るゲートを担当するスキルを必須とする。
- レビューゲートでは、対象範囲と差分（`origin/main...HEAD`）、必須観点、担当スキル、結果を明示する。各レビュー担当は `APPROVE` または `REQUEST_CHANGES` を出し、指摘にはファイル・行・重大度・根拠・修正案を付ける。
- `REQUEST_CHANGES` が一件でもある場合は修正してコミットし、修正コミットを push した後、ゲートをやり直す。指摘ゼロで全担当が `APPROVE` になったラウンドだけをゲート通過とする。レビュー担当自身の承認は PR マージ承認とみなさない。
- レビューコメント対応・CI 修復・コンフリクト解決が必要になった場合は、ゲートを通したうえで本ワークフローへ戻る。二重 push・二重マージを行わない。
- コミットは依頼スコープのみ。最後のコミット後にレビューを受け直した場合は、そのコミットを push してから PR を作る。

## 手順

1. **コミット**: conventional prefix（`docs:` / `feat(<scope>):` 等、直近の main 履歴に合わせる）＋本文になぜ・何を＋末尾に

   ```
   Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>
   ```

2. **push**: `git push -u origin <branch>`
3. **PR 作成**: PR タイトルには squash 後に main 履歴へ残るため同じ conventional prefix を付ける（レビューラウンド数等はタイトルではなく本文へ）。本文には目的、変更ファイル、実施した検証、レビューゲート結果、残存リスク、承認または判断待ちを分けて記録する。
   - このセッションのブランチ → 利用環境の PR 作成機能を使う
   - セッション外のブランチ（例: 別ブランチから切ったスキル専用 PR）→ `gh pr create -R globaldtsols/waritsu --base main --head <branch> --title ... --body ...`
   - PR本文のIssue参照は原則 `Related to #N`（閉じない）。クローズ意図のある `Closes #N` は人間方針が確定しているIssueのみ。
4. **CI 確認**: `gh pr checks <n> -R globaldtsols/waritsu`。全 check pass を確認。失敗時は原因（コード／ flake）を切り分け、flake は再実行 (`gh run rerun <run-id> --failed`) で確認する。コード起因の修復・レビューコメント対応が必要なら修正して push し、必要なレビューゲートを通し直してから本ワークフローへ戻る。
   - CI には AI レビュワーゲートがある（README「CI による検証」参照）: gate ジョブのみで完了した run や skipped check は **green ではない**。現在の head SHA でフル CI が green になったことを確認してから次へ進む。ポーリング・手動 dispatch・docs-only 例外は [CI ゲート運用メモ](references/ci-gate.md) に従う。
5. **マージ**: 現在の head SHA でのフル CI green（ゲート延期・スキップは green ではない）を確認し、かつ**依頼者（意思決定者）の明示的なマージ指示**を取得した後実行する。GitHub の review approve や作業者自身の判断は承認ではない。指示がないまま `gh pr merge` を行わない。

   ```bash
   gh pr merge <n> --squash --delete-branch=false -R globaldtsols/waritsu
   ```

   （ブランチ削除は次の工程でまとめて行うため `false`。）
6. **リモートブランチ削除**: マージ確認後、`git ls-remote --heads origin <branch>` でブランチの存在を確認してから **1 本ずつ** `git push origin --delete <branch>` を実行する。削除対象が `main` ではないことを実行前に目視確認する。1 本ずつ実行する理由と復旧手順は [PR 運用インシデント・復旧メモ](references/incident-notes.md) を参照する。
7. **main 反映検証**: `git fetch --prune origin` の上で
   - `gh pr view <n> --json state,mergedAt,mergeCommit` が `MERGED`（SHA は返された `mergeCommit` オブジェクトの `oid`。`--json mergeCommit.oid` のような入れ子指定は使えない）
   - `git ls-remote --heads origin` に専有ブランチが残っていない
   - `git show origin/main:<変更ファイル>` で反映内容を確認
   **本依頼の成果物は全て push・マージ済みとする**。依頼外の残作業はローカルブランチに残してよいが、専有ブランチへ push しない。
8. **記録（同一 PR 内で更新）**: `docs/development-progress.md`（引き継ぎ文書・2026-12-05 再編）の文書体系と記録の書き分けルールに従い、進捗書を**同じブランチ・同じ PR 内**（実装変更と同時、進捗書更新は同一ラウンドのゲートで `pmo` を必須とする）に in place で更新する。
   - 冒頭「更新日」と「現在地」節の内容記述（コミット SHA は書かない）、フェーズ・ゲート状態、「残課題（OPEN）」表・依頼人 TODO・引き継ぎ要約を更新する。クローズ分の詳細記録は Issue コメントへ残す
   - PR 番号・squash SHA・日付入りの詳細なマージ記録は進捗書に書かない。マージ記録の正本は PR 本文・Issue コメント・git 履歴（squash コミットと PR 一覧）で、進捗書は追わない
   - **更新トリガー（重要変更時のみ）**: 更新必須は、要件変更・技術判断／設計変更・フェーズ／ゲート状態変化・依頼人 TODO・残課題の状態変化・現在地を実質的に変える成果物マージ。措辞・リンク等の軽微修正は単独 PR を切らず、次の実質変更 PR に同梱する
   - 旧構造の逐語履歴（PH 節・第1〜29弾・残課題の所在（履歴）表）は `docs/development-progress-history.md` に凍結済み。ここには書き戻さない
   - **凍結アーカイブの除外**: `docs/development-instructions-history.md`・`docs/development-progress-history.md`・`docs/development-phase-gates.md`・`docs/requirements.md` は PR の台帳更新対象に含めない（requirements・ゲート状態は別途人間の承認なしに変更しない）。進捗書の更新は原地更新のみを行い、アーカイブ側へ履歴を複製しない

## 注意点

- `gh pr view --json` の `mergeable`/`mergeStateStatus` は計算中は `UNKNOWN` になる。判断材料にせず `gh pr checks` と CI 結果を見る。
- PR 作成後・マージ前にブランチへ追加コミットを入れたら push を忘れず、マージ後に squash コミットで反映済みか `git show origin/main --stat -1` で確認する。
- 同じ依頼で複数の PR（例: 成果物 PR とスキル専用 PR）を作る場合、**互いに独立したブランチ**に切り、レビューゲートをそれぞれ通す。スキル PR に成果物側の変更を含めない。
- 進捗書に番号依存の記録（PR 番号・SHA）を書かないため、マージ後の記録追記用 PR は作らない。PR 本文・Issue コメントに PR 番号や SHA を書く場合は番号確定後に書き、予測して先に書かない。
- 検証結果の明細はPR本文/コメントに置き、ドキュメントにはコミットSHA・PR番号・日付・結果の要約のみ書く（SHAは短縮形でも検索可能だが実在するもののみ）。
- 本リポジトリは head ブランチ自動削除オフ（`delete_branch_on_merge=false`）。ブランチを先に削除すると PR が自動 CLOSED になる。復旧手順と PR #6 事故の教訓は [PR 運用インシデント・復旧メモ](references/incident-notes.md) を参照する。
- 新規スキルを作ったら、AGENTS.md に「スキルのパスと用途」を 1 行追記し、アプリのスキル一覧以外からも辿れるようにする（開発進捗書は引き継ぎ文書であり、この種の索引 record の置き場ではない）。
- マイルストーンは工程の集約単位としてのみ使う（PR の紐付けは削除条件が想定する範囲で許容する）。タイトルは `番号. ゲート語彙 + 平易な目的`（例: `2. G4 前提: 本番環境構築（IaC）`）とし、1 タイトルに G3 と G4 のように複数系統のゲート語彙を載せない。PH 番号は**対象範囲の参照**としてのみ併記し（例: `1. G3 出口（Contract/Preview・PH10）`）、旧形式の `（PH10 完了）` のような**成否クレームは載せない**。ゲート語彙を持たせない横断集約（`4. Backlog（横断・並行・継続）`）は例外として許容する。番号接頭辞はパイプライン順序の表示用で、GitHub の milestone number とは別物（挿入・削除で繰り越してよい。number を指す参照は原則書かず、識別はタイトルで行う。削除済み entity の台帳のようにタイトルで特定できない場合は number を併記してよい）。
- description は「目的の一文／含む／含まない／参照」の 4 ラベル固定で 1 行 1 役。配置の判別が必要な集約（Backlog 等）のみ「使い分け」を 1 行加えてよい。プレーンテキストで書き、Markdown 記法に依存しない（依頼者指示。可読性と 1 行 1 役を崩さないため）。
- description に Issue 一覧と経緯を書かない（乖離するため）。Issue の所在は milestone 所属で管理する。共通注記（期日なし運用・ゲート合否の判定は人間の権限）を独立した段落として各 description に反復しない（個々の「含まない」項目として必要な範囲での言及は許容する）。
- 空のマイルストーンを作らない（使うタイミングが来たら作成する）。リネーム・description 改訂は既存 entity を PATCH して行い、削除は open／closed がともに 0 **かつ所属 PR がないこと（または付け替え済み）を確認**できた場合のみ。所属 Issue の移行は entity 削除に先行させる。タイトルに旧形式の成否クレーム（`（PH10 完了）` 等）が含まれる entity は、PATCH ではなく新規作成＋移行＋削除でもよい（削除手順は前記の「open／closed ともに 0」「所属 PR がないこと（または付け替え済み）」「移行先行」の条件を同じく満たした場合のみ）。
