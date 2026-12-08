# CI ゲート運用メモ

AI レビュワー（GitHub Copilot / Devin 等）が指名された PR は、レビュー指摘（レビュースレッド）がすべて解決し、未処理の CHANGES_REQUESTED がなくなるまで `verify` / `image-build` が実行されない。run が gate ジョブのみで完了している状態や、check が skipped の状態は **green ではない**。現在の head SHA でフル CI が green になったことを確認してからマージ工程へ進む。

まだフル CI が実行されていない場合は `ci-review-poll.yml`（30 分ごと）の dispatch を待つ。ポーラーは、変更集合にゲート／ワークフロー定義ファイル（`.github/workflows/**`・`scripts/ci-gate.ts`）を含む PR、fork PR、gate ジョブ失敗（gate-failed）の PR を自動 dispatch しない。これらは `workflow_dispatch`（必要なら `force=true`）で手動対応する。

docs のみの PR はゲートが CI をスキップするため「フル CI green」が成立しない。`workflow_dispatch` の `force=true` でフル CI を green にするか、依頼者の明示的な指示を得たうえでマージする。

CI 判定ロジックの正本は `scripts/ci-gate.ts`、ワークフロー定義は `.github/workflows/ci.yml` と `.github/workflows/ci-review-poll.yml`。
