import { describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import {
  allowlistDigestOf,
  decideLlmPermission,
  isTransitionalAdminIdentity,
  mappingsDigestOf,
  requireIdpLedgerAccess,
  resolveIdpRole,
  sanitizeIdpGroups,
  MAX_IDP_GROUPS,
  MAX_IDP_GROUPS_TOTAL_BYTES,
  type MappingRow,
} from './llm-permissions';
import { ApiError } from './api';
import type { LocalActor } from './auth';

const MAPPINGS: MappingRow[] = [
  { groupId: 'RMG_Waritsu_admin', role: 'admin' },
  { groupId: 'RMG_ProjectX', role: 'admin' },
];

describe('permission digests', () => {
  it('is stable regardless of row order', () => {
    const a = mappingsDigestOf(MAPPINGS);
    const b = mappingsDigestOf([...MAPPINGS].reverse());
    expect(a).toBe(b);
  });

  it('changes when a mapping changes', () => {
    const base = mappingsDigestOf(MAPPINGS);
    expect(mappingsDigestOf([{ groupId: 'RMG_Waritsu_admin', role: 'admin' }])).not.toBe(base);
  });

  it('allowlist digest is stable and order-independent', () => {
    const a = allowlistDigestOf([
      { role: 'admin', provider: 'mock', allowed: true },
      { role: 'admin', provider: 'strata_onprem', allowed: true },
    ]);
    const b = allowlistDigestOf([
      { role: 'admin', provider: 'strata_onprem', allowed: true },
      { role: 'admin', provider: 'mock', allowed: true },
    ]);
    expect(a).toBe(b);
    const c = allowlistDigestOf([{ role: 'admin', provider: 'mock', allowed: false }]);
    expect(c).not.toBe(a);
  });
});

describe('resolveIdpRole', () => {
  it('returns the role of the first group that matches the ledger', () => {
    expect(resolveIdpRole(['Unknown', 'RMG_ProjectX'], MAPPINGS)).toBe('admin');
  });

  it('returns null when no group maps', () => {
    expect(resolveIdpRole(['OtherGroup'], MAPPINGS)).toBeNull();
  });
});

describe('decideLlmPermission (fail-closed)', () => {
  it('allows a mapped group when the provider is allowlisted', () => {
    const decision = decideLlmPermission({
      idpGroups: ['RMG_Waritsu_admin'],
      mappings: MAPPINGS,
      allowlistEntry: { role: 'admin', provider: 'mock', allowed: true },
    });
    expect(decision).toMatchObject({ allowed: true, role: 'admin', transitional: false });
  });

  it('denies an unmapped group even if the provider is allowlisted', () => {
    const decision = decideLlmPermission({
      idpGroups: ['RandomGroup'],
      mappings: MAPPINGS,
      allowlistEntry: { role: 'admin', provider: 'mock', allowed: true },
    });
    expect(decision).toMatchObject({ allowed: false, reason: 'no_group_mapping' });
  });

  it('denies a missing (empty) group claim', () => {
    const decision = decideLlmPermission({
      idpGroups: [],
      mappings: MAPPINGS,
      allowlistEntry: { role: 'admin', provider: 'mock', allowed: true },
    });
    expect(decision).toMatchObject({ allowed: false, reason: 'missing_group_claim' });
  });

  it('denies when there is no IdP identity at all', () => {
    const decision = decideLlmPermission({ mappings: MAPPINGS });
    expect(decision).toMatchObject({ allowed: false, reason: 'no_idp_identity' });
  });

  it('treats transitional admin identities as role admin, still allowlist-bound', () => {
    const allowed = decideLlmPermission({
      transitionalIdentity: true,
      mappings: MAPPINGS,
      allowlistEntry: { role: 'admin', provider: 'mock', allowed: true },
    });
    expect(allowed).toMatchObject({ allowed: true, role: 'admin', transitional: true });
    const denied = decideLlmPermission({
      transitionalIdentity: true,
      mappings: MAPPINGS,
      allowlistEntry: null,
    });
    expect(denied).toMatchObject({ allowed: false, reason: 'provider_not_allowed' });
  });

  it('denies when the allowlist row is absent or explicitly false', () => {
    const absent = decideLlmPermission({
      idpGroups: ['RMG_Waritsu_admin'],
      mappings: MAPPINGS,
      allowlistEntry: null,
    });
    expect(absent).toMatchObject({ allowed: false, reason: 'provider_not_allowed', role: 'admin' });
    const falseRow = decideLlmPermission({
      idpGroups: ['RMG_Waritsu_admin'],
      mappings: MAPPINGS,
      allowlistEntry: { role: 'admin', provider: 'genspark_manual', allowed: false },
    });
    expect(falseRow).toMatchObject({ allowed: false, reason: 'provider_not_allowed' });
  });
});

describe('isTransitionalAdminIdentity', () => {
  it('covers the local developer and admin: prefixed accounts only', () => {
    expect(isTransitionalAdminIdentity('local-developer')).toBe(true);
    expect(isTransitionalAdminIdentity('admin:admin')).toBe(true);
    expect(isTransitionalAdminIdentity('idp:alice')).toBe(false);
    expect(isTransitionalAdminIdentity('operator-1')).toBe(false);
  });
});

describe('sanitizeIdpGroups', () => {
  it('returns undefined for a missing or non-array claim', () => {
    expect(sanitizeIdpGroups(undefined)).toBeUndefined();
    expect(sanitizeIdpGroups('single')).toBeUndefined();
    expect(sanitizeIdpGroups(null)).toBeUndefined();
  });

  it('drops invalid entries, trims, dedupes and caps at the maximum', () => {
    const input = [' RMG_Waritsu_admin ', 'RMG_Waritsu_admin', 42, '', null, ...Array.from({ length: MAX_IDP_GROUPS + 5 }, (_, i) => `g${i}`)];
    const result = sanitizeIdpGroups(input);
    expect(result).toBeDefined();
    expect(result!.length).toBeLessThanOrEqual(MAX_IDP_GROUPS);
    expect(result![0]).toBe('RMG_Waritsu_admin');
    expect(new Set(result).size).toBe(result!.length);
  });

  it('caps the total byte size so the session cookie stays within browser limits', () => {
    // 128 バイトのグループを並べると件数上限（50×128=6400B）を超える。
    // バイト予算で切り詰め、予算を超えないことを確認する。
    const input = Array.from({ length: MAX_IDP_GROUPS }, (_, i) => `g${i}-`.padEnd(128, 'x'));
    const result = sanitizeIdpGroups(input);
    expect(result).toBeDefined();
    const totalBytes = result!.reduce((sum, group) => sum + Buffer.byteLength(group), 0);
    expect(totalBytes).toBeLessThanOrEqual(MAX_IDP_GROUPS_TOTAL_BYTES);
    expect(result!.length).toBeLessThan(MAX_IDP_GROUPS);
  });

  it('keeps multi-byte groups within the byte budget (UTF-8 counts as multiple bytes)', () => {
    const input = Array.from({ length: MAX_IDP_GROUPS }, () => 'グループ'.repeat(20)); // 各 180B
    const result = sanitizeIdpGroups(input);
    const totalBytes = result!.reduce((sum, group) => sum + Buffer.byteLength(group), 0);
    expect(totalBytes).toBeLessThanOrEqual(MAX_IDP_GROUPS_TOTAL_BYTES);
  });
});

describe('requireIdpLedgerAccess (live 照合)', () => {
  const mappingClient = {
    query: async (sql: string) => {
      if (sql.includes('idp_group_mappings')) {
        return { rows: [{ group_id: 'RMG_Waritsu_admin', role: 'admin' }] };
      }
      return { rows: [] };
    },
  } as unknown as PoolClient;

  it('allows an IdP actor whose current groups still resolve to admin', async () => {
    const actor = { id: 'idp:alice@example.com', role: 'approver', idpGroups: ['RMG_Waritsu_admin'] } as LocalActor;
    await expect(requireIdpLedgerAccess(mappingClient, actor)).resolves.toBeUndefined();
  });

  it('rejects when the session claim no longer resolves to admin in the ledger', async () => {
    const actor = { id: 'idp:alice@example.com', role: 'approver', idpGroups: ['OtherGroup'] } as LocalActor;
    await expect(requireIdpLedgerAccess(mappingClient, actor)).rejects.toMatchObject({
      status: 403,
    });
    await expect(requireIdpLedgerAccess(mappingClient, actor)).rejects.toBeInstanceOf(ApiError);
  });

  it('rejects an IdP actor without any group claim', async () => {
    const actor = { id: 'idp:alice@example.com', role: 'approver' } as LocalActor;
    await expect(requireIdpLedgerAccess(mappingClient, actor)).rejects.toBeInstanceOf(ApiError);
  });

  it('does not live-check transitional admin identities (human-gated)', async () => {
    const actor = { id: 'admin:admin', role: 'approver' } as LocalActor;
    await expect(requireIdpLedgerAccess(mappingClient, actor)).resolves.toBeUndefined();
    const mockActor = { id: 'local-developer', role: 'approver' } as LocalActor;
    await expect(requireIdpLedgerAccess(mappingClient, mockActor)).resolves.toBeUndefined();
  });
});
