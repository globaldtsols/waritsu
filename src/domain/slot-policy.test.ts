import { describe, expect, it } from 'vitest';
import { assertSlotCanBeReserved, assertSlotNumber } from './slot-policy';

describe('slot policy', () => {
  it('rejects a sixth slot at the domain boundary', () => {
    expect(() => assertSlotNumber(6)).toThrow('between 1 and 5');
  });

  it('keeps a slot occupied until its session is explicitly released', () => {
    expect(() => assertSlotCanBeReserved(2, [{ slotId: 2, releasedAt: null }])).toThrow(
      'already has an unreleased session',
    );
  });

  it('allows a reservation after termination has been recorded', () => {
    expect(() =>
      assertSlotCanBeReserved(2, [{ slotId: 2, releasedAt: new Date() }]),
    ).not.toThrow();
  });
});
