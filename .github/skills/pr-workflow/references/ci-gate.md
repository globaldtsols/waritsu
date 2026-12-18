# CI ゲート運用メモ

AI レビュワー（GitHub Copilot / Devin 等）が指名された PR は、レビュー指摘（レビュースレッド）がすべて解決し、未処理の CHANGES_REQUESTED がなくなるまで `verify` / `image-build` が実行されない。run が gate ジョブのみで完了している状態や、check が skipped の状態は **green ではない**。現在の head SHA でフル CI が green になったことを確認してからマージ工程へ進む。

まだフル CI が実行されていない場合は `ci-review-poll.yml`（30 分ごと）の dispatch を待つ。ポーラーは、変更集合にゲート／ワークフロー定義ファイル（`.github/workflows/**`・`scripts/ci-gate.ts`）を含む PR、fork PR、gate ジョブ失敗（gate-failed）の PR を自動 dispatch しない。これらは `workflow_dispatch`（必要なら `force=true`）で手動対応する。

docs のみの PR はゲートが CI をスキップするため「フル CI green」が成立しない。`workflow_dispatch` の `force=true` でフル CI を green にするか、依頼者の明示的な指示を得たうえでマージする。

skip 監査ジョブ（`CI run audit (skip inspection)`・`scripts/ci-run-audit.ts`）は常時実行されるため、docs のみの PR では必須ジョブの skipped を検出して**check が red になる**。これは意図された挙動であり、「全 check が pass」という基準では成立しなくなる。マージ可否の判断基準は従来どおり「現在の head SHA でのフル CI green」なので、`force=true` のフル CI を取得してから進める。意図的にスキップする場合のみ `workflow_dispatch` の `allow_skipped=true`（`allow_skip_reason` で理由）で合格へ倒すが、この経路は例外的な運用であり、監査ジョブのチェックが green になることのみを根拠にマージしてはならない（許容した旨はログとジョブサマリーに残る）。

AI レビュワー指名でゲートが CI を延期したランでも必須ジョブはスキップされるため、監査は不合格になります。これは「まだ CI が走っていない」状態の正しい表示であり、レビュー解決後に dispatch されたランで合格します。延期中のランの赤をマージ可否の判断材料にしないでください（判断基準は head SHA のフル CI green のまま）。

監査ジョブは必須ステータスチェックに未設定のため、失敗してもマージを機械的には阻塞しない。阻塞する場合は `required_status_checks` への追加が必要で、これは人間の承認事項（#170）。

CI 判定ロジックの正本は `scripts/ci-gate.ts`、ワークフロー定義は `.github/workflows/ci.yml` と `.github/workflows/ci-review-poll.yml`。
