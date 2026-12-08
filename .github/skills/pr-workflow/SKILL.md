---
name: pr-workflow
description: PR 作成からマージ・リモートブランチ削除までの標準手順。レビューゲート（CTO/PMO エージェント等）を通過後のみ PR を作り、CI green を確認して squash マージ、リモートブランチ削除、main 反映検証までを一気通貫で実施する。ユーザーに「PR 作成し問題なければマージ、マージ後にブランチ削除」等の指示が含まれる場合、または docs/コード変更の PR を作成・反映する際に使用する。
---

# PR ワークフロー（レビューゲート → PR 作成 → マージ → ブランチ削除）

`main` を直接変更しない。変更は専有ブランチに切り、**レビューゲート APPROVE → PR 作成 → CI green → squash マージ → リモートブランチ削除 → main 反映検証** の順で実施する。

## 前提

- 作業開始・レビュー・PR 作成前に必ず `git fetch origin` とし、**差分は常に `origin/main...HEAD` で読む**（陳腐化したローカル `main` を基準にすると既マージの内容がスコープ外混入として誤検出される）。PR 作成前に `git merge-base --is-ancestor origin/main HEAD` が成功することを確認する。
- ブランチ名は `origin/main` から切る（`git switch -c <topic> origin/main`）。app 管理ブランチ名の変更は `rename_branch`、raw な `git branch -m` は使わない。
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
   - このセッションのブランチ → `create_pull_request` ツール
   - セッション外のブランチ（例: 別ブランチから切ったスキル専用 PR）→ `gh pr create -R globaldtsols/waritsu --base main --head <branch> --title ... --body ...`
   - PR本文のIssue参照は原則 `Related to #N`（閉じない）。クローズ意図のある `Closes #N` は人間方針が確定しているIssueのみ。
4. **CI 確認**: `gh pr checks <n> -R globaldtsols/waritsu`。全 check pass を確認。失敗時は原因（コード／ flake）を切り分け、flake は再実行 (`gh run rerun <run-id> --failed`) で確認する。コード起因の修復・レビューコメント対応が必要なら（『agent merge』機能有効時は）`agent-merge` の手順へ移る。
   - CI には AI レビュワーゲートがある（README「CI による検証」参照）: AI レビュワーが指名された PR は、レビュー指摘（レビュースレッド）がすべて解決し未処理 CHANGES_REQUESTED が無くなるまで `verify` / `image-build` が実行されない。run が gate ジョブのみで完了している・check が skipped は **greenではない**。現在の head SHA でフル CI が green になったことを確認してから次へ進む。まだ実行されていない場合は `ci-review-poll.yml`（30 分ごと）の dispatch を待つ。
   - ポーラーは、変更集合にゲート／ワークフロー定義ファイル（`.github/workflows/**`・`scripts/ci-gate.ts`）を含む PR、fork PR、gate ジョブ失敗（gate-failed）の PR を自動 dispatch しない。これらは `workflow_dispatch`（必要なら `force=true`）で手動対応する。
   - docs のみの PR はゲートが CI をスキップするため「フル CI green」が成立しない。`workflow_dispatch` の `force=true` でフル CI を green にするか、依頼者の明示的な指示を得たうえでマージする。
5. **マージ**: 現在の head SHA でのフル CI green（ゲート延期・スキップは green ではない）を確認し、かつ**依頼者（意思決定者）の明示的なマージ指示**を取得した後実行する。GitHub の review approve や作業者自身の判断は承認ではない。指示がないまま `gh pr merge` を行わない。

   ```bash
   gh pr merge <n> --squash --delete-branch=false -R globaldtsols/waritsu
   ```

   （ブランチ削除は次の工程でまとめて行うため `false`。）
6. **リモートブランチ削除**: マージ確認後、`git ls-remote --heads origin <branch>` でブランチの存在を確認してから **1 本ずつ** `git push origin --delete <branch>` を実行する（複数本を 1 コマンドでまとめると、ref ごとの成否が終了コードに集約され 1 本でも失敗すれば非 0 になる。`--porcelain` は per-ref 行を出すが見通しが悪く、非実在ブランチが混ざると push 全体が negotiation 前に中断され per-ref 行すら出ないため、1 本ずつ実行する）。削除対象が `main` ではないことを実行前に目視確認する。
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

## 注意点

- `gh pr view --json` の `mergeable`/`mergeStateStatus` は計算中は `UNKNOWN` になる。判断材料にせず `gh pr checks` と CI 結果を見る。
- PR 作成後・マージ前にブランチへ追加コミットを入れたら push を忘れず、マージ後に squash コミットで反映済みか `git show origin/main --stat -1` で確認する。
- 同じ依頼で複数の PR（例: 成果物 PR とスキル専用 PR）を作る場合、**互いに独立したブランチ**に切り、レビューゲートをそれぞれ通す。スキル PR に成果物側の変更を含めない。
- 進捗書に番号依存の記録（PR 番号・SHA）を書かないため、マージ後の記録追記用 PR は作らない。PR 本文・Issue コメントに PR 番号や SHA を書く場合は番号確定後に書き、予測して先に書かない。
- 検証結果の明細はPR本文/コメントに置き、ドキュメントにはコミットSHA・PR番号・日付・結果の要約のみ書く（SHAは短縮形でも検索可能だが実在するもののみ）。
- 本リポジトリは head ブランチ自動削除オフ（`delete_branch_on_merge=false`）。ブランチを先に削除すると PR が自動 CLOSED になる（復旧は同一 HEAD 再 push → `gh pr reopen` → 再マージ）。PR #6 事故の教訓: `-m` はマージ戦略選択のオプションで、件名・本文は `-t`/`-b`（`--merge-message` は存在しない）。日付付きの履歴は docs/development-instructions-history.md。
- 新規スキルを作ったら、AGENTS.md に「スキルのパスと用途」を 1 行追記し、アプリのスキル一覧以外からも辿れるようにする（開発進捗書は引き継ぎ文書であり、この種の索引 record の置き場ではない）。
