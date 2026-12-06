-- Issue #48 Phase 1: IdPグループ→ロール→LLM（provider）利用許可マッピング
-- 設計: docs/design.md §7（2026-12-06 承認・PO判断コメント 7453051866）
-- fail-closed: 台帳/許可リストに無い組み合わせは Task 起動時に拒否する。
-- 台帳変更は監査（idp_group_mapping_changed / role_provider_allowlist_changed）で前後値を記録。

-- IdPグループ→ロールの台帳（Phase 1 は role='admin' のみ）
CREATE TABLE IF NOT EXISTS idp_group_mappings (
  group_id   TEXT PRIMARY KEY,
  role       TEXT NOT NULL CHECK (role = 'admin'),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT,
  updated_at TIMESTAMPTZ
);

-- ロール×provider の利用許可リスト（fail-closed: 行が無い=拒否）
CREATE TABLE IF NOT EXISTS role_provider_allowlist (
  role       TEXT NOT NULL,
  provider   TEXT NOT NULL,
  allowed    BOOLEAN NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (role, provider)
);

-- 起動時点の許可設定スナップショット（実行中セッションには後から影響させない）
CREATE TABLE IF NOT EXISTS role_permission_snapshots (
  id               BIGSERIAL PRIMARY KEY,
  role             TEXT NOT NULL,
  mappings_digest  TEXT NOT NULL,
  allowlist_digest TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- PO承認済み初期グループ: RMG_Waritsu_admin → admin
INSERT INTO idp_group_mappings (group_id, role, created_by)
VALUES ('RMG_Waritsu_admin', 'admin', 'seed:issue-48')
ON CONFLICT (group_id) DO NOTHING;

-- 初期許可: mock と strata_onprem のみ（それ以外は拒否）
INSERT INTO role_provider_allowlist (role, provider, allowed, updated_by)
VALUES ('admin', 'mock', true, 'seed:issue-48'),
       ('admin', 'strata_onprem', true, 'seed:issue-48')
ON CONFLICT (role, provider) DO NOTHING;
