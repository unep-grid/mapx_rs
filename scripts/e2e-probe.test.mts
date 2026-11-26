// SPDX-License-Identifier: GPL-3.0-or-later
// scripts/e2e-probe.sh: run, skip or fail the gate's e2e step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./e2e-probe.sh', import.meta.url));

interface Result {
  code: number | null;
  out: string;
}

function probe(args: string[], baseUrl?: string): Promise<Result> {
  const env = { ...process.env };
  delete env.MAPX_E2E_BASE_URL;
  if (baseUrl !== undefined) env.MAPX_E2E_BASE_URL = baseUrl;
  return new Promise((resolve, reject) => {
    const child = spawn('sh', [script, ...args], { env });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out: out.trim() }));
  });
}

async function serve(status: number): Promise<{ url: string; server: Server }> {
  const server = createServer((_req, res) => {
    res.statusCode = status;
    res.end('x');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, server };
}

/** A URL on a port that nothing listens on. */
async function closedUrl(): Promise<string> {
  const { url, server } = await serve(200);
  await new Promise((r) => server.close(r));
  return url;
}

test('runs silently when the app answers 200', async () => {
  const { url, server } = await serve(200);
  try {
    assert.deepEqual(await probe([url]), { code: 0, out: '' });
    assert.deepEqual(await probe([], url), { code: 0, out: '' });
  } finally {
    server.close();
  }
});

test('fails on an HTTP error answer, default or explicit URL', async () => {
  for (const status of [404, 500, 502]) {
    const { url, server } = await serve(status);
    try {
      const host = url.slice('http://'.length);
      const want = { code: 1, out: `FAIL e2e (${host} answered HTTP ${status})` };
      assert.deepEqual(await probe([url]), want);
      assert.deepEqual(await probe([], url), want);
    } finally {
      server.close();
    }
  }
});

test('skips when the default URL has no connection', async () => {
  const url = await closedUrl();
  const host = url.slice('http://'.length);
  assert.deepEqual(await probe([url]), {
    code: 3,
    out: `skip e2e (${host} unreachable; npm run stack:up)`,
  });
});

test('fails when an explicit MAPX_E2E_BASE_URL has no connection', async () => {
  const url = await closedUrl();
  const host = url.slice('http://'.length);
  assert.deepEqual(await probe([], url), {
    code: 1,
    out: `FAIL e2e (${host} unreachable; MAPX_E2E_BASE_URL is set)`,
  });
});

test('prints the host only, never credentials, path or query', async () => {
  const url = await closedUrl();
  const host = url.slice('http://'.length);
  const secret = `http://user:s3cret@${host}/p/tok?token=abc#frag`;
  const { code, out } = await probe([secret]);
  assert.equal(code, 3);
  assert.equal(out, `skip e2e (${host} unreachable; npm run stack:up)`);
  assert.doesNotMatch(out, /s3cret|user|token|abc|\/p/);
});
