# Free connection and privacy options

All bundled software is free. Tailscale's Personal plan is free for eligible personal use; Proton requires its Free plan. No subscriptions, paid exit services, cloud VMs, WARP+ or Mullvad are purchased or configured. Self-hosted routing uses an exit computer/server you already own; its electricity, bandwidth and any hosting bill are outside the application.

## Select a profile

Run commands below from the installed app directory. On Windows use `bin\node.exe`; on Unix use `./bin/node`. Configuration is stored privately. Restart the client after configuring a profile.

| Profile | Scope | One-time setup |
|---|---|---|
| direct | Qwen API over HTTPS | None; normal certificate verification stays enabled |
| tailscale | Private tailnet and optional exit node | Free account, installed/authenticated Tailscale and an owned exit node |
| tailscale-userspace | Qwen traffic through a SOCKS proxy, no kernel TUN | Unix userspace tailscaled plus free login |
| wireguard | Native VPN; Qwen checks configured interface | Owned WireGuard endpoint, peer config and OS-level tunnel setup |
| ssh | Qwen traffic through a managed loopback SOCKS5 tunnel | Owned SSH endpoint, key and already-verified known_hosts entry |
| tor | Qwen traffic through managed Tor SOCKS5 | Bundled Tor on supported CPUs or an existing Tor process |
| proton | Native Proton VPN; Qwen checks configured interface | Official app/CLI, a Free account and active VPN |
| warp | Qwen traffic through WARP's loopback SOCKS proxy | Official WARP installation, registration and proxy mode |

### Tailscale and self-hosted exits

