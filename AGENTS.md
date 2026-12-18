<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Waritsu repository instructions

This repository uses Next.js 16 and is not assumed to match older Next.js conventions. Before changing Next.js application code, read the relevant local guide under `node_modules/next/dist/docs/` when dependencies are installed. Heed deprecation notices and verify APIs against the installed package rather than training-data assumptions.

## Source of truth

- Requirements: `docs/requirements.md`
- System and implementation design: `docs/design.md`
- Approved phase plan and gate definitions/state: `docs/development-phase-gates.md` (former name: development instructions / 開発指示書)
- Standing work guidelines (work rules, MUST invariants, prompts, report format): `docs/development-guidelines.md`
- Current status and evidence: `docs/development-progress.md`
- Repository conventions and commands: `README.md`
- Skill common contract and role boundaries: `docs/common-skill-specification.md`, `docs/role-responsibility-matrix.md`, `docs/overlap-and-conflict-review.md`

Do not silently change requirements, approval state, gate results, or production-readiness claims. Treat these documents as evidence; when they conflict, report the conflict and stop before acting on it unless the user explicitly resolves it.

## Work boundaries

- Start from the existing implementation and repository conventions; do not replace working code or reset unrelated work.
- Make the smallest complete change for the requested scope.
- Do not edit, expose, or commit secrets, `.env.local`, credentials, or production data.
- Do not contact live services or perform deployment, cost, billing, destructive database, or irreversible operations unless explicitly requested and authorized.
- Obtain human approval before changes that affect requirements, architecture, security, releases, or merge behavior.
- Separate facts, assumptions, proposals, decisions, and verification results in written outputs.

## Implementation workflow

1. Identify the requested outcome, acceptance criteria, target files, and approval state.
2. Read the relevant source-of-truth documents and existing tests before editing.
3. Check the worktree for unrelated changes. Protect them and avoid broad rewrites.
4. Implement the change and add or update focused tests for newly introduced or fixed behavior.
5. Run the smallest relevant validation command, then escalate to broader checks when the change warrants it.
6. Report changed files, commands and outcomes, remaining risks, and any required approval or handoff.

## Development guidelines

- Implement from a clear requirement or acceptance criterion. Keep the change focused on one goal and prefer small, independently valuable commits or pull requests.
- Preserve existing behavior unless the requirement explicitly changes it. Use the repository's conventions, helpers, types, and test structure rather than introducing a new pattern for a single change.
- Add or update tests in the same change. Cover the changed behavior, edge cases, failure paths, and relevant regressions; do not claim passing tests or build checks that were not run.
- Keep code, configuration, migrations, and documentation internally consistent. Update directly related documentation and operational instructions before reporting the work complete.
- Use secure-by-default behavior: validate untrusted input, enforce authorization, avoid secret logging or hardcoding, parameterize database access, and scan dependency or configuration changes for supply-chain risk.
- Separate implementation review from release approval. Never treat a code review, CI pass, or automated check as a substitute for the explicitly authorized approval required by this repository.
- Include a rollback or recovery consideration for stateful, migration, security, deployment, or externally visible changes. Prefer reversible changes and controlled rollout mechanisms.
- Treat review feedback and test failures as evidence. Reproduce the issue, fix the root cause, and verify that focused and related checks remain green.

## Review guidelines

- Review the correct base-to-head diff, not an assumed or stale branch. Confirm the purpose, scope, acceptance criteria, tests, and risk areas before commenting.
- Prioritize blockers by impact: correctness and security over style, and maintainability and performance over preference. Label feedback clearly so the author can distinguish blocking issues from suggestions.
- A useful review checks requirements, design, data flow, authorization, error handling, logging, test coverage, concurrency, backward compatibility, observability, documentation, and rollback/recovery.
- Keep reviews constructive and specific. Explain the risk or failing invariant, refer to an exact code path or requirement, and propose an actionable alternative when possible.
- Do not broaden scope by silently changing unrelated code. Follow-up suggestions outside the current PR should be tracked as separate work, not folded into an already-approved design.
- Resolve all blocking findings and re-review material changes before approval. Any substantial code change after review invalidates the prior approval until the updated diff is checked again.
- Automated checks supplement but do not replace human review. Verify CI, build, tests, security scans, branch protection, and comment resolution before merge.
- Protect the merge gate: only the authorized requester decides whether to merge. Review approval is not itself merge authority.

## Validation

Use the scripts in `package.json` as the default runner.

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run test:integration`
- `npm run test:e2e`
- `npm run test:skills` (for changes under `.github/skills/` or the shared skill documents)

Do not report a validation that was not run. Use exact pass/fail and relevant environment limitations.

## Repository and Git workflow

- Keep changes scoped to the current branch.
- Prefer existing package-manager, scaffold, refactoring, test, and formatting tools.
- Use `git diff --check` for basic whitespace validation.
- Use `.github/skills/pr-workflow/SKILL.md` for PR creation and merge work; merging requires explicit approval from the requester.
- When the main purpose of the task is a specific responsibility, use the matching skill file `.github/skills/<name>/SKILL.md`:
  - `requirements-engineer`: requirements analysis, requirement definitions, acceptance criteria, traceability
  - `software-architect`: system design, architecture options, ADRs, non-functional design
  - `software-engineer`: detailed design, feature implementation, unit tests, developer docs
  - `principal-software-engineer`: complex implementation problems, code quality, performance, technical debt
  - `qa-engineer`: test strategy, test design, quality verification, defect management, release quality
  - `project-manager`: project plans, progress, dependencies, risks, RAID, stakeholder coordination
  - `product-manager`: product vision, customer value, roadmap, prioritization, success metrics
  - `cto`: technology strategy, technology selection, architecture governance, technology risk
  - `pmo`: management standards, governance, change control, portfolio reporting, auditability
  - `escalation-engineer`: high-impact or hard-to-reproduce incidents, root cause analysis, escalation material
  - `pr-workflow`: PR creation → review gate → CI → squash merge → branch removal, and milestone title/description conventions (see above)

## Reference frameworks

The repository-specific rules above take precedence. The following official practices inform them:

- Microsoft Engineering Fundamentals, Pull Requests: <https://microsoft.github.io/code-with-engineering-playbook/code-reviews/pull-requests/>
- Microsoft Security Development Lifecycle: <https://learn.microsoft.com/en-us/compliance/assurance/assurance-microsoft-security-development-lifecycle>
- Microsoft Azure Well-Architected secure development lifecycle: <https://learn.microsoft.com/en-us/azure/well-architected/security/secure-development-lifecycle>
- Microsoft Azure Repos branch and review policies: <https://learn.microsoft.com/en-us/azure/devops/repos/git/secure-repositories-pull-requests>
- GitHub pull request review and protected branch practices: <https://docs.github.com/en/pull-requests/reference/pull-request-reviews>
- Google Engineering Practices, small changes and reviewer feedback: <https://google.github.io/eng-practices/review/>
- NIST Secure Software Development Framework: <https://csrc.nist.gov/pubs/sp/800/218/final>
- OWASP Secure Code Review: <https://cheatsheetseries.owasp.org/cheatsheets/Secure_Code_Review_Cheat_Sheet.html>
