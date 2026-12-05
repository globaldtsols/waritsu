// Issue #36 Tier0: 実行 lease/fencing の起動時検証（設計 §8 数式 1〜5）と
// テストフック env ゲート（設計 §9）の単体テスト。
//
// 数式（設計 §8）:
//  1) 0 < L*1000 <= 3_600_000                     (L = LEASE_SECONDS)
//  2) H > 0 かつ 4*H <= L*1000                    (H = HEARTBEAT_MS)
//  3) C >= L*1000                                 (C = ATTEMPT_DEADLINE_MS)
//  4) C >= 4*P + 30_000（テストフックゲート時のみ C > P へ緩和）(P = TIMEOUT_MS)
//  5) tick >= C + 30_000                          (tick = TICK_DEADLINE_MS)
import { beforeAll, describe, expect, it } from 'vitest';

const BASE_ENV: Record<string, string> = {
  // db.ts は import 時に DATABASE_URL を要求するが、本テストは DB に接続しない。
  DATABASE_URL: 'postgresql://unit-test:unit-test@127.0.0.1:5/agentstack_unit_test',
  AGENTSTACK_STRATA_BASE_URL: 'http://127.0.0.1:9',
  AGENTSTACK_STRATA_API_KEY: 'test-key',
  AGENTSTACK_STRATA_MODEL: 'test-model',
  AGENTSTACK_STRATA_DRIVER_MAIN: 'false',
};

type RuntimeConfigMod = typeof import('./strata-runtime');
let mod: RuntimeConfigMod;

beforeAll(async () => {
  process.env.DATABASE_URL = BASE_ENV.DATABASE_URL;
  process.env.AGENTSTACK_STRATA_DRIVER_MAIN = 'false';
  mod = await import('./strata-runtime');
});

function cfg(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return mod.runtimeConfig({ ...BASE_ENV, ...overrides } as NodeJS.ProcessEnv);
}

describe('runtimeConfig defaults (Issue #36 Tier0)', () => {
  it('uses design defaults L=40s, H=10s, C=150s, tick=180s, autoReclaim=off', () => {
    const c = cfg();
    expect(c.leaseSeconds).toBe(40);
    expect(c.heartbeatMs).toBe(10_000);
    expect(c.attemptDeadlineMs).toBe(150_000);
    expect(c.tickDeadlineMs).toBe(180_000);
    expect(c.autoReclaim).toBe('off');
  });

  it('no longer requires timeout < lease (extension semantics: L is extension width)', () => {
    // 旧検証 (timeoutMs >= leaseSeconds*1000 → throw) は削除済みであること。
    // ※ L=20 は式 2 満たすため H=5000 を明示（既定 10000 だと 4H>20000 で別理由 throw）。
    expect(() => cfg({
      AGENTSTACK_STRATA_TIMEOUT_MS: '30000',
      AGENTSTACK_STRATA_LEASE_SECONDS: '20',
      AGENTSTACK_STRATA_HEARTBEAT_MS: '5000',
    })).not.toThrow();
  });
});

