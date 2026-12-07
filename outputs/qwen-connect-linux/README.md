# Qwen Connect for Linux

The Linux computer runs only a headless command API. Qwen inference and the agent loop run on your server. Your authenticated web chat selects which computer receives commands.

## Install

1. In the web controller, open **Connect Linux** and create a pairing code.
2. Download and extract the Linux x64 or ARM64 archive. It contains Node.js; no model, OpenCode, or npm installation is needed.
3. Run `./install.sh --server https://YOUR-SERVER --name my-linux-pc` as your normal Linux user. Enter the one-use pairing code when asked.
4. Enter your Linux sudo password locally once when the installer requests it. Select the computer in the web controller and start Qwen.

Commands execute automatically after pairing. The default installer adds full passwordless sudo for the installing Linux account, so Qwen can use `sudo -n` without prompting. This applies to other processes running as that account as well. Use `--without-sudo` if you do not want that account-wide permission. The server never receives or stores your sudo password. Root accounts already have root access and receive no extra sudoers rule.

On a systemd machine the API starts at boot as the installing account. On other Linux systems, the installer starts the API in the background; add `~/.local/share/qwen-connect/run.sh serve` to your preferred startup manager for automatic startup after reboot. Requires Bash and a Linux distribution compatible with Node 24 (glibc 2.28+ on supported x64/ARM64 CPUs). Alpine/musl needs a compatible Node runtime instead.

## Network and credentials

The Linux API listens on **127.0.0.1:8790** and requires a separate local bearer key. An outbound HTTPS long-poll connection receives authenticated jobs from the server; no inbound router port is required. There is no graphical interface on Linux. Normal command input/output, file content, and Linux identity are relayed to your server.

Pairing codes expire in ten minutes and work once. Each computer has its own revocable credential. Credentials live in `~/.config/qwen-connect/config.json` with mode 600, inside a mode 700 directory. The server stores a hash of the device credential. Do not copy this file into public folders.

The temporary Cloudflare server address changes when the server/tunnel restarts. To reconnect, run `~/.local/share/qwen-connect/run.sh server https://NEW-SERVER` then `sudo systemctl restart qwen-connect-$(id -u)`. A permanent domain/tunnel is needed for a permanent server address. Pairing survives an address change.

## Manage

```bash
~/.local/share/qwen-connect/run.sh status
sudo systemctl status qwen-connect-$(id -u)
sudo journalctl -u qwen-connect-$(id -u) -f
sudo systemctl stop qwen-connect-$(id -u)
~/.local/share/qwen-connect/uninstall.sh
```

**Revoke** in the web controller invalidates the computer's tunnel credential and cancels its active task. The API process exits when it sees the revocation. Revoke does not remove Linux sudo permission; use the local uninstaller for that. Ordinary child processes in a canceled command's process group receive TERM then KILL. Deliberately detached processes and services launched by a command require separate cleanup.

The uninstaller removes the systemd unit, local app/config, and only the managed `/etc/sudoers.d/qwen-connect-UID` rule. It leaves files created by tasks intact.

See API.md for direct local API calls and tunnel endpoints.

## Repair an older systemd installation

An earlier installer incorrectly quoted `WorkingDirectory`, causing systemd to report a bad unit file setting. Preserve the existing pairing and repair that line with:

```bash
unit="qwen-connect-$(id -u).service"
sudo sed -i '/^WorkingDirectory=/s/"//g' "/etc/systemd/system/$unit"
sudo systemctl daemon-reload
sudo systemctl enable --now "$unit"
```

The current installer writes the correct setting and verifies the generated unit with `systemd-analyze verify` when available before installing it.
