import { createInterface } from 'node:readline/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { measure, version } from './probe.mjs'

const help = `Airlocked ${version}  ·  Check the exit used by this terminal

  airlocked check                         Observe the address family
  airlocked ipv4 | ipv6                   Try the specified family
  airlocked country [--expect US]         Estimate the exit country
  airlocked compare [--wait 45]           Compare A and B after a switch
  airlocked monitor [--count 3] [--interval 10]
                                          Count changes between samples
  airlocked guide                         Print optional browser resources offline

  --family 4|6    Select one family for check, country, compare or monitor
  --expect same|changed    Assert the result of compare or monitor
  --json          One JSON object on stdout. Progress goes to stderr.
  --help          Show this help      --version    Print the version

Compare waits for Enter in a terminal, or accepts --wait 1–600 seconds.
Monitor takes 2–12 samples, 5–60 seconds apart. Press Ctrl+C to stop.
Exit codes  0 completed  ·  1 inconclusive  ·  2 usage error  ·  3 expectation missed

Each sample exposes the source IP to Airlocked. The CLI never outputs the IP.
Requests label client, version, command and sample stage. The first also labels the build source.
AIRLOCKED_NO_SOURCE=1 omits the source. AIRLOCKED_NO_STATS=1 or DO_NOT_TRACK=1 omits all labels.
A terminal reading cannot establish VPN encryption or coverage of other apps.`

const guides = [
  ['Compare in your browser', '/tests/change'],
  ['Understand a shared exit', '/guides/same-ip-after-vpn-switch'],
  ['Decide whether a VPN would help', '/tests/advice'],
]

function parse(args, interactive) {
  const [name, ...rest] = args
  if (!['check', 'country', 'ipv4', 'ipv6', 'compare', 'monitor', 'guide'].includes(name)) return
  const alias = name === 'ipv4' || name === 'ipv6'
  const command = alias ? 'check' : name
  const options = new Map()
  const allowed = ['--json']
  if (!alias && name !== 'guide') allowed.push('--family')
  if (name === 'compare') allowed.push('--expect', '--wait')
  if (name === 'monitor') allowed.push('--expect', '--count', '--interval')
  if (name === 'country') allowed.push('--expect')
  // Accept the timed comparison syntax used by the original standalone skill.
  if (name === 'compare' && /^\d+$/.test(rest[0])) options.set('--wait', rest.shift())
  while (rest.length) {
    const key = rest.shift()
    if (options.has(key) || !allowed.includes(key)) return
    if (key !== '--json' && !rest.length) return
    options.set(key, key === '--json' ? true : rest.shift())
  }
  const family = options.get('--family')
  if (family !== undefined && !['4', '6'].includes(family)) return
  let expect = options.get('--expect')
  if (expect !== undefined) {
    if (name === 'country') {
      if (!/^[a-zA-Z]{2}$/.test(expect)) return
      expect = expect.toUpperCase()
    } else if (!['same', 'changed'].includes(expect)) return
  }
  for (const [key, low, high] of [
    ['--wait', 1, 600],
    ['--count', 2, 12],
    ['--interval', 5, 60],
  ]) {
    const n = options.get(key)
    if (n !== undefined && (!/^[1-9]\d{0,2}$/.test(n) || +n < low || +n > high)) return
  }
  if (command === 'compare' && !options.has('--wait') && !interactive) return
  return {
    command,
    expect,
    json: options.has('--json'),
    route: alias ? name : family ? 'ipv' + family : 'auto',
    count: name === 'monitor' ? Number(options.get('--count') ?? 3) : name === 'compare' ? 2 : 1,
    seconds: Number(options.get('--wait') ?? options.get('--interval') ?? 10),
    prompt: name === 'compare' && !options.has('--wait'),
  }
}

async function confirm() {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const closed = new AbortController()
  const timer = setTimeout(() => closed.abort(), 840000)
  rl.once('SIGINT', () => closed.abort())
  rl.once('close', () => closed.abort())
  try {
    await rl.question('A ready. Switch VPN servers or keep the same route. Press Enter for B. ', {
      signal: closed.signal,
    })
  } finally {
    clearTimeout(timer)
    rl.close()
  }
}

function describe(r) {
  if (r.result === 'inconclusive') {
    const hints = {
      rate_limited: 'Wait a minute before retrying.',
      check_clock_or_retry: 'Check your device clock and retry.',
      different_ip_families: 'Try again with --family 4 or --family 6.',
      cancelled: 'Start again when ready.',
      country_unavailable: 'No estimate is available for this exit.',
      timeout: 'The measurement timed out. Check connectivity and retry.',
    }
    return 'Inconclusive (' + r.reason + '). ' + (hints[r.reason] || 'Retry with a fresh connection.')
  }
  const intro = 'Terminal · ' + r.family + ' · '
  if (r.result === 'observed') return intro + 'Public exit observed. Use compare to test a switch.'
  const assertion = r.matched === undefined ? '' : r.matched ? ' Expectation met.' : ' Expectation missed.'
  if (r.country) return intro + 'Estimated exit country ' + r.country + '.' + assertion
  return (
    intro +
    (r.changes ? 'Public IP changed.' : 'Same public IP across samples.') +
    ' Changes observed: ' +
    r.changes +
    ' across ' +
    r.samples +
    ' samples.' +
    assertion
  )
}

export async function main(args, client) {
  if (args.length === 0 || (args.length === 1 && ['--help', '-h'].includes(args[0]))) {
    console.log(help)
    return 0
  }
  if (args.length === 1 && ['--version', '-v'].includes(args[0])) {
    console.log(version)
    return 0
  }
  const opts = parse(args, process.stdin.isTTY)
  if (!opts) {
    console.error('Invalid arguments. Non-interactive compare requires --wait SECONDS. Run airlocked --help.')
    if (args.includes('--json')) console.log(JSON.stringify({ schema: 1, result: 'usage_error' }))
    return 2
  }
  if (opts.command === 'guide') {
    const links = guides.map(([title, path]) => ({
      title,
      url: 'https://getairlocked.com' + path + '?via=' + client,
    }))
    console.log(
      opts.json
        ? JSON.stringify({ schema: 1, command: 'guide', links })
        : links.map((l) => l.title + '\n  ' + l.url).join('\n'),
    )
    return 0
  }
  console.error('Airlocked sees the source IP. Planned terminal samples: ' + opts.count + '.')
  const result = await measure({ ...opts, client }, async (n) => {
    if (opts.prompt) return confirm()
    console.error(
      (opts.command === 'compare' ? 'A ready. B' : 'Sample ' + (n + 1)) + ' in ' + opts.seconds + ' s.',
    )
    await delay(opts.seconds * 1000)
  })
  console.log(opts.json ? JSON.stringify(result) : describe(result))
  if (!opts.json)
    console.error('Only this terminal route was tested. Encryption and other apps remain unverified.')
  return result.result === 'inconclusive' ? 1 : result.matched === false ? 3 : 0
}
