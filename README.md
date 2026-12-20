# Airlocked

**Did switching VPN servers change the public IP that this terminal uses?**

Airlocked takes two fresh HTTPS readings and compares them on your device. No account, VPN credentials or runtime dependencies. The same code runs from the command line and from the included agent skill.

**Checking a browser as well?** [Test your VPN exit country in Airlocked](https://getairlocked.com/tests/country?via=github). Choose the country you expect and select **Check country**. To compare two servers, keep your VPN on, select **Compare connections**, switch servers and select **Measure B** in the same tab. A browser extension or split tunnel can give the browser and terminal different exits.

## Try it

Use Node.js 22.16 or newer in a terminal on the device you want to check. Run the latest version published to [npm](https://www.npmjs.com/package/airlocked) without a global install.

```sh
npx --ignore-scripts airlocked@latest compare
```

Wait for **A ready**, switch servers in your VPN app, wait for it to reconnect, then press Enter. Keep the same connection for a repeatability check. You can leave your VPN on throughout.

For repeated use, install the npm package and run the shorter commands below.

```sh
npm install --global --ignore-scripts airlocked@latest
airlocked compare
```

For version 0.3.0 from GitHub, [download the archive](https://github.com/lluisgassovillarejo/airlocked-cli/releases/download/v0.3.0/airlocked-0.3.0.tgz), check its SHA-256 against [SHA256SUMS](https://github.com/lluisgassovillarejo/airlocked-cli/releases/download/v0.3.0/SHA256SUMS), then run `npm install --global --ignore-scripts ./airlocked-0.3.0.tgz`. From a source checkout, run `node skills/airlocked-exit/scripts/airlocked.mjs compare`.

| Command | What it tells you |
| --- | --- |
| `airlocked check` | Whether Airlocked saw a fresh public exit, and its IP family |
| `airlocked ipv4` or `airlocked ipv6` | Whether the corresponding measurement endpoint is reachable with that family |
| `airlocked country --expect DE` | Whether the estimated exit country matches Germany |
| `airlocked compare --family 4` | Whether the two IPv4 addresses match |
| `airlocked compare --wait 45 --expect changed` | Whether the second reading differs after a 45-second window |
| `airlocked monitor --count 4 --interval 10 --expect same` | Whether the address stayed the same at all four observations |
| `airlocked guide` | Offline list of links to browser checks and explanations |

Add `--json` after the command for machine-readable output. Add `--family 4` or `--family 6` to check, country, compare or monitor to fix the endpoint. Country accepts a two-letter country code. Monitor takes 2–12 readings separated by 5–60 seconds. The first reading is immediate. Timed compare accepts 1–600 seconds. Without a live terminal, use a timed comparison.

## Automate a check

```sh
airlocked monitor --family 4 --count 3 --interval 10 --expect same --json
```

Example output for an unchanged route:

```json
{"schema":1,"scope":"terminal","command":"monitor","family":"IPv4","result":"same_ip","changes":0,"expected":"same","matched":true,"samples":3}
```

| Exit | Meaning |
| --- | --- |
| 0 | Measurement completed and any supplied expectation matched |
| 1 | Inconclusive. Check `reason` before retrying |
| 2 | Invalid arguments or missing timer for non-interactive comparison |
| 3 | Valid reading that missed an explicit expectation |

Progress goes to stderr. A measurement writes one final object to stdout with `--json`. A cancelled process may produce no object. A missing object is never a pass. A runner in CI measures the runner's connection. Use a runner on the target network for route checks.

A monitor counts adjacent changes, including a return to the original exit. It cannot detect changes between samples. A single failed sample makes the run inconclusive. Stop with Ctrl+C. There is no background service.

## Use the skill locally

The [npm package](https://www.npmjs.com/package/airlocked) includes the skill. Enable it separately in your agent.

1. After a global install, run `npm root --global` and open `airlocked/skills/airlocked-exit` under that directory. You can also [download the standalone skill ZIP](https://github.com/lluisgassovillarejo/airlocked-cli/releases/download/v0.3.0/airlocked-exit-0.3.0.zip) and extract it, or use `skills/airlocked-exit` from the source checkout.
2. Inspect `SKILL.md` and the scripts. Copy the whole `airlocked-exit` folder into a trusted project, keeping the files together. Avoid overwriting an existing copy.
3. Invoke the skill in your agent.

- [Codex](https://learn.chatgpt.com/docs/build-skills) supports local skills, including a project folder at `.agents/skills/airlocked-exit`. Invoke `$airlocked-exit`.
- [Claude Code](https://code.claude.com/docs/en/skills) supports a project folder at `.claude/skills/airlocked-exit`. Invoke `/airlocked-exit`.

Try “Check whether switching VPN servers changes my terminal’s public IPv4 address. Wait for me between measurements.” If the host cannot keep an interactive command open, use the terminal directly. Only share reduced output you are comfortable sending to the assistant.

## What a result means

The server observes a public address for each request. Different addresses establish a change. Servers may share an exit, and network changes can have causes unrelated to a VPN. A browser extension, split tunnel, proxy, container or remote shell can use a different path. Try the [browser comparison](https://getairlocked.com/tests/change?via=cli) on the same device to check that path separately.

A country estimate describes the network exit. It can be inaccurate. A failed IPv6 request alone cannot diagnose a leak. This tool cannot certify encryption, anonymity, continuous protection or coverage of other applications.

## Privacy

Each requested sample contacts one of `check.getairlocked.com`, `v4.getairlocked.com` or `v6.getairlocked.com` over HTTPS. The service sees the source IP and normal connection metadata. The CLI compares addresses in memory and never writes them to a file or the output. It prints a country only for the country command. Each measurement can include the entry point (CLI or skill), release, command and sample stage. Starting with version 0.3.0, the first request also reports the build source (`npm` for the registry package, `github` for source and GitHub CLI archives, or `skill` for the standalone skill ZIP). A copy retains its original label. Set `AIRLOCKED_NO_SOURCE=1` to omit just the source. Set `AIRLOCKED_NO_STATS=1` or `DO_NOT_TRACK=1` to omit them. No installation ID, expected country, result, test parameters or prompt is included. There are no cookies, extra analytics requests, install scripts or third-party IP APIs. The optional guide prints links locally. Following one can count a tagged page view. The links contain no measurement data.

[Privacy](https://getairlocked.com/privacy) · [Method](https://getairlocked.com/how-it-works) · [Security](SECURITY.md) · [IP data by DB-IP](https://db-ip.com/)

## Development

Run `npm ci --ignore-scripts --offline` and `npm run verify` in a source checkout. The suite stubs network responses. The packaging test checks an allowlist, installs the tarball offline into a temporary directory and exercises its executable. No live probe is needed for CI.

MIT license for the client and skill. The hosted service is separate.
