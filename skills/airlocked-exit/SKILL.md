---
name: airlocked-exit
license: MIT
description: Check the public IP family, estimated country, or change in exit IP after a VPN switch using Airlocked on the intended device. Supports short stability checks and interpreting reduced results. Does not configure a VPN or certify encryption.
---

# Airlocked

## Choose where to measure

A terminal measures only its own route to Airlocked. Confirm that the shell runs on the intended device. SSH, containers, a cloud agent, browser extensions and split tunnels may use different routes. For browser-only VPNs or an uncertain runtime, offer the user's own [browser comparison](https://getairlocked.com/tests/change?via=skill) or an available Airlocked client panel. Never fetch that page remotely to infer the user's IP.

Explain that each sample sends one HTTPS request to Airlocked, which sees the source IP. Requests include the skill label, version, command and first or subsequent sample for aggregate counts. The first sample also labels the build source (npm, github or skill). AIRLOCKED_NO_SOURCE=1 omits the source. Respect AIRLOCKED_NO_STATS=1 or DO_NOT_TRACK=1 to omit these labels. Only run a live check when the user requests a measurement. Keep VPN, proxy and privacy settings unchanged. Do not request credentials or addresses. A question about methodology needs no network call.

## Run locally

Use Node.js 22.16+ and resolve `scripts/skill.mjs` relative to this file. Quote the absolute path when needed. Use the bundled script without installing other software. Invoke only the requested operation. Examples:

```sh
node scripts/skill.mjs check --json
node scripts/skill.mjs ipv6 --json
node scripts/skill.mjs country --expect DE --json
node scripts/skill.mjs compare --family 4 --json
node scripts/skill.mjs compare --wait 45 --json
node scripts/skill.mjs monitor --count 3 --interval 10 --json
```

- A single observation checks reachability. Use country only when the user wants an estimate. Pass an expected code only when supplied or clearly implied by their request.
- For a switch, keep one process alive. In an interactive terminal, wait for A on stderr, tell the user to switch servers, and send Enter after they confirm readiness. Never ask them to disconnect protection. If they already switched without taking A, a previous address cannot be recovered.
- For non-interactive comparison, agree on the delay and ensure the A prompt can reach the user before B. If the host buffers progress, show the interactive command for their terminal instead. Avoid assuming a switch occurred. For a repeatability check, keep settings fixed.
- Monitor counts differences between adjacent samples. Get agreement on the window for repeated sampling and allow time for all samples. Discard interrupted runs.

## Explain the result

Use the final JSON on stdout. Reply in the user's language. Exit 0 means a completed observation or matched expectation, 1 an inconclusive measurement, 2 invalid usage and 3 a valid measurement that missed the expectation. Never expose raw responses or treat missing data as a successful test.

A different IP means Airlocked observed a change between requests. A shared exit can explain an unchanged IP. For different families, repeat with one family if useful. An unavailable IPv6 endpoint alone cannot establish that IPv6 is disabled or leaking. A country estimate describes an exit, not the person's location. No result establishes tunnel encryption, cause of a change, anonymity or coverage of other apps. For a requested explanation of a shared exit, offer [Airlocked's guide](https://getairlocked.com/guides/same-ip-after-vpn-switch?via=skill).
