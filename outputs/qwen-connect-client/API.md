# Computer API and signed tunnel

The local API listens only on 127.0.0.1:8790. All requests require `Authorization: Bearer LOCAL_API_KEY`, separate from the server pairing credential. Cross-origin browser requests are rejected.

| Method | Path | Body / response |
|---|---|---|
| GET | `/v1/health` | OS, shell, user, mode, privilege state, connection state, running job IDs |
| POST | `/v1/execute` | `{name:"run",args:{command:"...",cwd:"...",timeout_ms:120000}}` → `{id,output,exit,error}` |
| POST | `/v1/cancel` | `{id:"job-id"}` → cancels a command process group/tree |
| POST | `/v1/stop` | `{}` → exits the headless API |

`run` uses PowerShell on Windows and Bash on macOS/Linux. `read_file`, `write_file` and `system_info` are also available. Output is bounded to 16,000 characters, writes to 128 KiB, and command runtime to 600 seconds. Windows cancellation uses taskkill /T; Unix cancellation uses the process group. Deliberately detached services and unrelated descendants may need separate cleanup.

## Protocol 2

Pairing sends an Ed25519 device public key and a one-use code over verified HTTPS (or an explicitly selected encrypted private transport). The server returns a per-device bearer credential and its own public signing key. Clients pin the latter in private state.

Every device poll/result signs `POST`, the exact path, timestamp, nonce and SHA256 of JSON body. The server rejects stale/tampered signatures and previously accepted nonces. Signing does not replace bearer authentication. Jobs are signed by the hub and include deviceId, issuedAt and expiresAt. The client verifies target, expiry and its pinned key, then deduplicates job IDs before execution.

Unix private state is mode 600 within a mode 700 directory. Windows wraps it with DPAPI CurrentUser and restricts the file ACL to its account and SYSTEM. Treat decrypted state as a credential; do not put it into prompts, logs, packages or other accounts.

The broker retains device tokens as hashes and stores device public keys. Its signing private key is protected in `work/qwen-web-runtime/hub-signing-key.json`; preserve this file across server upgrades. Replacing it requires a deliberate client re-pairing process.

`POST /device/enroll-key` upgrades a legacy bearer-authenticated device once. After enrollment, unsigned requests for that identity fail. Old Linux clients remain protocol 1 until upgraded and continue to use authenticated TLS; the controller labels them legacy.

RPC commands use outbound HTTPS long polling, so controlled computers need no inbound port. Revocation rejects the device and stops its API process. Signed jobs are held in memory only and are not replayed after a server restart. A connection outage cancels running command groups after 90 seconds of failed polls. Keep device clocks synchronized for signature expiry.
