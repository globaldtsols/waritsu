export const MAX_AGENT_SLOTS = 5;

export type Reservation = {
  slotId: number;
  releasedAt: Date | null;
};

export function assertSlotNumber(slotNumber: number): void {
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > MAX_AGENT_SLOTS) {
    throw new Error(`Slot number must be between 1 and ${MAX_AGENT_SLOTS}`);
  }
}

export function assertSlotCanBeReserved(
  slotNumber: number,
  reservations: Reservation[],
): void {
  assertSlotNumber(slotNumber);
  if (reservations.some((reservation) => reservation.slotId === slotNumber && reservation.releasedAt === null)) {
    throw new Error(`Slot ${slotNumber} already has an unreleased session`);
  }
}
