import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  MAX_IDP_GROUP_LENGTH,
  MAX_IDP_GROUPS,
  MAX_IDP_GROUPS_TOTAL_BYTES,
  type LocalActor,
} from './auth';
import { ApiError } from './api';

// 上限の正本は auth.ts（セッション cookie の 'g' クレームと共有）。再エクスポートして互換を保つ。
export { MAX_IDP_GROUP_LENGTH, MAX_IDP_GROUPS, MAX_IDP_GROUPS_TOTAL_BYTES };

// Issue #48 Phase 1: IdPグループ→ロール→provider 利用許可の判定（fail-closed）。
// Task 起動時にのみ評価する。実行中セッションには後から影響させないため、
// 許可のたびにスナップショット（ダイジェスト）を role_permission_snapshots に残す。

export type LlmPermissionDenialReason =
  | 'missing_group_claim' // IdP トークンにグループクレームが無い
  | 'no_group_mapping' // グループは あるが 台帳にロールマッピングが無い
  | 'provider_not_allowed' // ロール×provider の許可行が無い（fail-closed）
  | 'no_idp_identity'; // IdP グループも過渡管理者身分も無い

export type LlmPermissionDecision = {
  allowed: boolean;
  role?: string;
  reason?: LlmPermissionDenialReason;
  snapshotId?: number;
  mappingsDigest?: string;
  allowlistDigest?: string;
  transitional?: boolean; // 過渡措置（管理者ログイン/開発用モック認証）由来の role 判定か
};

export type MappingRow = { groupId: string; role: string };
export type AllowlistRow = { role: string; provider: string; allowed: boolean };

// ダイジェストは行の並び順に依らない正規化（groupId 順にソート→JSON→sha256）。
export function mappingsDigestOf(rows: MappingRow[]): string {
  const normalized = rows
    .map((r) => ({ g: r.groupId, r: r.role }))
    .sort((a, b) => (a.g < b.g ? -1 : a.g > b.g ? 1 : 0));
  return sha256Json(normalized);
}

export function allowlistDigestOf(rows: AllowlistRow[]): string {
  const normalized = rows
    .map((r) => ({ a: r.allowed, p: r.provider, r: r.role }))
    .sort((x, y) => (x.r === y.r ? (x.p < y.p ? -1 : x.p > y.p ? 1 : 0) : x.r < y.r ? -1 : 1));
  return sha256Json(normalized);
}

