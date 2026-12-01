// Live smoke of Possessed Mode against the real adapters. Run: npx tsx scripts/smoke-possessed.ts [input]
// Prints what the controller produced. Nothing is saved and nothing is edited.
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { PossessedController } from '../src/possessed/controller';
import type { PossessedView } from '../src/possessed/deps';
import { buildInspectPort } from '../src/ui/possessedDeps';

setDefaultAutoSelectFamilyAttemptTimeout(1000);

const input = process.argv[2] ?? '93.175.147.0/24';
const calls: string[] = [];
const port = buildInspectPort();
const traced = new Proxy(port, {
  get(target, key, receiver) {
    const v: unknown = Reflect.get(target, key, receiver);
    if (typeof v !== 'function') return v;
    return (...args: unknown[]) => {
      if (key === 'prefixOrigins' || key === 'originOf' || key === 'announcedPrefixes' || key === 'validate') {
        calls.push(`${String(key)}(${JSON.stringify(args[0])})`);
      }
      return (v as (...a: unknown[]) => unknown)(...args);
    };
  },
});

let last: PossessedView | null = null;
const controller = new PossessedController({
  now: () => Date.now(),
  inspect: traced,
  ui: { render: (v) => void (last = v), dispose: () => undefined },
});
controller.inspect(input);

const deadline = Date.now() + 90_000;
while (Date.now() < deadline) {
  const v = controller.view;
  if (v.altar.status !== 'loading' && v.altar.status !== 'idle' && v.scroll.status === 'ready') break;
  await new Promise((r) => setTimeout(r, 250));
}
const v = last ?? controller.view;
console.log(`input: ${input}`);
console.log(`calls: ${calls.join(' | ')}`);
console.log(`notice: ${v.notice}`);
console.log(`altar: ${v.altar.status}, ${v.altar.rows.length} row(s)`);
for (const r of v.altar.rows) {
  console.log(
    JSON.stringify({
      prefix: r.pair.prefix,
      asn: `AS${r.pair.asn}`,
      status: r.status,
      label: r.label,
      state: r.state,
      cause: r.cause,
      roas: r.roas,
      badge: r.stamp?.badge,
      source: r.stamp?.source,
      capturedAt: r.stamp?.capturedAt,
      reason: r.reason,
    }),
  );
}
console.log(`summary: ${JSON.stringify(v.altar.summary)}`);
console.log(`doctor: ${v.doctor}`);
console.log(`scroll: ${v.scroll.status}, content ${v.scroll.content === null ? 'null' : 'present'}, message ${v.scroll.message}`);
controller.dispose();
// No process.exit(): it asserts in libuv on Windows while fetch sockets are open. Close them and let Node end.
try {
  const dispatcher = (globalThis as unknown as Record<symbol, { close?: () => Promise<void> } | undefined>)[
    Symbol.for('undici.globalDispatcher.1')
  ];
  await dispatcher?.close?.();
} catch {
  // Nothing left to close.
}
process.exitCode = 0;