describe('runtimeConfig startup validation formulas (§8)', () => {
  // formula 1: 0 < L*1000 <= 3_600_000
  it('rejects lease seconds 0 and negative', () => {
    expect(() => cfg({ AGENTSTACK_STRATA_LEASE_SECONDS: '0' })).toThrow();
    expect(() => cfg({ AGENTSTACK_STRATA_LEASE_SECONDS: '-1' })).toThrow();
  });

  it('rejects lease seconds above DB CHECK bound (3601) and accepts 3600', () => {
    expect(() => cfg({
      AGENTSTACK_STRATA_LEASE_SECONDS: '3601',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '3601000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '3631000',
    })).toThrow();
    expect(() => cfg({
      AGENTSTACK_STRATA_LEASE_SECONDS: '3600',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '3600000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '3630000',
    })).not.toThrow();
  });

  // formula 2: H > 0 and 4H <= L*1000 (equality allowed)
  it('rejects non-positive heartbeat and 4H > L*1000; accepts equality 4H = L*1000', () => {
    expect(() => cfg({ AGENTSTACK_STRATA_HEARTBEAT_MS: '0' })).toThrow();
    expect(() => cfg({ AGENTSTACK_STRATA_HEARTBEAT_MS: '10001' })).toThrow(); // 4H=40004 > 40000
    expect(() => cfg({ AGENTSTACK_STRATA_HEARTBEAT_MS: '10000' })).not.toThrow(); // 4H=40000 = 40000
    expect(() => cfg({
      AGENTSTACK_STRATA_LEASE_SECONDS: '2',
      AGENTSTACK_STRATA_HEARTBEAT_MS: '500',
    })).not.toThrow(); // drill dimension equality: 4*500 = 2*1000
  });

  // formula 3: C >= L*1000 (equality allowed)
  it('enforces attempt deadline >= lease width, equality ok', () => {
    expect(() => cfg({
      AGENTSTACK_STRATA_TIMEOUT_MS: '2000',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '40000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '70000',
    })).not.toThrow(); // C = L*1000 equality (L=40 default)
    expect(() => cfg({
      AGENTSTACK_STRATA_TIMEOUT_MS: '2000',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '39999',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '69999',
    })).toThrow(); // C < L*1000
  });

  // formula 4 (no gate): C >= 4P + 30000 (equality allowed)
  it('enforces attempt deadline >= 4*provider timeout + 30s without test-hook gate', () => {
    // defaults P=30000 → C >= 150000
    expect(() => cfg({ AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '149999' })).toThrow();
    expect(() => cfg({ AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '150000' })).not.toThrow();
  });

  // formula 4 relaxed with gate: only P < C
  it('relaxes formula 4 to provider_timeout < C when test-hook gate enabled, but keeps 1-3 and 5', () => {
    const drill = {
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      AGENTSTACK_STRATA_TIMEOUT_MS: '1000',
      AGENTSTACK_STRATA_HEARTBEAT_MS: '500',
      AGENTSTACK_STRATA_LEASE_SECONDS: '2',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '6000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '36000',
    };
    expect(() => cfg(drill)).not.toThrow();
    expect(() => cfg({ ...drill, AGENTSTACK_STRATA_TIMEOUT_MS: '6000' })).toThrow(); // P < C strict
    // 数式 5 は緩和されない: tick < C + 30000 はゲート下でも reject
    expect(() => cfg({ ...drill, AGENTSTACK_STRATA_TICK_DEADLINE_MS: '35999' })).toThrow();
    // 数式 2 も緩和されない: 4H > L*1000 はゲート下でも reject
    expect(() => cfg({ ...drill, AGENTSTACK_STRATA_HEARTBEAT_MS: '501' })).toThrow();
  });

  // formula 5: tick >= C + 30000 (equality allowed)
  it('enforces tick deadline >= attempt deadline + 30s', () => {
    expect(() => cfg({
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '150000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '179999',
    })).toThrow();
    expect(() => cfg({
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '150000',
      AGENTSTACK_STRATA_TICK_DEADLINE_MS: '180000',
    })).not.toThrow();
  });
});

describe('AGENTSTACK_STRATA_AUTO_RECLAIM (§7)', () => {
  it('defaults to off, accepts read, rejects anything else at startup', () => {
    expect(cfg().autoReclaim).toBe('off');
    expect(cfg({ AGENTSTACK_STRATA_AUTO_RECLAIM: 'off' }).autoReclaim).toBe('off');
    expect(cfg({ AGENTSTACK_STRATA_AUTO_RECLAIM: 'read' }).autoReclaim).toBe('read');
    expect(() => cfg({ AGENTSTACK_STRATA_AUTO_RECLAIM: 'yes' })).toThrow();
    expect(() => cfg({ AGENTSTACK_STRATA_AUTO_RECLAIM: 'force' })).toThrow();
  });
});

