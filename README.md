# Qwen Connect

Control your own computers from a browser chat. A Windows machine runs Qwen locally, the browser talks to it, and small signed agents on Windows, macOS or Linux execute the resulting commands — without opening a single inbound port.

```
browser chat  ──HTTPS──►  controller (Windows + Ollama/Qwen)
                                ▲
                                │  outbound, signed, Ed25519
                     ┌──────────┴──────────┐
                 Windows agent        macOS / Linux agent
```

## Why it is built this way

- **No port forwarding.** Every remote machine dials out to the controller. The network only needs to allow outbound HTTPS.
- **Signed jobs.** Agents hold an Ed25519 identity and verify expiring, server-signed jobs bound to their device. Pairing codes are single-use; replay is rejected; devices can be revoked.
- **Two privilege levels.** Standard mode runs with the signed-in user's permissions. Admin mode requires a local UAC/sudo approval at install time.
- **Bring your own routing.** Optional profiles for Tailscale (native or userspace), self-hosted WireGuard, SSH SOCKS, Tor, Proton Free and WARP. Nothing is forced on you.
- **Local-first.** The model, conversations and pairing state stay on the controller.

## Components

| Path | What it is |
|---|---|
| `outputs/qwen-web/` | Controller: Qwen/Ollama bridge, browser UI, pairing, agent job queue |
| `outputs/qwen-connect-client/` | Shared headless agent, launchers and security guide |
| `outputs/qwen-connect-linux/` | Linux agent source and installer |
| `Start-Web.cmd` | Starts the controller and opens the chat |
| `Start-Private.cmd` | Controller on localhost, no tunnel |
| `Start-Tailscale.cmd` | Controller behind Tailscale Serve (private HTTPS) |

## Run

Requirements: Windows, [Ollama](https://ollama.com) with a Qwen model pulled, Node 24+.

```bat
Start-Web.cmd
```

Then in the web controller:

1. **Connect a computer** → pick the OS and Standard/Admin → download the client folder.
2. Extract it on the target machine and run the matching launcher.
3. Enter a fresh pairing code from the controller.

`Start-Private.cmd` keeps everything on localhost. `Start-Tailscale.cmd` gives you a private HTTPS address on your tailnet. The public-tunnel mode is opt-in per session.

## Security notes

- The agent is a remote command executor by design. Treat a paired device as equivalent to shell access on that machine.
- Keep the controller reachable only over TLS (Tailscale Serve, a tunnel, or a reverse proxy you control).
- Admin mode is a deliberate escalation; the installer asks the OS for permission and the uninstaller removes the sudo rule it added.
- Read `outputs/qwen-connect-client/SECURITY.md` before exposing anything beyond localhost.

## What is not included

Generated client ZIPs, Node runtimes, Tor binaries, model weights, private runtime state, existing pairings and conversation history are intentionally excluded. Build them from source or use the controller's download page.
