# Qwen computer assistant

A password-protected browser controller backed by the local Qwen 3.8 27B Uncensored IQ4_XS model. This server runs the model and agent orchestration. Paired Windows, macOS and Linux computers run only a headless command API.

## Open it

Double-click **Start-Web.cmd**. It starts the background service and opens the current public HTTPS address. **Open-Public-Chat.url** also opens the current public address while the service is running.

Sign in as **joels**, using the password you supplied in chat. Only a salted password hash is stored by this application.

The local address is http://127.0.0.1:8787. The public URL uses HTTPS on port 443 through Cloudflare Tunnel; no router port forwarding is needed. This temporary address changes when the service restarts. The PC must remain powered on, awake, and online. For a permanent hostname, a named Cloudflare Tunnel with a domain would need to be configured.

## Use it

1. Select **Control computer**, click **Start Qwen** and wait for Ready. Loading can take a few minutes.
2. Enter your request. Qwen uses OpenCode for this Windows server or the headless API for a paired computer. Expand activity entries to see the tool input and output.
3. **Stop task** interrupts the current agent task. **Stop Qwen** interrupts the task and unloads this model from memory.
4. **New chat** starts a separate conversation. Conversations persist and belong to the selected computer. One Qwen task runs at a time across all computers.

### Secure egress (command traffic)

The tunnel between the hub and a client is already encrypted. **Secure egress** additionally routes the traffic that Qwen's commands generate (downloads, curl, apt, git) through bundled Tor, toggled with a switch in the computer controls. Off by default: commands use the normal network and local wifi. It works for a paired computer (bundled Tor in the client) and for This server / OpenCode (bundled Tor in `bin/tor`, toggling restarts OpenCode so its shells inherit the proxy env). Fail-closed: while on but not ready, commands are refused rather than sent in the clear. Raw-socket tools (nmap SYN, ping) are not covered by the proxy; use a WireGuard full-tunnel for whole-device coverage. See the client `SECURITY.md` for the CLI and details.

### Queue, goal mode, and working memory

For a paired computer, each conversation has three autonomous aids (they do not apply to the This server / OpenCode target):

- **Message queue.** Type a message and press **Queue** to stack it instead of sending now. Queue up to 20; when Qwen finishes one, the server sends the next automatically, even with the browser closed. If the model is stopped, the server loads it to work the queue. Remove a queued item with its × or **Clear all**.
- **Goal mode.** Press **Goal mode**, enter a goal and a max-step cap. Qwen then works toward the goal step by step on its own, continuing after each step instead of waiting for you, until it calls its `goal_complete` tool (done or blocked) or hits the cap. **Stop always works:** Stop pauses the run and keeps the queue and goal so you can Resume, and you can End goal at any time. The cap and the pause control are safety limits; goal mode is not an uninterruptible mode.
- **Working memory (rails).** Qwen keeps a short plan (goal, steps, key facts) with a `plan` tool, shown in the **Plan** card. The plan is re-shown to the model every step, so on this small-context model it does not lose the thread of a long task. This is extra scaffolding, not a limit on the model; disable it with `QWEN_RAILS=off` to compare.

These run in the custom Qwen tool loop (`remote-computers.mjs`) and persist per conversation in `work/qwen-web-runtime/remote-chats`. Only one task runs at a time across all computers.

### Skills (persistent playbooks)

Qwen can teach itself reusable procedures. When it finishes a task worth repeating it can save a **skill** — a named set of steps with keywords — and in any later session it searches, reads and follows that skill instead of working the task out again. Saving a skill under an existing name edits or translates it. Skills are shared across every session and every paired computer. They are stored as JSON files in `work/qwen-web-runtime/skills`, outside the served public directory and never included in client packages; delete a file there to remove a skill by hand. The model manages them through the `skill_save`, `skill_search`, `skill_get`, `skill_list` and `skill_delete` tools, which run on this server and need no paired computer.

## Connect a computer

Choose **Connect a computer**, your operating system, and Standard or Admin access. Download and extract the ZIP, then run its matching launcher: Windows `Start-Standard.cmd` / `Start-Admin.cmd`; macOS `bash Connect-Standard.command` / `bash Connect-Admin.command`; Linux `bash Connect-Standard.sh` / `bash Connect-Admin.sh`. Enter a one-use pairing code from the controller. The ready-to-copy folders and six ZIPs are also in `C:\Users\JoelRosehill\Downloads\Qwen-Connect-Clients`. Each OS package includes x64 and ARM64 Node runtimes.

Clients run a bearer-protected API on loopback port 8790 and poll this server over outbound HTTPS. New connections use signed requests and server-signed jobs with replay and expiry checks. No router or Wi-Fi port forwarding is required. Qwen sees the selected computer's actual OS, shell, home, working directory and permission mode. Clients receive no model or OpenCode installation. Commands run automatically after pairing. Standard mode uses normal user permissions; Admin requires local OS approval and, on Unix, installs the requested account-wide passwordless sudo rule. Windows Admin uses UAC and an elevated logon task. The client README explains startup limitations and removal.

Revoking a computer invalidates its connection credential and cancels its active task. It does not remove its local sudo rule; use its uninstaller for that. Existing Linux v1 pairings remain supported and upgrade signing when the new installer reuses their state. The temporary public server address changes after a restart. Pass the new `--server` / `-Server` address to the installer, or use the installed agent's `server https://NEW-SERVER` command and restart it.

The client `SECURITY.md` covers free Tailscale, WireGuard, SSH SOCKS, Tor, Proton Free and WARP routing profiles. These are selectable alternatives with different requirements, not VPNs automatically activated together. Root `Start-Private.cmd` disables the public tunnel; `Start-Tailscale.cmd` uses an existing authenticated Tailscale installation for private HTTPS.

Double-click **Stop-Web.cmd** on this PC to stop public access and the background services managed by this app, and unload Qwen. Signing out only ends your browser session; it does not stop the model.

## Access and configuration

OpenCode runs under your current Windows account, with automatic permission for the configured file and terminal tools, including paths outside its initial workspace. It has the same filesystem and application rights as that account; it does not bypass Windows administrator restrictions. Anyone signed in can instruct the agent to change files and run commands.

Initial working directory: the Qwen Connect project root, currently `C:\Users\JoelRosehill\Documents\Code Projects\Qwen Connect`. Other locations can be named explicitly in a prompt.

This web app uses the `qwen38-agent` profile: the same installed 4-bit weights, with an 8,192-token context for tool use. The ordinary `qwen38-uncensored` terminal profile retains its 4,096-token context. Profiles share the weights, so no second model download is required. Close memory-heavy programs when using the agent.

The chat service listens locally on port **8787**. OpenCode (**4096**), Ollama (**11434**), and the local provider bridge (**11435**) also listen only on the loopback interface. Cloudflare exposes only the authenticated web app. The browser polls for updates, which works without Server-Sent Events on Quick Tunnels.

The app's private password hash, internal service credential, logs, and current URL are in `work/qwen-web-runtime` beside the outputs folder, outside the served public directory. Do not publish or share that private folder. Source files and configuration are in this folder; browser assets are in `public/`.

`opencode.json` applies to this service and does not overwrite your global OpenCode configuration. `server.mjs` manages the web app, model controls, and local backend processes. No cloud language-model provider is used. Cloudflare carries the encrypted web connection between your browser and this PC.
