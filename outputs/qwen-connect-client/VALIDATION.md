# Validation

Automated checks cover request/job signatures, nonce replay, payload/path tampering, job target/expiry/pinned-key validation, Windows DPAPI round-trip, TLS URL requirements, SOCKS remote hostname forwarding and no direct fallback.

The agent's server-address command is also checked with selected Tor/Tailscale profiles, while the direct profile continues to reject public plain HTTP.

Real Windows and Linux clients paired with an isolated broker using the production protocol and orchestration loop. The Windows client ran real PowerShell as an unelevated user; the Linux client ran real Bash as UID 65534. Both wrote and read local proof files, returned signed job results, rejected unsigned/replayed requests after upgrade, canceled process trees/groups and exited after revocation. These tests used a deterministic inference fixture; the real Qwen model's native Linux tool loop was tested earlier in the project.

Linux systemd unit syntax is verified with systemd-analyze, including paths with spaces. macOS plist structure is validated with plistlib. Windows scripts are parsed as PowerShell. Node and bundled Tor archives are SHA256-checked against official manifests. macOS execution, macOS privacy prompts, Windows UAC/elevated startup and actual third-party VPN account login cannot be exercised on this Windows/WSL host and are not claimed as tested.

The actual Windows Standard installer and Linux Standard installer also passed the same isolated command, authentication, cancellation and revocation flow. Windows test startup persistence was disabled to avoid registering a test installation. The Linux launcher ran as UID 65534 with a private fixture home, using its non-systemd background fallback. Production device credentials and the existing Linux pairing were not used as test fixtures.

Separate Windows and Linux legacy fixtures upgraded to signed protocol 2 without a pairing code and retained their original device ID and bearer token. Their real shell commands, cancellation and revocation checks then passed under the upgraded identity.

Free VPN/provider accounts and owned exit nodes are not provisioned by these tests. The native WireGuard/Tailscale exit setup helpers are syntax-checked without altering host routing. No macOS or elevated Windows execution is claimed.

Bundled Tor was launched through the shipped routing profile on both Windows and Linux. Both returned HTTPS responses from the Tor Project's IP-check endpoint with `IsTor: true`. Tor helper data stayed in temporary fixture state, and helpers were stopped afterward. This verifies the Qwen SOCKS transport, not whole-machine routing or anonymity.
