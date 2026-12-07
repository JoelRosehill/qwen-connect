<h1 align="center">Qwen Connect</h1>

<p align="center">
  <em>Control your own computers from a browser chat, with signed commands and no inbound ports.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/controller-node.js-3c873a?style=flat-square&labelColor=0a0a0a&logo=node.js&logoColor=white">
  <img src="https://img.shields.io/badge/model-qwen-6b46c1?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/runtime-ollama-8a8a8a?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/signing-ed25519-000000?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/ports-none%20inbound-3fb950?style=flat-square&labelColor=0a0a0a">
</p>

---

## Overview

Qwen Connect puts a chat interface in front of your own machines. A Windows controller runs Qwen locally through Ollama, the browser talks to it, and small signed agents on Windows, macOS or Linux execute the resulting commands.

The important design choice is the direction of the connection: every remote machine dials **out** to the controller, so no router port is opened and no inbound firewall rule is needed.

```text
browser chat  --- HTTPS --->  controller (Windows + Ollama / Qwen)
                                   ^
                                   |  outbound, signed, Ed25519
                    +--------------+--------------+
                    |                             |
             Windows agent                macOS / Linux agent
```

## Why it is built this way

- **No port forwarding.** Agents connect outbound to the controller. The network only needs to allow outbound HTTPS.
- **Signed jobs.** Each agent holds an Ed25519 identity and verifies expiring, server-signed jobs bound to its device. Pairing codes are single use, replays are rejected and devices can be revoked.
- **Two privilege levels.** Standard mode runs with the signed-in user's permissions. Admin mode requires a local UAC or sudo approval at install time.
- **Bring your own routing.** Optional profiles exist for Tailscale (native or userspace), self-hosted WireGuard, an SSH SOCKS proxy, Tor, Proton Free and WARP. Nothing is forced.
- **Local first.** The model, conversations and pairing state stay on the controller.

## Components

| Path | What it is |
|---|---|
| `outputs/qwen-web/` | Controller: Qwen and Ollama bridge, browser UI, pairing, agent job queue |
| `outputs/qwen-connect-client/` | Shared headless agent, launchers and security guide |
| `outputs/qwen-connect-linux/` | Linux agent source and installer |
| `Start-Web.cmd` | Starts the controller and opens the chat |
| `Start-Private.cmd` | Controller on localhost only |
| `Start-Tailscale.cmd` | Controller behind Tailscale Serve, private HTTPS |

## Run

Requirements: Windows, Ollama with a Qwen model pulled, Node.js 24 or newer.

```bat
Start-Web.cmd
```

Then in the web controller:

1. Choose **Connect a computer**, pick the operating system and Standard or Admin, and download the client folder.
2. Extract it on the target machine and run the matching launcher.
3. Enter a fresh pairing code from the controller.

`Start-Private.cmd` keeps everything on localhost. `Start-Tailscale.cmd` gives a private HTTPS address on your tailnet. Public tunnel mode is opt-in per session.

## Security notes

- The agent is a remote command executor by design. Treat a paired device as equivalent to shell access on that machine.
- Keep the controller reachable only over TLS: Tailscale Serve, a tunnel, or a reverse proxy you control.
- Admin mode is a deliberate escalation. The installer asks the operating system for permission, and the uninstaller removes the sudo rule it added.
- Read `outputs/qwen-connect-client/SECURITY.md` before exposing anything beyond localhost.

## What is not included

Generated client ZIPs, Node runtimes, Tor binaries, model weights, private runtime state, existing pairings and conversation history are intentionally excluded. Build them from source or use the controller's download page.
