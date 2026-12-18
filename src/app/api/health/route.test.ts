// Issue #159(f): web liveness endpoint のテスト（DB 非接続）。
// liveness はプロセス存活のみを示すため、認証・DB・kill switch に依存せず
// 常に 200 を返すことを検証する。停止状態の監視は worker /health（503）が
// 担当するため、このルートが状態を評価しないこともここで固定する。
process.env.DATABASE_URL ??= 'postgres://localhost:5432/unit-test-unused';

import { describe, expect, it } from 'vitest';

const { GET } = await import('./route');

describe('GET /api/health liveness', () => {
  it('returns 200 with status live', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'live' });
  });

  it('evaluates no state: repeat calls stay 200 without auth or DB access', async () => {
    // 認証・DB・kill switch を一切参照しないルートであるため、
    // 繰り返し呼び出しでも常に 200（liveness と状態監視の分離を固定）。
    for (let i = 0; i < 3; i += 1) {
      const response = await GET();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'live' });
    }
  });
});