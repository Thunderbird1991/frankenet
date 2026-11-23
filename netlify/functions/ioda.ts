// Netlify proxy for IODA v2. The browser calls /api/ioda/v2/... and never IODA directly.
// netlify.toml rewrites /api/ioda/* to this function. Only the paths below are forwarded.

const UPSTREAM = 'https://api.ioda.inetintel.cc.gatech.edu';
const UPSTREAM_TIMEOUT_MS = 11_000; // the adapter's own timeout is 12 s
const PREFIXES = ['/.netlify/functions/ioda', '/api/ioda'];

const ALLOWED: readonly RegExp[] = [
  /^\/v2\/outages\/events$/,
  /^\/v2\/outages\/summary$/,
  /^\/v2\/signals\/raw\/(asn|country|region)\/[A-Za-z0-9]{1,16}$/,
];

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function json(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function upstreamPath(pathname: string): string {
  for (const p of PREFIXES) {
    if (pathname === p || pathname.startsWith(`${p}/`)) return pathname.slice(p.length);
  }
  return pathname;
}

export async function handle(req: Request, doFetch: FetchLike = fetch): Promise<Response> {
  if (req.method !== 'GET') return json(405, 'method not allowed');
  const url = new URL(req.url);
  const path = upstreamPath(url.pathname);
  if (!ALLOWED.some((re) => re.test(path))) return json(404, 'not found');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await doFetch(`${UPSTREAM}${path}${url.search}`, {
      signal: ctrl.signal,
      headers: { accept: 'application/json' },
    });
    const headers = new Headers({ 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
    if (upstream.status >= 200 && upstream.status < 300) headers.set('cache-control', 'public, max-age=60');
    return new Response(await upstream.text(), { status: upstream.status, headers });
  } catch (error) {
    if (ctrl.signal.aborted) return json(504, 'IODA did not answer in time');
    return json(502, `IODA request failed: ${error instanceof Error ? error.name : 'unknown error'}`);
  } finally {
    clearTimeout(timer);
  }
}

export default (req: Request): Promise<Response> => handle(req);
