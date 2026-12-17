# Security and privacy

Report problems privately to [Airlocked](mailto:hello@lluisgasso.com). Include the CLI version, OS, Node version, command with sensitive arguments removed, exit code and a synthetic example if possible. Leave out IPs, exact locations, raw network responses, access tokens, VPN accounts and private reports.

Run only on a device and network you are authorized to check. The CLI contacts fixed first-party HTTPS hosts, rejects redirects and stale samples, and limits response size. Do not disable TLS verification or enable verbose network tracing for a private check. A managed proxy or remote execution environment may change the result. Never treat a successful exit code as proof of VPN security.

For a comparison, the server must attest to a fresh public connection and each reading must be within 60 seconds of the local clock. The pair must be ordered, less than 15 minutes apart and from one IP family. Discard an interrupted run. When rate limited, wait before retrying. Avoid unbounded polling.

If using an assistant, only its local shell on the intended device can measure that terminal route. Check its data handling and permissions before sharing summaries. No account, device secrets or VPN configuration are needed.
