export interface EngineEventMap {
  interact: { name: string };
  'trigger-enter': { zone: string };
  'game-complete': Record<string, never>;
  'hold-start': { name: string };
  /** The payload object is reused. Listeners must not keep it. */
  'hold-progress': { name: string; progress: number };
  'hold-cancel': { name: string };
  'hold-complete': { name: string };
}

export type EngineEventName = keyof EngineEventMap;
type Listener<K extends EngineEventName> = (payload: EngineEventMap[K]) => void;

const EVENT_NAMES: readonly EngineEventName[] = [
  'interact',
  'trigger-enter',
  'game-complete',
  'hold-start',
  'hold-progress',
  'hold-cancel',
  'hold-complete',
];

type ListenerTable = { [K in EngineEventName]: Set<Listener<K>> };

function createListenerTable(): ListenerTable {
  const table: Partial<Record<EngineEventName, Set<unknown>>> = {};
  for (const n of EVENT_NAMES) table[n] = new Set();
  return table as ListenerTable;
}

/** Small typed emitter. Not tied to the DOM, so tests need no window. */
export class EngineEvents {
  private readonly listeners: ListenerTable = createListenerTable();

  on<K extends EngineEventName>(name: K, fn: Listener<K>): () => void {
    this.listeners[name].add(fn);
    return () => this.off(name, fn);
  }

  off<K extends EngineEventName>(name: K, fn: Listener<K>): void {
    this.listeners[name].delete(fn);
  }

  emit<K extends EngineEventName>(name: K, payload: EngineEventMap[K]): void {
    for (const fn of [...this.listeners[name]]) fn(payload);
  }
}
