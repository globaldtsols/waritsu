---
name: pr-workflow
description: PR 作成からマージ・リモートブランチ削除までの標準手順。レビューゲート（CTO/PMO エージェント等）を通過後のみ PR を作り、CI green を確認して squash マージ、リモートブランチ削除、main 反映検証までを一気通貫で実施する。ユーザーに「PR 作成し問題なければマージ、マージ後にブランチ削除」等の指示が含まれる場合、または docs/コード変更の PR を作成・反映する際に使用する。
---

# PR ワークフロー（レビューゲート → PR 作成 → マージ → ブランチ削除）

`main` を直接変更しない。変更は専有ブランチに切り、**レビューゲート APPROVE → PR 作成 → CI green → squash マージ → リモートブランチ削除 → main 反映検証** の順で実施する。

## 前提

- 作業開始・レビュー・PR 作成前に必ず `git fetch origin` とし、**差分は常に `origin/main...HEAD` で読む**（陳腐化したローカル `main` を基準にすると既マージの内容がスコープ外混入として誤検出される）。PR 作成前に `git merge-base --is-ancestor origin/main HEAD` が成功することを確認する。
- ブランチ名は `origin/main` から切る（`git switch -c <topic> origin/main`）。app 管理ブランチ名の変更は `rename_branch`、raw な `git branch -m` は使わない。
- レビューゲートが依頼に含まれる場合、**APPROVE（指摘ゼロ）を確認するまで PR を作成しない**。レビュー共通骨格（サブエージェント起動・重大度 3 段階・APPROVE 指摘ゼロまで反復）と**PR 本文のレビュー履歴の書き方の正本は `cto-agent-review`**。ゲート固有の観点・必須項目・蒸し返し禁止事項は各スキルに置く（実装・設計=`cto-agent-review`／テスト=`qa-engineer-review`／進捗書=`pmo-progress-doc`）。**ゲートの組み合わせは `cto-agent-review`「レビュールーティング」に従う**（内容のリスクで決める。文書 PR でも CTO・QA・Escalation の追加を要することがあり、単一ゲート——PMO だけ等——に慣れない）。レビューラウンドは初回を含め 5 回まで（共通規約は `cto-agent-review`「レビューラウンド上限」。上限到達時は残余指摘を依頼者へ報告する）。本書はレビュー手順を除き、コミット〜main 反映検証を扱う。
- 『agent merge』機能が有効な場合の `agent-merge` スキルとの役割分担: **レビューコメント対応・CI 修復・コンフリクト解決は `agent-merge`、レビューゲート通過後の PR 作成〜マージ〜ブランチ削除は本書**。機能無効時はレビューコメント対応は手動で実施。同一依頼で両方が該当する場合は発動順を依頼者と確認し、二重 push・二重マージを行わない。
- コミットは依頼スコープのみ。最後のコミット後にレビューを受け直した場合は、そのコミットを push してから PR を作る。

## 手順

1. **コミット**: conventional prefix（`docs:` / `feat(<scope>):` 等、直近の main 履歴に合わせる）＋本文になぜ・何を＋末尾に

   ```
   Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>
   ```

2. **push**: `git push -u origin <branch>`
3. **PR 作成**: PR タイトルには squash 後に main 履歴へ残るため同じ conventional prefix を付ける（レビューラウンド数等はタイトルではなく本文へ）。本文は `cto-agent-review` 手順 5 に従う。
   - このセッションのブランチ → `create_pull_request` ツール
   - セッション外のブランチ（例: 別ブランチから切ったスキル専用 PR）→ `gh pr create -R globaldtsols/agentstack --base main --head <branch> --title ... --body ...`
4. **CI 確認**: `gh pr checks <n> -R globaldtsols/agentstack`。全 check pass を確認。失敗時は原因（コード／ flake）を切り分け、flake は再実行 (`gh run rerun <run-id> --failed`) で確認する。コード起因の修復・レビューコメント対応が必要なら（『agent merge』機能有効時は）`agent-merge` の手順へ移る。
5. **マージ**: CI green、かつ**依頼者（意思決定者）の明示的なマージ指示**を取得した後実行する。GitHub の review approve や作業者自身の判断は承認ではない。指示がないまま `gh pr merge` を行わない。

   ```bash
   gh pr merge <n> --squash --delete-branch=false -R globaldtsols/agentstack
   ```

   （ブランチ削除は次の工程でまとめて行うため `false`。）
6. **リモートブランチ削除**: マージ確認後、`git ls-remote --heads origin <branch>` でブランチの存在を確認してから **1 本ずつ** `git push origin --delete <branch>` を実行する（複数本を 1 コマンドでまとめると、ref ごとの成否が終了コードに集約され 1 本でも失敗すれば非 0 になる。`--porcelain` は per-ref 行を出すが見通しが悪く、非実在ブランチが混ざると push 全体が negotiation 前に中断され per-ref 行すら出ないため、1 本ずつ実行する）。削除対象が `main` ではないことを実行前に目視確認する。
7. **main 反映検証**: `git fetch --prune origin` の上で
   - `gh pr view <n> --json state,mergedAt,mergeCommit` が `MERGED`（SHA は返された `mergeCommit` オブジェクトの `oid`。`--json mergeCommit.oid` のような入れ子指定は使えない）
   - `git ls-remote --heads origin` に専有ブランチが残っていない
   - `git show origin/main:<変更ファイル>` で反映内容を確認
   **本依頼の成果物は全て push・マージ済みとする**。依頼外の残作業はローカルブランチに残してよいが、専有ブランチへ push しない。
8. **記録**: 進捗書 `docs/development-progress.md` へ、以下の項目を分けて追記する（検証明細は PR 本文に書き、進捗書には要約のみ）。
   - 冒頭「更新日」と「現在地」見出しの日付・`origin/main` HEAD（手順 7 の `mergeCommit.oid` をそのまま）・直近の CI 状態を更新する
   - 該当 PH 節または最新の追記記録: `### PR #NN マージ記録（新規追記 YYYY-MM-DD）` の見出しで PR 番号・squash コミット SHA・結果を 1〜数行で追記する（過去条目は改変しない）
   - 「残課題の所在」表: 状態が変化した Issue/PR の行を更新し、解消済みのものは表ごと「履歴」に降格して新表を打つ

## 注意点

- `gh pr view --json` の `mergeable`/`mergeStateStatus` は計算中は `UNKNOWN` になる。判断材料にせず `gh pr checks` と CI 結果を見る。
- PR 作成後・マージ前にブランチへ追加コミットを入れたら push を忘れず、マージ後に squash コミットで反映済みか `git show origin/main --stat -1` で確認する。
- 同じ依頼で複数の PR（例: 成果物 PR とスキル専用 PR）を作る場合、**互いに独立したブランチ**に切り、レビューゲートをそれぞれ通す。スキル PR に成果物側の変更を含めない。
- 後続 PR の番号に依存する記録（例: スキル PR の PR 番号を進捗書へ書く）は、**必ず番号が確定した後**に後続 PR で記録する。予測して先に書かない。マージ直後に書き損じないよう、未記録のまま残らないよう次の作業着手時に確認する。
- 新規スキルを作ったら、進捗書か AGENTS.md に「スキルのパスと用途」を 1 行追記し、アプリのスキル一覧以外からも辿れるようにする。
