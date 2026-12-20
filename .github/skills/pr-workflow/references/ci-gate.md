# CI ゲート運用メモ

AI レビュワー（GitHub Copilot / Devin 等）が指名された PR は、レビュー指摘（レビュースレッド）がすべて解決し、未処理の CHANGES_REQUESTED がなくなるまで `verify` / `image-build` が実行されない。run が gate ジョブのみで完了している状態や、check が skipped の状態は **green ではない**。現在の head SHA でフル CI が green になったことを確認してからマージ工程へ進む。

まだフル CI が実行されていない場合は `ci-review-poll.yml`（30 分ごと）の dispatch を待つ。ポーラーは、変更集合にゲート／ワークフロー定義ファイル（`.github/workflows/**`・`scripts/ci-gate.ts`）を含む PR、fork PR、gate ジョブ失敗（gate-failed）の PR を自動 dispatch しない。これらは `workflow_dispatch`（必要なら `force=true`）で手動対応する。

docs のみの PR はゲートが CI をスキップするため「フル CI green」が成立しない。`workflow_dispatch` の `force=true` でフル CI を green にするか、依頼者の明示的な指示を得たうえでマージする。

skip 監査ジョブ（`CI run audit (skip inspection)`・`scripts/ci-run-audit.ts`）は常時実行されるため、docs のみの PR では必須ジョブの skipped を検出して**check が red になる**。これは意図された挙動であり、「全 check が pass」という基準では成立しなくなる。

**docs-only PR の阻塞回避は未確定（実測済み・#170）**: 監査ジョブは現在必須ステータスチェックに設定済みのため、上記の red はマージを機械的に阻塞する。`workflow_dispatch` による回避策を実測したが、**阻塞は解消されなかった**:

- 実測（PR #174・docs-only・head `171402c`）: pull_request ランでは audit fail・verify/image-build skipped で BLOCKED。その後 `gh workflow run ci.yml --ref <branch> -f allow_skipped=true -f allow_skip_reason="<理由>"`（`actions/checkout` に ref がないため **`--ref <branch>` は必須**）で dispatch ランがフル CI として成功し、REST の check-runs 上では必須 4 context すべてに最新の success が存在した。
- しかし PR の `mergeStateStatus` は BLOCKED のまま不变（10 分以上待機しても同様）。GraphQL の `statusCheckRollup` には PR イベント run のチェックランのみが反映され、dispatch run のチェックランは rollup に含まれない。branch protection は PR に紐づくチェックランを評価するため、dispatch run の green では阻塞が解けない。
- 運用結論（恒久対策適用前の暫定）: **docs のみの PR は阻塞を回避できないため作成せず、docs 変更はコード変更を伴う PR に同梱する**。
- 恒久対策（2026-12-20 依頼者承認・#170/#154）: ci.yml に `push: branches: [main]` トリガーを追加した。docs-only PR は main へ fast-forward 取り込みされるため、push 後の run で PR の head SHA に PR 系チェック（gate→verify/image-build skip→run-audit が allow-skipped 判定なしで green になる PR イベント系の監査）が生成され、BLOCKED が解消される。フル CI の正本は pull_request イベント（squash マージでは head SHA が main に存在しないため push run は走らない）。**注意: push run の監査ジョブは skipped を合格に倒す opt-in を持たないため、docs-only PR のマージ可否は「PR 系の push run が green」を基準に判定する。** 検証手順と実測結果は #170 に記録。

意図的にスキップする場合のみ `workflow_dispatch` の `allow_skipped=true`（`allow_skip_reason` で理由）で合格へ倒すが、この経路は例外的な運用であり、監査ジョブのチェックが green になることのみを根拠にマージしてはならない（許容した旨はログとジョブサマリーに残る）。

AI レビュワー指名でゲートが CI を延期したランでも必須ジョブはスキップされるため、監査は不合格になります。これは「まだ CI が走っていない」状態の正しい表示であり、レビュー解決後に dispatch されたランで合格します。延期中のランの赤をマージ可否の判断材料にしないでください（判断基準は head SHA のフル CI green のまま）。

監査ジョブは必須ステータスチェックに設定済み（`required_status_checks` に追加済み・#170/#154 Q1=A）であり、失敗するとマージが機械的に阻塞される。

CI 判定ロジックの正本は `scripts/ci-gate.ts`、ワークフロー定義は `.github/workflows/ci.yml` と `.github/workflows/ci-review-poll.yml`。
