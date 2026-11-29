---
name: pr-workflow
description: PR 作成からマージ・リモートブランチ削除までの標準手順。レビューゲート（CTO/PMO エージェント等）を通過後のみ PR を作り、CI green を確認して squash マージ、リモートブランチ削除、main 反映検証までを一気通貫で実施する。ユーザーに「PR 作成し問題なければマージ、マージ後にブランチ削除」等の指示が含まれる場合、または docs/コード変更の PR を作成・反映する際に使用する。
---

# PR ワークフロー（レビューゲート → PR 作成 → マージ → ブランチ削除）

`main` を直接変更しない。変更は専有ブランチに切り、**レビューゲート APPROVE → PR 作成 → CI green → squash マージ → リモートブランチ削除 → main 反映検証** の順で実施する。

## 前提

- ブランチ名は `origin/main` から切る（`git switch -c <topic> origin/main`）。app 管理ブランチ名の変更は `rename_branch`、raw な `git branch -m` は使わない。
- レビューゲートが依頼に含まれる場合、**APPROVE（指摘ゼロ）を確認するまで PR を作成しない**（手順詳細は `cto-agent-review` スキル）。PMO 等其他ゲートも同じ運用。
- コミットは依頼スコープのみ。最後のコミット後にレビューを受け直した場合は、そのコミットを push してから PR を作る。

## 手順

1. **コミット**: 通常のコミットメッセージ（なぜ・何を）＋末尾に

   ```
   Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>
   ```

2. **push**: `git push -u origin <branch>`
3. **PR 作成**:
   - このセッションのブランチ → `create_pull_request` ツール（本文に概要・変更点・レビュー履歴のラウンド数・主な是正点を書く）
   - セッション外のブランチ（例: 別ブランチから切ったスキル専用 PR）→ `gh pr create -R globaldtsols/agentstack --base main --head <branch> --title ... --body ...`
4. **CI 確認**: `gh pr checks <n> -R globaldtsols/agentstack`。全 check pass を確認。失敗時は原因（コード／ flake）を切り分け、flake は再実行 (`gh run rerun <run-id> --failed`) で確認する。
5. **マージ**: CI green かつユーザー承認後に

   ```bash
   gh pr merge <n> --squash --delete-branch=false -R globaldtsols/agentstack
   ```

   （ブランチ削除は次の工程でまとめて行うため `false`。）
6. **リモートブランチ削除**: マージ確認後 `git push origin --delete <branch>`。**存在しないブランチを同名 push で消そうとすると全体が失敗して他の削除も止まる**ため、`git ls-remote --heads origin <branch>` で存在を確認してから削除する。
7. **main 反映検証**: `git fetch --prune origin` の上で
   - `gh pr view <n> --json state,mergedAt,mergeCommit` が `MERGED`
   - `git ls-remote --heads origin` に専有ブランチが残っていない
   - `git show origin/main:<変更ファイル>` で反映内容を確認
   残作業がある場合はこのセッションのローカルブランチに残ってよいが、**未 push・未マージのコミットを残さない**。
8. **記録**: 進捗書にはコミット／PR 番号・結果の要約のみ追記する（検証明細は PR 本文）。

## 注意点

- `gh pr view --json` の `mergeable`/`mergeStateStatus` は計算中は `UNKNOWN` になる。判断材料にせず `gh pr checks` と CI 結果を見る。
- PR 作成後・マージ前にブランチへ追加コミットを入れたら push を忘れず、マージ後に squash コミットで反映済みか `git show origin/main --stat -1` で確認する。
- 同じ依頼で複数の PR（例: 成果物 PR とスキル専用 PR）を作る場合、**互いに独立したブランチ**に切り、レビューゲートをそれぞれ通す。スキル PR に成果物側の変更を含めない。
