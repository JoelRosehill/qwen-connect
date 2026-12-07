# Verification — 15 October 2026

- Public HTTPS page loads; unauthenticated model-control requests return 401.
- The requested `joels` login succeeds locally and through the public HTTPS address. Password is stored as a salted scrypt hash, outside the public directory.
- HTTPS login sets a Secure, HttpOnly, SameSite session cookie. Missing CSRF tokens and cross-origin mutations return 403.
- Qwen 3.8 27B IQ4_XS loads through the Start Qwen control with an 8,192-token agent context.
- Through OpenCode, Qwen executed a terminal command, wrote `agent-check.txt` in the private test directory, and read back `Qwen agent connection OK`. The initial Unix command failed; Qwen recovered with PowerShell. Agent instructions now specify the actual PowerShell environment.
- Two simultaneous prompt requests returned 202 and 409: one accepted task, one blocked overlapping task.
- Stop task canceled the active task while another conversation was displayed. OpenCode recorded MessageAbortedError and no busy sessions remained; Qwen stayed loaded.
- Stop Qwen unloaded the model. Web service remains available with the model stopped.
- OpenCode, Ollama, the provider bridge, and the web service listen only on 127.0.0.1. Only the authenticated web service is tunneled publicly.
- Final captures inspected: desktop 1366×900, phone 390×844, and Codex panel 319×1359. The finish reviewer scored the four material fixes resolved (desktop visibility, request synchronization, global task cancellation controls, and tool disclosure persistence).
- Browser and server JavaScript pass syntax checks; the start PowerShell script parses without errors.

Limitations: the public Quick Tunnel address changes when restarted; PC must stay awake and online. The agent has the current Windows user's rights and cannot bypass administrator restrictions. Image input and arbitrary graphical-app control were not tested. Performance varies with prompt size and available RAM.
