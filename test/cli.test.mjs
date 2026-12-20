import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { measure } from '../skills/airlocked-exit/scripts/probe.mjs'

const bin = 'skills/airlocked-exit/scripts/airlocked.mjs'
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const now = Date.parse('2026-12-14T00:00:00Z')
const iso = (ms) => new Date(now + ms).toISOString()
const a = {
  ip: '192.0.2.1',
  family: 4,
  country: 'GB',
  public: true,
  reused: false,
  at: iso(0),
  operator: 'DO_NOT_LOG',
}
const b = { ...a, ip: '192.0.2.2' }
const v6 = { ...a, ip: '2001:db8::1', family: 6 }
const settings = { command: 'compare', count: 2, route: 'auto' }
function simulate(rows, opts = {}, pause = async () => {}, clock = () => now) {
  let i = 0
  return measure(
    { ...settings, ...opts },
    pause,
    async () => {
      const row = rows[i++]
      if (row instanceof Error) throw row
      return row instanceof Response ? row : Response.json(row)
    },
    clock,
  )
}

for (const [label, rows, code] of [
  ['consistent', [a, a], 'same_ip'],
  ['changed', [a, b], 'different_ip'],
  ['normalizes IPv6', [v6, { ...v6, ip: '2001:0db8:0:0:0:0:0:1' }], 'same_ip'],
  ['mixed families', [a, v6], 'different_ip_families'],
  ['missing freshness', [a, { ...a, reused: undefined }], 'fresh_connection_required'],
  ['reused connection', [{ ...a, reused: true }, b], 'fresh_connection_required'],
  ['non-public flag', [a, { ...a, public: false }], 'invalid_sample'],
  ['invalid IP', [a, { ...a, ip: 'no' }], 'invalid_sample'],
  ['family mismatch', [a, { ...a, family: 6 }], 'invalid_sample'],
  ['stale', [a, { ...a, at: iso(-61000) }], 'check_clock_or_retry'],
  ['future', [a, { ...a, at: iso(61000) }], 'check_clock_or_retry'],
  ['invalid timestamp', [a, { ...a, at: null }], 'check_clock_or_retry'],
  ['reversed', [a, { ...a, at: iso(-1) }], 'expired_or_unordered'],
  ['unreachable', [new Error(a.ip)], 'connection_unavailable'],
  ['timed out', [new DOMException(a.ip, 'TimeoutError')], 'timeout'],
  ['rate limit', [a, new Response(null, { status: 429 })], 'rate_limited'],
  ['redirect', [new Response(null, { status: 302 })], 'service_unavailable'],
  ['invalid type', [new Response('not json')], 'invalid_response'],
  [
    'invalid JSON',
    [new Response('{', { headers: { 'content-type': 'application/json' } })],
    'invalid_response',
  ],
  ['oversized', [Response.json({ ...a, data: 'x'.repeat(9000) })], 'invalid_response'],
]) {
  test(label, async () => {
    const r = await simulate(rows, { expect: 'changed' })
    assert.equal(r.reason ?? r.result, code)
    if (r.reason) {
      assert.equal(r.result, 'inconclusive')
      assert.equal(r.matched, undefined)
    }
    assert.doesNotMatch(JSON.stringify(r), /192\.0|2001:|DO_NOT_LOG|GB|2026/)
  })
}
test('no request to B after expiry or cancellation', async () => {
  let clock = now
  const r = await simulate(
    [a],
    {},
    () => {
      clock += 900000
    },
    () => clock,
  )
  assert.equal(r.reason, 'expired')
  const cancelled = await simulate([a], {}, () => {
    throw new DOMException('stop', 'AbortError')
  })
  assert.equal(cancelled.reason, 'cancelled')
})
test('monitor notices a change even when the address returns', async () => {
  const r = await simulate([a, b, a], { command: 'monitor', count: 3, expect: 'same' })
  assert.equal(r.changes, 2)
  assert.equal(r.matched, false)
  const partial = await simulate([a, b, new Error('offline')], { command: 'monitor', count: 3 })
  assert.equal(partial.result, 'inconclusive')
  assert.equal(partial.samples, 2)
})
test('only the selected Airlocked host receives each fresh request', async () => {
  const urls = new Set()
  for (const [route, sub] of [
    ['auto', 'check'],
    ['ipv4', 'v4'],
    ['ipv6', 'v6'],
  ]) {
    const r = await measure(
      { ...settings, route },
      async () => {},
      async (url, init) => {
        const u = new URL(url)
        assert.equal(u.origin, 'https://' + sub + '.getairlocked.com')
        assert.equal(u.pathname, '/api/ip')
        assert.deepEqual([...u.searchParams.keys()], ['fresh'])
        assert.equal(init.redirect, 'error')
        assert.equal(init.credentials, 'omit')
        assert.equal(init.cache, 'no-store')
        assert.deepEqual(init.headers, {
          Origin: 'https://getairlocked.com',
          Connection: 'close',
          Accept: 'application/json',
          'X-Airlocked-Client': 'cli',
          'X-Airlocked-Version': manifest.version,
          'X-Airlocked-Command': 'compare',
          'X-Airlocked-Sample': urls.size % 2 ? 'next' : 'first',
          ...(urls.size % 2 ? {} : { 'X-Airlocked-Source': 'github' }),
        })
        urls.add(url)
        return Response.json(route === 'ipv6' ? v6 : a)
      },
      () => now,
    )
    assert.equal(r.result, 'same_ip')
  }
  assert.equal(urls.size, 6)
  assert.equal((await simulate([a], { route: 'ipv6' })).reason, 'unexpected_family')
})
test('country is optional and only returned on explicit request', async () => {
  const country = { command: 'country', count: 1, expect: 'GB' }
  assert.equal((await simulate([a], country)).matched, true)
  assert.equal((await simulate([{ ...a, country: 'GB<script>' }], country)).reason, 'country_unavailable')
  assert.equal((await simulate([a], { command: 'check', count: 1 })).country, undefined)
})