Install and sign in to [Tailscale](https://tailscale.com/download) on the server and client using the [free personal plan](https://tailscale.com/pricing). Enable an [owned exit node](https://tailscale.com/docs/features/exit-nodes) if you also want public traffic to leave through that machine. The included `security/Setup-Tailscale-Exit-Linux.sh` configures an existing Linux Tailscale install to advertise an exit node; an owner must approve it in the Tailscale console.

```bash
./bin/node network.mjs configure tailscale --exit-node YOUR-OWN-NODE
./bin/node network.mjs enable
./bin/node network.mjs check
```

No-admin Unix userspace alternative, after installing standalone Tailscale binaries:

```bash
./bin/node network.mjs configure tailscale-userspace --exit-node YOUR-OWN-NODE
```

Authenticate your private daemon once with `tailscale --socket "$HOME/.config/qwen-connect/tailscaled.sock" up`. Use the daemon command in Tailscale's [userspace networking docs](https://tailscale.com/docs/concepts/userspace-networking) to keep it running during initial browser login. The client starts the daemon and uses its loopback SOCKS proxy afterward. Windows uses its installed Tailscale service or one of the portable SSH/Tor options.

On the inference server, `Start-Tailscale.ps1` publishes localhost through Tailscale Serve, without starting the public Cloudflare tunnel. Only authenticated tailnet members with permitted ACLs can reach that hostname. Existing application login and device pairing remain required.

### WireGuard

Use an owned Linux exit server and an appropriate peer configuration. The included `security/Setup-WireGuard-Exit-Linux.sh --endpoint YOUR-PUBLIC-HOST` generates private server/client keys and a full-tunnel configuration on that server. It expects WireGuard and iptables packages already installed. It requires root and one reachable UDP endpoint, normally 51820; behind a home router that optional exit server may require UDP forwarding. The ordinary HTTPS connector requires no inbound router port.

```bash
./bin/node network.mjs configure wireguard --config /private/path/client.conf --interface wg0
./bin/node network.mjs enable
./bin/node network.mjs check
```

Use the actual interface name created by your imported config. Windows uses its official WireGuard tunnel service; macOS/Linux use wg-quick. The native client and driver may require admin setup. Qwen Standard mode can use a VPN someone has already installed. Enable the VPN's full-tunnel/kill-switch settings to cover all applications; an active-interface check alone is not a system-wide kill switch. [Official WireGuard setup](https://www.wireguard.com/quickstart/).

### SSH dynamic forwarding

Verify the server fingerprint and establish a known_hosts entry using your normal SSH workflow first. The helper uses key authentication, BatchMode, strict host checking, a loopback-only SOCKS listener, and keepalives. It never disables host verification or stores an SSH password.

```bash
./bin/node network.mjs configure ssh --host YOUR-SSH-SERVER --user YOUR-USER --identity-file /private/path/id_ed25519
./bin/node network.mjs check
```

The SSH server can be the inference server itself. With its web service listening only on localhost, `agent.mjs server http://127.0.0.1:8787` through this SOCKS profile reaches the SSH server's loopback service. Public HTTPS server URLs work too. [OpenSSH dynamic forwarding and strict checking](https://man.openbsd.org/ssh.1).

### Tor

```bash
./bin/node network.mjs configure tor
```

The bundled [Tor expert binaries](https://www.torproject.org/download/tor/) were fetched from Tor's official HTTPS distribution and SHA256-checked against its published manifest. There is no independent GPG signature verification in this build. Tor does not need admin privileges. First bootstrap may be slow or blocked on a particular network. An existing Tor Browser SOCKS port can be selected with `configure tor --managed false --port 9150` while Tor Browser is running.

Destination names are sent to the SOCKS proxy rather than resolved by the Qwen transport on the local network. A `.onion` server address can be used when you separately configure an owned onion service. Qwen authentication and signing still apply. Public Cloudflare endpoints may restrict Tor exit traffic; use an owned private/onion endpoint if necessary.

### Proton VPN Free

Use the official [Proton VPN Free](https://protonvpn.com/free-vpn/download), create/sign in to your own Free account and connect. No Proton credentials are collected by Qwen. On supported Linux systems the included enable helper calls the official `protonvpn connect` command; macOS/Windows use the official app. [Official Linux CLI commands](https://protonvpn.com/support/use-linux-cli).

```bash
./bin/node network.mjs configure proton --interface proton0
./bin/node network.mjs enable
./bin/node network.mjs check
```

Replace proton0 with the actual VPN interface (often a utun interface on macOS). The API pauses requests when that interface disappears. This verifies interface presence, not the provider identity or every routing rule. Use the official app's kill switch for whole-device protection. Login to an account and installation of its VPN driver remain local setup steps.

### Cloudflare WARP

Install the [official free WARP client](https://developers.cloudflare.com/warp-client/get-started/), complete its local registration, and enable local proxy mode. `network.mjs enable` uses current `warp-cli mode proxy`, `warp-cli proxy port 40000` and `warp-cli connect` commands. On a different CLI version, configure its documented proxy mode through the installed client instead.

```bash
./bin/node network.mjs configure warp --port 40000
./bin/node network.mjs enable
./bin/node network.mjs check
```

WARP uses MASQUE in current clients and is not an anonymity service or a country selector. [Cloudflare's current mode descriptions](https://developers.cloudflare.com/warp-client/warp-modes/).

## Secure egress for command traffic

The routing profiles above protect the control connection to the hub. They do not change the traffic that the commands Qwen runs generate (downloads, curl, apt, git). **Secure egress** routes that command traffic through a loopback proxy, bundled Tor by default, and is independent of the control profile. It is off by default (commands use the normal network / local wifi) and toggles from the web controller or the CLI.

```bash
./bin/node network.mjs egress tor        # route command traffic through bundled Tor (wrapped where possible)
./bin/node network.mjs egress tor --wrap false   # proxy env only, no command wrapping
./bin/node network.mjs egress proxy --proxy socks5h://127.0.0.1:1080   # use your own loopback proxy
./bin/node network.mjs egress off         # back to the normal network
./bin/node network.mjs egress status
```

When on, every command runs with `http_proxy`, `https_proxy` and `all_proxy` set to the egress proxy (with `no_proxy` for loopback), so curl, wget, git, apt, pip and npm route through it. On Linux/macOS, if `proxychains4` (or `torsocks`) is installed, commands are also wrapped so dynamically-linked tools that ignore proxy env still route through the proxy. It is **fail-closed**: while egress is on but its proxy is not ready, commands are refused rather than sent in the clear. Turning it off (CLI or the controller toggle) restores the normal network so you can use local wifi and reach LAN hosts.

Limits: raw-socket tools (for example `nmap` SYN scans, `ping`) do not use TCP connect and are not covered by proxy env or torsocks; for whole-device coverage use the WireGuard full-tunnel profile. Tor carries TCP only. A toggle takes effect on new commands within a few seconds of the controller push, or on the next service start after a CLI change.

## What is protected

TLS verifies certificates, device requests and expiring jobs are signed, replayed jobs are rejected, pairing is single-use, and access can be revoked. SOCKS profiles have no automatic direct fallback. Windows secret files are DPAPI-protected for the local account and ACL-restricted. Unix state is protected by account ownership and mode 700/600; it is not encrypted at rest by this client. Full-disk encryption remains an OS feature.

These application proxies cover the Qwen control connection. They do not force every program launched by the model to use a proxy. Whole-device traffic requires an appropriately configured native VPN. A network administrator can still observe connection metadata and that a tunnel is in use. HTTPS, an exit node, VPN or Tor does not make a compromised endpoint safe or guarantee anonymity. The inference server and its operator receive task text, file contents and command output.

## Admin boundary and legacy clients

Standard means no new admin grant, not a filesystem sandbox. Admin means the local owner explicitly approves elevated access. Linux/macOS managed sudo rules grant the installing account full passwordless sudo until removed. Windows Admin requires real UAC approval; macOS privacy controls still apply.

Legacy Linux devices retain their valid bearer credentials and TLS connection. Signed protocol 2 activates when the new client reuses and upgrades their existing state, or when a new client pairs. Unsigned legacy devices are reported as protocol 1; the server does not mislabel them as signed.
