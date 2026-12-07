# Qwen Connect — headless computer API

The Qwen model and tool orchestration run on your Windows server. This client runs only a command/file API and an outbound authenticated connection. It has no chat UI and downloads no model.

## Launch

Extract the entire package onto the computer to control. Open the web controller, create a pairing code, then launch:

| System | Standard user | Admin |
|---|---|---|
| Windows | Double-click `Start-Standard.cmd` | Double-click `Start-Admin.cmd`, approve UAC locally |
| macOS | `bash Connect-Standard.command` | `bash Connect-Admin.command`, enter sudo password locally |
| Linux | `bash Connect-Standard.sh` | `bash Connect-Admin.sh`, enter sudo password locally |

The server address is preset in server.txt. Override it with `-Server https://YOUR-SERVER` on Windows or `--server https://YOUR-SERVER` on macOS/Linux. The launcher asks for a one-use pairing code. Existing paired credentials are reused. Select the computer in the web controller to send tasks.

Standard mode grants no privileges and never requests UAC/sudo. It runs with the account's existing rights, which can already include elevated permissions configured elsewhere; it is not a sandbox. Windows Standard refuses to launch from an elevated shell. Linux Standard refuses root. Admin mode requires one local OS approval. No admin passwords are sent to the server or stored by this application.

Windows Admin launches an elevated process and registers a task for future logins. macOS/Linux Admin run the process as the installing user and add an account-wide passwordless sudo rule, so commands can use `sudo -n`. That rule also applies to other processes of the same account. The uninstaller removes only the managed rule. Uninstall the Admin installation before permanently switching to Standard if you want that permission removed.

## Startup and stop

Windows uses a per-user login startup entry (Standard) or an elevated login task (Admin). It starts after the account signs in; a boot-time Windows service without login is not configured. The process is hidden, including while the screen is locked. Use Stop.cmd, Status.cmd and Uninstall.cmd. For an Admin install, launch Uninstall from an Administrator PowerShell with `-Mode Admin` if UAC is needed.

Linux Standard uses a systemd user service when available; Linux Admin uses a system service. macOS Standard uses a LaunchAgent and Admin a LaunchDaemon. User startup generally requires a login session. Without a supported manager, Linux starts in the background and prints the restart instruction. Use `~/.local/share/qwen-connect/run.sh status`, `run.sh stop` and `uninstall.sh`.

macOS privacy permissions (including protected folders and Full Disk Access) still apply. Approve needed access through macOS itself. The client does not bypass TCC, Gatekeeper or Windows UAC. macOS packages are not notarized installers; launching via `bash` may still be subject to local OS policy.

## Free routing profiles

HTTPS works immediately without a VPN account. Optional free profiles add Tailscale/exit nodes, WireGuard, SSH SOCKS5, bundled Tor, Proton VPN Free and Cloudflare WARP. Use one profile at a time. See SECURITY.md for working configuration commands, required external setup and the difference between an application proxy and a whole-device VPN.

Examples from the installed application folder:

```bash
./bin/node network.mjs profiles
./bin/node network.mjs configure tor
./bin/node network.mjs check
```

Windows equivalent: `powershell -File Network.ps1 profiles` and `powershell -File Network.ps1 configure tor`. Stop and restart the client after changing its profile. A managed Tor/SSH helper is stopped with the client. `check` briefly starts then stops managed helpers.

## Credentials and compatibility

The local API stays on 127.0.0.1:8790 and requires a separate bearer key. Device credentials and private signing keys use Windows DPAPI plus a current-user/SYSTEM file ACL, or Unix mode 600 inside a mode 700 folder. Windows stores state in `%LOCALAPPDATA%\QwenConnect`; macOS/Linux use `~/.config/qwen-connect`. Do not copy state files into a distributable archive.

New clients pin the server signing key during HTTPS pairing and sign subsequent requests. Expiring server-signed jobs are bound to the paired computer and accepted once. An existing Linux client can continue with its original token; the new client upgrades that device to signatures when first launched with the saved state. Once upgraded, the older unsigned client cannot use that identity.

Bundled Node runs on x64 and ARM64. Linux needs glibc compatible with Node 24; Alpine/musl needs its own runtime. Bundled Tor is available for Windows x64, Linux x64 and both macOS CPUs. Linux/Windows ARM64 can use an already-installed compatible Tor with `--executable /path/to/tor`, or an existing loopback SOCKS service with `--managed false`.

The current Cloudflare Quick Tunnel address changes on a server/tunnel restart. Run `run.sh server https://NEW-SERVER` (Unix) or `bin\node.exe agent.mjs server https://NEW-SERVER` (Windows) and restart the API. A Tailscale private hostname or an owned permanent hostname avoids depending on a temporary public name.

See API.md and VALIDATION.md for protocol details and actual test coverage.
