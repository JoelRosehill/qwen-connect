# Headless Linux API

Base URL: `http://127.0.0.1:8790`. Every request requires `Authorization: Bearer LOCAL_API_KEY`, using `apiToken` from the account-private config file. This is different from the device tunnel credential. Browser-origin requests are rejected. Keep the listener on loopback; remote access is provided by the authenticated outbound tunnel.

| Method | Path | Request / result |
|---|---|---|
| GET | `/v1/health` | Linux identity, sudo readiness, tunnel state and running job IDs |
| POST | `/v1/execute` | `{ "name": "run", "args": { "command": "uname -a", "timeout_ms": 120000 } }`; waits for `{id, output, exit, error}` |
| POST | `/v1/cancel` | `{ "id": "api_..." }`; terminates the job process group |

Execute tools:

* `run`: `command` (Bash), optional `cwd`, optional `timeout_ms` (1–600 seconds). stdin is closed; use `sudo -n` for noninteractive root commands.
* `read_file`: `path`, optional `max_chars` (up to 16,000).
* `write_file`: `path`, `content` (UTF-8 up to 128 KiB), creates parent directories.
* `system_info`: no arguments; returns OS, user, home, cwd, sudo readiness.

Paths resolve on Linux; relative paths use the configured working directory (the Linux user's home by default). Output is bounded to 16,000 characters. Up to four local jobs can run concurrently. Requests optionally set an ASCII `id` of 8–100 letters, digits, underscores or hyphens to enable cancellation before a synchronous response returns.

Example from the Linux account, reading the key without printing it:

```bash
python3 - <<'PY'
import json, pathlib, urllib.request
c=json.loads((pathlib.Path.home()/'.config/qwen-connect/config.json').read_text())
request=urllib.request.Request('http://127.0.0.1:8790/v1/execute',
    data=json.dumps({'name':'run','args':{'command':'sudo -n id'}}).encode(),
    headers={'Content-Type':'application/json','Authorization':'Bearer '+c['apiToken']})
print(urllib.request.urlopen(request).read().decode())
PY
```

## Server tunnel protocol

All tunnel endpoints are on your inference server's HTTPS origin:

* `POST /device/pair`: `{code,name}` exchanges an unexpired single-use pairing code for `{id,token,name}`.
* `POST /device/poll`: device bearer key plus `{info}`; waits up to 25 seconds for `{jobs:[...]}`.
* `POST /device/result`: same bearer key plus `{id,output,exit,error}`; results accepted only for pending jobs belonging to this device.

Jobs contain `{id,kind:"execute",name,args}` or `{id,kind:"cancel",target}`. The connector continues polling while a command executes. Failed result delivery is retried while connected. Execution requests are held in server memory only, removed on cancellation, and never replayed after a server restart. A lost server connection cancels running command groups after 90 seconds of failed polls. Revoked credentials return 401 and stop the connector.

## Browser controller API

Existing authenticated cookie and CSRF token are required. `GET /api/devices` lists paired computers. `POST /api/devices/pairing` creates a one-use ten-minute code. `POST /api/devices/DEVICE_ID/revoke` revokes access. Set `X-Qwen-Device: DEVICE_ID` on conversation and status API requests to target Linux. `host` selects the inference server. Conversations belong to one target. Start/stop Qwen operate on the inference server's shared model.