// The subprocess runs entirely offline. Any unexpected request fails the test.
function cli(args, allow = false) {
  const stub =
    'globalThis.fetch=async()=>{' +
    (allow
      ? 'return Response.json({...' + JSON.stringify(a) + ',at:new Date().toISOString()})'
      : 'process.exit(77)') +
    '}'
  const p = spawnSync(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(stub), bin, ...args],
    {
      encoding: 'utf8',
      timeout: 12000,
    },
  )
  assert.ifError(p.error)
  assert.doesNotMatch(p.stdout + p.stderr, /192\.0\.2|DO_NOT_LOG/)
  return p
}
test('version matches npm, help is offline and links are opt-in', () => {
  assert.equal(cli(['--version']).stdout.trim(), manifest.version)
  assert.match(cli(['--help']).stdout, /compare/)
  const links = JSON.parse(cli(['guide', '--json']).stdout).links
  assert.equal(links.length, 3)
  for (const { url } of links) {
    assert.equal(new URL(url).origin, 'https://getairlocked.com')
    assert.equal(new URL(url).search, '?via=cli')
  }
})
test('errors reject invalid options with no network or argument echo', () => {
  for (const args of [
    ['check', '--host', 'DO_NOT_LOG'],
    ['check', '--family', '5'],
    ['compare'],
    ['compare', '--wait', '0'],
    ['compare', '601'],
    ['country', '--expect', 'USA'],
    ['ipv4', '--family', '6'],
    ['monitor', '--interval', '4'],
    ['monitor', '--count', '13'],
    ['monitor', '--count', '1'],
    ['check', '--json'],
  ]) {
    const p = cli([...args, '--json'])
    assert.equal(p.status, 2)
    assert.equal(JSON.parse(p.stdout).result, 'usage_error')
  }
})
test('country, route failure and CI exit codes', () => {
  for (const [args, status, result] of [
    [['check'], 0, 'observed'],
    [['ipv6'], 1, 'inconclusive'],
    [['country', '--expect', 'gb'], 0, 'estimated_country'],
    [['country', '--expect', 'ES'], 3, 'estimated_country'],
    [['compare', '--wait', '1', '--expect', 'changed'], 3, 'same_ip'],
  ]) {
    const p = cli([...args, '--json'], true)
    assert.equal(p.status, status, p.stderr)
    assert.equal(JSON.parse(p.stdout).result, result)
  }
})

test('interactive comparison prompts between two fresh samples and handles a closed input', () => {
  const stub =
    "Object.defineProperty(process.stdin,'isTTY',{value:true});globalThis.fetch=async()=>Response.json({..." +
    JSON.stringify(a) +
    ',at:new Date().toISOString()})'
  for (const [input, expected] of [
    ['\n', 'same_ip'],
    ['', 'inconclusive'],
  ]) {
    const p = spawnSync(
      process.execPath,
      ['--import', 'data:text/javascript,' + encodeURIComponent(stub), bin, 'compare', '--json'],
      { input, encoding: 'utf8', timeout: 10000 },
    )
    assert.ifError(p.error)
    assert.match(p.stderr, /A ready/)
    assert.equal(JSON.parse(p.stdout).result, expected)
    assert.doesNotMatch(p.stderr + p.stdout, /192\.0\.2|DO_NOT_LOG/)
  }
})

test('skill attribution and opt-out do not change results or send a third request', async () => {
  const old = process.env.AIRLOCKED_NO_STATS
  try {
    for (const disabled of [false, true]) {
      process.env.AIRLOCKED_NO_STATS = disabled ? '1' : '0'
      const seen = []
      const result = await measure({ ...settings, client: 'skill', expect: 'same' }, async () => {},
        async (_, init) => { seen.push(init.headers); return Response.json(a) }, () => now)
      assert.equal(result.matched, true)
      assert.equal(seen.length, 2)
      for (const [index, headers] of seen.entries()) {
        assert.equal(headers['X-Airlocked-Client'], disabled ? undefined : 'skill')
        assert.equal(headers['X-Airlocked-Source'], disabled || index > 0 ? undefined : 'github')
        assert.equal(Object.keys(headers).length, disabled ? 3 : index === 0 ? 8 : 7)
        assert.ok(!JSON.stringify(headers).includes('same'))
      }
    }
  } finally {
    if (old === undefined) delete process.env.AIRLOCKED_NO_STATS
    else process.env.AIRLOCKED_NO_STATS = old
  }
})

test('source-only opt-out and Do Not Track apply before making requests', async () => {
  for (const name of ['AIRLOCKED_NO_SOURCE', 'DO_NOT_TRACK']) {
    const old = process.env[name]
    try {
      process.env[name] = '1'
      const seen = []
      const result = await measure({ ...settings, count: 1, command: 'check' }, async () => {},
        async (_, init) => { seen.push(init.headers); return Response.json(a) }, () => now)
      assert.equal(result.samples, 1)
      assert.equal(seen.length, 1)
      assert.equal(seen[0]['X-Airlocked-Source'], undefined)
      assert.equal(seen[0]['X-Airlocked-Client'], name === 'DO_NOT_TRACK' ? undefined : 'cli')
    } finally {
      if (old === undefined) delete process.env[name]
      else process.env[name] = old
    }
  }
})
