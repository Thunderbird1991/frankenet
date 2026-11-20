import { PROLOGUE_CONFIG } from './config';
import type { FlashMode } from './deps';
import { T568B_PINS, type StrandId } from './judge';
import { isFull, positionOf, type PlacementState } from './placement';
import type { ProloguePhase } from './phase';
import { PROLOGUE_TEXT } from './strings';

export interface StrandView {
  readonly id: StrandId;
  /** Exact T568B spelling, for example "White/Orange". */
  readonly label: string;
  readonly spriteUrl: string;
  /** Outline plus the text "selected". */
  readonly selected: boolean;
  readonly accessibleName: string;
}

export interface SlotView {
  /** 1 to 8, always shown as text. */
  readonly slot: number;
  readonly strand: StrandView | null;
  /** Filled: a faint glow. */
  readonly glow: boolean;
  /** Icon plus the text "wrong". */
  readonly wrong: boolean;
  /** red = strobe mode, pulse = pulse mode, none under reduced motion. */
  readonly flash: 'none' | 'red' | 'pulse';
  readonly accessibleName: string;
}

export interface BoardView {
  readonly tray: readonly StrandView[];
  readonly slots: readonly SlotView[];
  /** `percent` is set only while crimping. */
  readonly lever: { readonly visible: boolean; readonly percent: number | null };
  readonly phase: ProloguePhase;
}

export interface BoardViewInput {
  state: PlacementState;
  selection: StrandId | null;
  wrongPins: readonly number[];
  phase: ProloguePhase;
  holdPercent: number | null;
  flashMode: FlashMode;
  reducedMotion: boolean;
}

export function strandLabel(id: StrandId): string {
  return T568B_PINS[id - 1] as string;
}

function strandView(i: BoardViewInput, id: StrandId): StrandView {
  const pos = positionOf(i.state, id);
  const where = pos !== null && pos.kind === 'slot' ? PROLOGUE_TEXT.slotLabel(pos.slot) : PROLOGUE_TEXT.trayLabel;
  const selected = i.selection === id;
  const label = strandLabel(id);
  return {
    id,
    label,
    spriteUrl: PROLOGUE_CONFIG.sprites.baseUrl + (PROLOGUE_CONFIG.sprites.files[id - 1] as string),
    selected,
    accessibleName: `${label} strand, ${where}${selected ? `, ${PROLOGUE_TEXT.selected}` : ''}`,
  };
}

/** Pure. Everything the DOM board needs, so the DOM holds no rules. */
export function buildBoardView(i: BoardViewInput): BoardView {
  const failed = i.phase === 'failed';
  const flash: SlotView['flash'] = i.reducedMotion ? 'none' : i.flashMode === 'pulse' ? 'pulse' : 'red';
  const slots: SlotView[] = i.state.slots.map((id, k) => {
    const slot = k + 1;
    const strand = id === null ? null : strandView(i, id);
    const wrong = failed && i.wrongPins.includes(slot);
    return {
      slot,
      strand,
      glow: strand !== null,
      wrong,
      flash: wrong ? flash : 'none',
      accessibleName: PROLOGUE_TEXT.slotName(slot, strand === null ? null : strand.label) + (wrong ? `, ${PROLOGUE_TEXT.wrong}` : ''),
    };
  });
  return {
    tray: i.state.tray.map((id) => strandView(i, id)),
    slots,
    lever: { visible: isFull(i.state), percent: i.phase === 'crimping' ? i.holdPercent ?? 0 : null },
    phase: i.phase,
  };
}
