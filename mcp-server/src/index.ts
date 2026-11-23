// FRANKENET MCP server (stdio). Tools: check_rpki, run_traceroute, get_outage_signals, capture_ghost_snapshot, ris_live_sample.
// stdout carries the MCP protocol, so this file must never write to it. Log to stderr only.

import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createDefaultContext } from '../../src/adapters';
import { createNodeBundledLoader } from '../../src/adapters/cache/bundled.node';
import type { AdapterContext } from '../../src/adapters';
import {
  CAPTURE_KINDS,
  RIS_MAX_SECONDS,
  SIGNALS_DEFAULT_HOURS,
  SIGNALS_MAX_HOURS,
  TRACEROUTE_MAX_PROBES,
  captureGhostSnapshot,
  checkRpki,
  getOutageSignals,
  risLiveSample,
  runTraceroute,
} from './tools';

// Node's default 250 ms per address family attempt is too short on a slow path to stat.ripe.net.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

// mcp-server/dist/index.js and mcp-server/src/index.ts are both two levels below the repo root.
const CACHE_ROOT = fileURLToPath(new URL('../../data/cache', import.meta.url));

const makeContext = (): AdapterContext => ({
  ...createDefaultContext({ env: 'node' }),
  bundled: createNodeBundledLoader(CACHE_ROOT),
});

const asnSchema = z.union([z.string(), z.number()]).describe('ASN as 13335, as13335 or AS13335');
const prefixSchema = z.string().describe('IPv4 or IPv6 prefix in CIDR form, for example 1.1.1.0/24');

const server = new McpServer({ name: 'frankenet-telemetry', version: '0.1.0' });

server.registerTool(
  'check_rpki',
  {
    description:
      'RFC 6811 route origin validation of an origin ASN and prefix via RIPEstat. Returns state (Valid, Invalid, NotFound), the Invalid cause (unauthorized origin ASN or maxLength violation), the validating ROAs and the provenance badge.',
    inputSchema: { asn: asnSchema, prefix: prefixSchema },
  },
  (args) => checkRpki(args, makeContext()),
);

server.registerTool(
  'run_traceroute',
  {
    description: `Runs a Globalping traceroute to a domain or IP address from up to ${TRACEROUTE_MAX_PROBES} probes. Returns each probe's hops with RTT, hop origin ASN (from RIPEstat, not the probe's ASN), and the provenance badge. Uses the shared Globalping rate limit (250 per hour anonymous).`,
    inputSchema: {
      target: z.string().describe('Domain or IP address, for example one.one.one.one'),
      country: z.string().length(2).optional().describe('Two letter country code for the probe, for example US'),
      limit: z.number().int().min(1).max(TRACEROUTE_MAX_PROBES).optional().describe('Number of probes, default 1'),
    },
  },
  (args) => runTraceroute(args, makeContext()),
);

server.registerTool(
  'get_outage_signals',
  {
    description: `Read only. IODA BGP visibility and active probing (ping-slash24) series for a country or ASN over the last N hours (default ${SIGNALS_DEFAULT_HOURS}, max ${SIGNALS_MAX_HOURS}), each with its provenance badge. Raw IODA values with null gaps kept. It does not say what caused an outage.`,
    inputSchema: {
      entityType: z.enum(['country', 'asn']),
      code: z.union([z.string(), z.number()]).describe('Two letter country code such as SG, or an ASN such as AS13335'),
      hours: z.number().int().min(1).max(SIGNALS_MAX_HOURS).optional().describe(`Window in hours, default ${SIGNALS_DEFAULT_HOURS}`),
    },
  },
  (args) => getOutageSignals(args, makeContext()),
);

server.registerTool(
  'capture_ghost_snapshot',
  {
    description:
      'Fetches a real API response live and saves it under data/cache/ with its source URL and capturedAt. Writes nothing if no live response was received. Supported kind: ripestat-rpki.',
    inputSchema: {
      kind: z.enum(CAPTURE_KINDS),
      params: z.object({ asn: asnSchema, prefix: prefixSchema }),
    },
  },
  (args) => captureGhostSnapshot(args, { makeContext, cacheRoot: CACHE_ROOT }),
);

server.registerTool(
  'ris_live_sample',
  {
    description: `Listens to RIPE RIS Live (rrc00, UPDATE) for up to ${RIS_MAX_SECONDS} seconds. Returns update count, rate, sample origin ASNs and prefixes, and provenance.`,
    inputSchema: { seconds: z.number().int().min(1).max(RIS_MAX_SECONDS).describe(`Listening time, 1 to ${RIS_MAX_SECONDS}`) },
  },
  (args) => risLiveSample(args, makeContext()),
);

await server.connect(new StdioServerTransport());
console.error('frankenet-telemetry MCP server running on stdio');
