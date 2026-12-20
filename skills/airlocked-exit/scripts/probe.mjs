import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'

const hosts = { auto: 'check', ipv4: 'v4', ipv6: 'v6' }
const limit = 8192
const ttl = 15 * 60 * 1000

// Only return fixed codes to the caller. Fetch errors may contain connection details.
class ReadingError extends Error {}
function stop(code) {
  throw new ReadingError(code)
}

async function readBody(response) {
  if (response.status === 429) stop('rate_limited')
  if (response.status !== 200) stop('service_unavailable')
  if (
    !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') || '') ||
    Number(response.headers.get('content-length')) > limit ||
    !response.body
  )
    stop('invalid_response')
  const chunks = []
  let bytes = 0
  for await (const part of response.body) {
    bytes += part.length
    if (bytes > limit) stop('invalid_response')
    chunks.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    stop('invalid_response')
  }
}

export const version = '0.3.0'
// Stamped when packing the registry tarball and standalone skill ZIP.
// This describes the build, even if it is copied or installed elsewhere.
const distribution = 'github'

function labels(options, first) {
  if (process.env.AIRLOCKED_NO_STATS === '1' || process.env.DO_NOT_TRACK === '1') return {}
  return {
    'X-Airlocked-Client': options.client === 'skill' ? 'skill' : 'cli',
    'X-Airlocked-Version': version,
    'X-Airlocked-Command': options.command,
    'X-Airlocked-Sample': first ? 'first' : 'next',
    ...(first && process.env.AIRLOCKED_NO_SOURCE !== '1' ? { 'X-Airlocked-Source': distribution } : {}),
  }
}

async function read(route, request, clock, tags) {
  if (!Object.hasOwn(hosts, route)) stop('invalid_route')
  const url = 'https://' + hosts[route] + '.getairlocked.com/api/ip?fresh=' + randomUUID()
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
  try {
    const response = await request(url, {
      headers: { Origin: 'https://getairlocked.com', Connection: 'close', Accept: 'application/json', ...tags },
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal,
    })
    const s = await readBody(response)
    if (
      !s ||
      s.public !== true ||
      ![4, 6].includes(s.family) ||
      typeof s.ip !== 'string' ||
      s.ip.includes('%') ||
      isIP(s.ip) !== s.family
    )
      stop('invalid_sample')
    if (route !== 'auto' && route !== 'ipv' + s.family) stop('unexpected_family')
    if (s.reused !== false) stop('fresh_connection_required')
    const at = typeof s.at === 'string' ? Date.parse(s.at) : NaN
    if (!Number.isFinite(at) || Math.abs(clock() - at) > 60000) stop('check_clock_or_retry')
    const ip = s.family === 4 ? s.ip : new URL('https://[' + s.ip + ']/').hostname
    const country = typeof s.country === 'string' && /^[A-Z]{2}$/.test(s.country) ? s.country : undefined
    return { ip, family: 'IPv' + s.family, at, country }
  } finally {
    controller.abort()
  }
}

function reason(error) {
  if (error instanceof ReadingError) return error.message
  if (error?.name === 'TimeoutError' || error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT') return 'timeout'
  if (error?.name === 'AbortError') return 'cancelled'
  return 'connection_unavailable'
}

// Keep full readings inside this call. Only the explicit fields below can reach the terminal.
export async function measure(options, pause, request = fetch, clock = Date.now) {
  const { command, route, count, expect } = options
  const base = { schema: 1, scope: 'terminal', command }
  let samples = 0
  try {
    const a = await read(route, request, clock, labels(options, true))
    samples++
    const start = clock()
    const summary = { ...base, family: a.family }
    let outcome
    if (command === 'country') {
      if (!a.country) stop('country_unavailable')
      outcome = { ...summary, result: 'estimated_country', country: a.country }
    } else if (count === 1) {
      outcome = { ...summary, result: 'observed' }
    } else {
      let changes = 0
      let previous = a
      for (let i = 1; i < count; i++) {
        await pause(i)
        if (clock() - start >= ttl) stop('expired')
        const b = await read(route, request, clock, labels(options, false))
        if (b.at < previous.at || b.at - a.at >= ttl || clock() - start >= ttl) stop('expired_or_unordered')
        if (a.family !== b.family) stop('different_ip_families')
        if (previous.ip !== b.ip) changes++
        previous = b
        samples++
      }
      outcome = { ...summary, result: changes ? 'different_ip' : 'same_ip', changes }
    }
    if (expect) {
      outcome.expected = expect
      outcome.matched = expect === (outcome.country ?? (outcome.changes ? 'changed' : 'same'))
    }
    return { ...outcome, samples }
  } catch (error) {
    return { ...base, result: 'inconclusive', samples, reason: reason(error) }
  }
}
