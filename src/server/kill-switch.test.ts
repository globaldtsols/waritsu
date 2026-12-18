// Issue #159(b): kill switch の共有ストレージ評価の単体テスト。
// DB は fake query 関数を注入して代用する（実 DB には接続しない）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { killSwitchActive, killSwitchHalted, type KillSwitchQuery } from './kill-switch';

const ORIGINAL_ENV = process.env.AGENTSTACK_KILL_SWITCH;

afterEach(() => {
  if (ORIGINAL_ENV === undefined) delete process.env.AGENTSTACK_KILL_SWITCH;
  else process.env.AGENTSTACK_KILL_SWITCH = ORIGINAL_ENV;
  vi.restoreAllMocks();
});

function fakeQuery(rows: Array<{ active: boolean }> | null): KillSwitchQuery {
  return vi.fn(async () => (rows === null ? { rows: [] } : { rows }));
}

describe('killSwitchHalted（env オーバーライド）', () => {
  it('env=1|true なら DB 読取りなしで停止', async () => {
    const query = fakeQuery([{ active: false }]);
    process.env.AGENTSTACK_KILL_SWITCH = '1';
    await expect(killSwitchHalted(query)).resolves.toBe(true);
    process.env.AGENTSTACK_KILL_SWITCH = 'true';
    await expect(killSwitchHalted(query)).resolves.toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it('env は「常に停止」のみ: env だけでは DB フラグの解除を妨げない', async () => {
    // env 未設定 + DB false → 稼働
    delete process.env.AGENTSTACK_KILL_SWITCH;
    await expect(killSwitchHalted(fakeQuery([{ active: false }]))).resolves.toBe(false);
  });
});

describe('killSwitchHalted（共有ストレージ）', () => {
  it('env 未設定時: DB フラグ active=true なら停止', async () => {
    delete process.env.AGENTSTACK_KILL_SWITCH;
    const query = fakeQuery([{ active: true }]);
    await expect(killSwitchHalted(query)).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith('SELECT active FROM kill_switch_state WHERE id = TRUE');
  });

  it('DB フラグ active=false（または行なし）なら稼働', async () => {
    delete process.env.AGENTSTACK_KILL_SWITCH;
    await expect(killSwitchHalted(fakeQuery([{ active: false }]))).resolves.toBe(false);
    await expect(killSwitchHalted(fakeQuery(null))).resolves.toBe(false);
  });

  it('DB 読取り失敗は fail-closed（停止側）に倒す', async () => {
    delete process.env.AGENTSTACK_KILL_SWITCH;
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing: KillSwitchQuery = vi.fn(async () => {
      throw new Error('connection terminated');
    });
    await expect(killSwitchHalted(failing)).resolves.toBe(true);
    expect(consoleSpy).toHaveBeenCalled();
  });
});

describe('killSwitchActive（後方互換）', () => {
  it('1|true だけを発動とみなす', () => {
    process.env.AGENTSTACK_KILL_SWITCH = '1';
    expect(killSwitchActive()).toBe(true);
    process.env.AGENTSTACK_KILL_SWITCH = 'true';
    expect(killSwitchActive()).toBe(true);
    process.env.AGENTSTACK_KILL_SWITCH = 'TRUE';
    expect(killSwitchActive()).toBe(false);
    process.env.AGENTSTACK_KILL_SWITCH = 'yes';
    expect(killSwitchActive()).toBe(false);
    delete process.env.AGENTSTACK_KILL_SWITCH;
    expect(killSwitchActive()).toBe(false);
  });
});