# PR 運用インシデント・復旧メモ

## リモートブランチ削除を 1 本ずつ行う理由

複数本を 1 コマンドでまとめると、ref ごとの成否が終了コードへ集約され、1 本でも失敗すれば非 0 になる。`--porcelain` は per-ref 行を出すが見通しが悪く、非実在ブランチが混ざると push 全体が negotiation 前に中断され per-ref 行すら出ない。したがって `git ls-remote --heads origin <branch>` で存在確認し、対象が `main` ではないことを目視確認して、1 本ずつ `git push origin --delete <branch>` を実行する。

## PR #6 事故の教訓

本リポジトリは head ブランチ自動削除オフ（`delete_branch_on_merge=false`）。ブランチを先に削除すると PR が自動 CLOSED になる。復旧は同一 HEAD の再 push → `gh pr reopen` → 再マージ。

`gh pr merge` の `-m` はマージ戦略選択のオプションであり、件名・本文は `-t` / `-b` に指定する（`--merge-message` は存在しない）。

日付付きの履歴は [開発指示書アーカイブ](../../../../docs/development-instructions-history.md) を参照する。
