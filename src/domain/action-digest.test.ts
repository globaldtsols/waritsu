import { describe, expect, it } from 'vitest';
import { actionDigest } from './action-digest';

describe('actionDigest', () => {
  it('is stable for key order and changes with arguments or tool version', () => {
    const base = actionDigest('mock_ticket_update', 1, { ticketId: 'DEMO-101', status: 'done' });
    expect(actionDigest('mock_ticket_update', 1, { status: 'done', ticketId: 'DEMO-101' })).toBe(base);
    expect(actionDigest('mock_ticket_update', 1, { ticketId: 'DEMO-102', status: 'done' })).not.toBe(base);
    expect(actionDigest('mock_ticket_update', 2, { ticketId: 'DEMO-101', status: 'done' })).not.toBe(base);
  });
});