function sha256Json(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// 台帳照合: IdPグループとマッピングの突合で最初に一致したロールを返す。
export function resolveIdpRole(groups: string[], mappings: MappingRow[]): string | null {
  for (const group of groups) {
    const match = mappings.find((m) => m.groupId === group);
    if (match) return match.role;
  }
  return null;
}

export type LlmPermissionOutcome = LlmPermissionDecision;

// 純粋な判定コア（DB 入力は呼び出し側がロード済みで渡す）。
// allowlistEntry が true のときだけ snapshot を要求する。
export function decideLlmPermission(input: {
  idpGroups?: string[]; // トークンにグループクレームがある（空配列もクレームあり）
  transitionalIdentity?: boolean; // 過渡措置の管理者身分（admin:<user> / local-developer）
  mappings: MappingRow[];
  allowlistEntry?: { role: string; provider: string; allowed: boolean } | null;
}): LlmPermissionOutcome {
  let role: string;
  let transitional = false;

  if (input.idpGroups !== undefined) {
    if (input.idpGroups.length === 0) {
      return { allowed: false, reason: 'missing_group_claim' };
    }
    const resolved = resolveIdpRole(input.idpGroups, input.mappings);
    if (!resolved) {
      return { allowed: false, reason: 'no_group_mapping' };
    }
    role = resolved;
  } else if (input.transitionalIdentity) {
    // Phase 1 の過渡措置: 管理者ログインと開発用モック認証は 'admin' として扱うが、
    // 許可リストは引き続き適用する（fail-closed は維持）。
    role = 'admin';
    transitional = true;
  } else {
    return { allowed: false, reason: 'no_idp_identity' };
  }

  if (!input.allowlistEntry || !input.allowlistEntry.allowed) {
    return { allowed: false, role, transitional, reason: 'provider_not_allowed' };
  }
  return { allowed: true, role, transitional };
}

export async function loadMappings(client: PoolClient): Promise<MappingRow[]> {
  const result = await client.query<{ group_id: string; role: string }>(
    'SELECT group_id, role FROM idp_group_mappings ORDER BY group_id',
  );
  return result.rows.map((r) => ({ groupId: r.group_id, role: r.role }));
}

export async function loadAllowlistEntry(
  client: PoolClient,
  role: string,
  provider: string,
): Promise<AllowlistRow | null> {
  const result = await client.query<{ role: string; provider: string; allowed: boolean }>(
    'SELECT role, provider, allowed FROM role_provider_allowlist WHERE role = $1 AND provider = $2',
    [role, provider],
  );
  const row = result.rows[0];
  return row ? { role: row.role, provider: row.provider, allowed: row.allowed } : null;
}

// 過渡措置の管理者身分か（auth.ts の admin:<username> と開発用 local-developer）。
export function isTransitionalAdminIdentity(actorId: string): boolean {
  return actorId === 'local-developer' || actorId.startsWith('admin:');
}

// 権限台帳管理 API の IdP アクター调用時の live 照合（レビュー指摘への修正）。
// セッションの role は古い値であり得るため、クレームと現在の台帳を突合して
// ロールを再評価する（台帳側の削除・マッピング変更は即時 403）。
// IdP 側でのユーザー→グループ剥奪はクレーム更新（再ログイン）まで検出不可能で、
// その window は #85（セッション失効）で追跡。過渡措置の管理者ログインは
// 人間のゲートで制御するため live 照合の対象外。
export async function requireIdpLedgerAccess(client: PoolClient, actor: LocalActor): Promise<void> {
  if (!actor.id.startsWith('idp:')) return;
  const mappings = await loadMappings(client);
  const role = resolveIdpRole(actor.idpGroups ?? [], mappings);
  if (role !== 'admin') {
    throw new ApiError(403, 'Current IdP role no longer permits ledger management');
  }
}

// 起動時の評価: 判定 → 許可ならダイジェスト算出＋スナップショット記録。
export async function evaluateLlmUse(
  client: PoolClient,
  actor: LocalActor,
  provider: string,
): Promise<LlmPermissionOutcome> {
  const mappings = await loadMappings(client);

  // role 解決だけ先に行し（許可リストの role キーを求めるため）、判定は純粋コアに委譲。
  let provisionalRole: string | undefined;
  if (actor.idpGroups !== undefined) {
    if (actor.idpGroups.length > 0) provisionalRole = resolveIdpRole(actor.idpGroups, mappings) ?? undefined;
  } else if (isTransitionalAdminIdentity(actor.id)) {
    provisionalRole = 'admin';
  }
  const entry = provisionalRole ? await loadAllowlistEntry(client, provisionalRole, provider) : null;

  const decision = decideLlmPermission({
    idpGroups: actor.idpGroups,
    transitionalIdentity: isTransitionalAdminIdentity(actor.id),
    mappings,
    allowlistEntry: entry,
  });
  if (!decision.allowed) return decision;

  const role = decision.role as string;

  const allowlistRows = (
    await client.query<{ role: string; provider: string; allowed: boolean }>(
      'SELECT role, provider, allowed FROM role_provider_allowlist ORDER BY role, provider',
    )
  ).rows.map((r) => ({ role: r.role, provider: r.provider, allowed: r.allowed }));

  const mappingsDigest = mappingsDigestOf(mappings);
  const allowlistDigest = allowlistDigestOf(allowlistRows);
  const snapshot = await client.query<{ id: string }>(
    `INSERT INTO role_permission_snapshots (role, mappings_digest, allowlist_digest)
     VALUES ($1, $2, $3) RETURNING id`,
    [role, mappingsDigest, allowlistDigest],
  );
  return {
    allowed: true,
    role,
    transitional: decision.transitional,
    snapshotId: Number(snapshot.rows[0].id),
    mappingsDigest,
    allowlistDigest,
  };
}

// 検証用: グループ値を安全な配列へ正規化（不正なものは除外・件数と総バイト数で切り詰め）。
// 総バイト予算はセッション cookie に 'g' クレームを収めるため（auth.ts の定数を共有）。
export function sanitizeIdpGroups(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return undefined;
  const groups: string[] = [];
  let totalBytes = 0;
  let truncated = false;
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > MAX_IDP_GROUP_LENGTH) continue;
    const bytes = Buffer.byteLength(trimmed);
    if (totalBytes + bytes > MAX_IDP_GROUPS_TOTAL_BYTES) {
      truncated = true;
      continue;
    }
    if (!groups.includes(trimmed)) groups.push(trimmed);
    totalBytes += bytes;
    if (groups.length >= MAX_IDP_GROUPS) break;
  }
  if (truncated) {
    // cookie 予算超過による黙った破棄を防ぐため明示ログを残す。
    console.warn('[oidc] idp groups truncated to session cookie budget', {
      kept: groups.length,
      budgetBytes: MAX_IDP_GROUPS_TOTAL_BYTES,
    });
  }
  return groups;
}
