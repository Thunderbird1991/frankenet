export interface EngineEventMap {
  interact: { name: string };
  'trigger-enter': { zone: string };
  'game-complete': Record<string, never>;
}

export type EngineEventName = keyof EngineEventMap;
type Listener<K extends EngineEventName> = (payload: EngineEventMap[K]) => void;

/** Small typed emitter. Not tied to the DOM, so tests need no window. */
export class EngineEvents {
  private readonly listeners: { [K in EngineEventName]: Set<Listener<K>> } = {
    interact: new Set(),
    'trigger-enter': new Set(),
    'game-complete': new Set(),
  };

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
