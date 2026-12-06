import { describe, expect, it } from 'vitest';
import {
  allowlistDigestOf,
  decideLlmPermission,
  isTransitionalAdminIdentity,
  mappingsDigestOf,
  resolveIdpRole,
  sanitizeIdpGroups,
  MAX_IDP_GROUPS,
  type MappingRow,
} from './llm-permissions';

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
});