describe('test-hook env gate (§9, B5)', () => {
  it('rejects startup when hook env is set without the gate', () => {
    expect(() => cfg({ AGENTSTACK_WORKER_TEST_HANG_MS: '5' })).toThrow();
    expect(() => cfg({
      AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS: '5',
    })).toThrow();
  });

  it('allows hook env with gate on loopback baseUrl under non-production NODE_ENV', () => {
    expect(() => cfg({
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      AGENTSTACK_WORKER_TEST_HANG_MS: '5',
    })).not.toThrow();
  });

  it('rejects gate in production', () => {
    expect(() => cfg({
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      NODE_ENV: 'production',
    })).toThrow();
  });

  it('rejects gate with non-loopback strata baseUrl', () => {
    expect(() => cfg({
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      AGENTSTACK_STRATA_BASE_URL: 'https://strata.example.com',
    })).toThrow();
  });
});

describe('CF-Access service token config (Issue #40 決定①)', () => {
  it('defaults to empty service token fields when unset', () => {
    const c = cfg();
    expect(c.accessClientId).toBe('');
    expect(c.accessClientSecret).toBe('');
  });

  it('accepts both fields set together', () => {
    const c = cfg({
      AGENTSTACK_STRATA_ACCESS_CLIENT_ID: 'client-id',
      AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET: 'client-secret',
    });
    expect(c.accessClientId).toBe('client-id');
    expect(c.accessClientSecret).toBe('client-secret');
  });

  it('rejects partial configuration fail-closed (id only / secret only / whitespace-only pair is unset)', () => {
    expect(() => cfg({ AGENTSTACK_STRATA_ACCESS_CLIENT_ID: 'client-id' })).toThrow(/must be set together/);
    expect(() => cfg({ AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET: 'client-secret' })).toThrow(/must be set together/);
    expect(() => cfg({
      AGENTSTACK_STRATA_ACCESS_CLIENT_ID: '   ',
      AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET: '  x  ',
    })).toThrow(/must be set together/);
  });
});

describe('runtimeConfig DB overrides (Issue #94 管理画面設定)', () => {
  function cfgWithDb(dbSettings: Parameters<typeof mod.runtimeConfig>[1] = {}) {
    return mod.runtimeConfig(BASE_ENV as NodeJS.ProcessEnv, dbSettings);
  }

  it('DB settings override env per key', () => {
    const c = cfgWithDb({
      baseUrl: 'http://127.0.0.1:8',
      apiKey: 'db-key',
      model: 'db-model',
      timeoutMs: 20_000,
    });
    expect(c.baseUrl).toBe('http://127.0.0.1:8');
    expect(c.apiKey).toBe('db-key');
    expect(c.model).toBe('db-model');
    expect(c.timeoutMs).toBe(20_000);
  });

  it('falls back to env for keys not set in DB', () => {
    const c = cfgWithDb({ model: 'db-model' });
    expect(c.baseUrl).toBe(BASE_ENV.AGENTSTACK_STRATA_BASE_URL);
    expect(c.apiKey).toBe(BASE_ENV.AGENTSTACK_STRATA_API_KEY);
    expect(c.model).toBe('db-model');
  });

  it('DB-provided Access token pair also passes the together check', () => {
    const c = cfgWithDb({ accessClientId: 'db-id', accessClientSecret: 'db-secret' });
    expect(c.accessClientId).toBe('db-id');
    expect(c.accessClientSecret).toBe('db-secret');
  });

  it('still fails closed when the merged Access pair is partial (DB id + env secret is fine, DB id alone fails)', () => {
    // env 側に secret があり DB で id を上書きする場合：合成は両方ありなので通る。
    expect(() => cfgWithDb({ accessClientId: 'db-id' })).toThrow();
    const envWithSecret: Record<string, string> = {
      ...BASE_ENV,
      AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET: 'env-secret',
    };
    const withEnvSecret = mod.runtimeConfig(envWithSecret as NodeJS.ProcessEnv, { accessClientId: 'db-id' });
    expect(withEnvSecret.accessClientId).toBe('db-id');
    expect(withEnvSecret.accessClientSecret).toBe('env-secret');
  });

  it('empty dbSettings keeps the legacy env-only behavior', () => {
    const c = cfgWithDb({});
    expect(c.baseUrl).toBe(BASE_ENV.AGENTSTACK_STRATA_BASE_URL);
    expect(c.timeoutMs).toBe(30_000);
  });
});
