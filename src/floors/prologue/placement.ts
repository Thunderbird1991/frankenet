// Placement model. Immutable, pure. Every strand is in exactly one position: a tray index or a slot.
import type { StrandId } from './judge';

export type Position = { kind: 'tray'; index: number } | { kind: 'slot'; slot: number };

export interface PlacementState {
  /** Length 8. Entry n-1 is the strand in Slot n, or null. */
  readonly slots: ReadonlyArray<StrandId | null>;
  /** Strands still in the tray, in display order. */
  readonly tray: readonly StrandId[];
}

export function initialState(trayOrder: readonly StrandId[]): PlacementState {
  return { slots: Object.freeze(new Array<StrandId | null>(8).fill(null)), tray: [...trayOrder] };
}

export function positionOf(s: PlacementState, id: StrandId): Position | null {
  const index = s.tray.indexOf(id);
  if (index >= 0) return { kind: 'tray', index };
  const slotIndex = s.slots.indexOf(id);
  if (slotIndex >= 0) return { kind: 'slot', slot: slotIndex + 1 };
  return null;
}

export function filledCount(s: PlacementState): number {
  let n = 0;
  for (const v of s.slots) if (v !== null) n += 1;
  return n;
}

export function isFull(s: PlacementState): boolean {
  return filledCount(s) === 8;
}

function validSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 1 && slot <= 8;
}

/** Puts `id` in `slot`. A filled target swaps: the displaced strand takes the origin of `id`. */
export function place(s: PlacementState, id: StrandId, slot: number): PlacementState {
  if (!validSlot(slot)) return s;
  const origin = positionOf(s, id);
  if (origin === null) return s;
  if (origin.kind === 'slot' && origin.slot === slot) return s;

  const slots = [...s.slots];
  const tray = [...s.tray];
  const displaced = slots[slot - 1] ?? null;

  if (origin.kind === 'tray') {
    tray.splice(origin.index, 1);
    if (displaced !== null) tray.splice(Math.min(origin.index, tray.length), 0, displaced);
  } else {
    slots[origin.slot - 1] = displaced;
  }
  slots[slot - 1] = id;
  return { slots, tray };
}

/** Drag from a slot to the tray. A strand already in the tray, or an unknown one, changes nothing. */
export function returnToTray(s: PlacementState, id: StrandId): PlacementState {
  const origin = positionOf(s, id);
  if (origin === null || origin.kind === 'tray') return s;
  const slots = [...s.slots];
  slots[origin.slot - 1] = null;
  return { slots, tray: [...s.tray, id] };
}
