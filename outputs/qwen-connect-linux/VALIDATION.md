# Validation — 2026-10-15

Tested the Windows inference server and an actual Ubuntu Linux environment under WSL through the public HTTPS tunnel.

Passed: authenticated browser login, unauthenticated device-list rejection, one-use public pairing, pairing replay rejection, outgoing Linux heartbeat, local API bearer authentication, Linux file write/read, private credential mode 600, process-group command cancellation, command timeout, conversation target isolation, single-task serialization, device revocation, server model start and stop.

The real Qwen model invoked the Linux `run` tool through the tunnel, wrote `/tmp/qwen-connect-proof.txt`, ran `uname -s` and `sudo -n id -u`, and received verified Linux output. The test used WSL's root account; it did not grant new root privileges. Generated sudoers syntax was validated with visudo-rs, which also exposed and resolved the unsupported requiretty setting on sudo-rs.

Ran the actual Downloads-folder Connect-Linux.sh launcher, installer, background API, and uninstaller in one Linux session. Verified the app and credentials were removed after uninstall and revoked the test device credentials on the server. WSL has no active systemd here, so systemd boot startup and a non-root interactive sudo installation remain untested. ARM64 runtime was downloaded from Node's official site and its archive SHA256 verified; execution was tested on x64 only.

Checked the web controller at 1280×800 and 390×844. Independent finish review accepted the computer selector and pairing extension after moving the pairing action above instructions and clearing drafts/readiness on removed-device fallback. No public router ports were opened.

The public server address is temporary and changes after a tunnel restart. A permanent domain or tunnel is not configured.

## Systemd correction

Reproduced the reported bad unit setting with `systemd-analyze verify`: `WorkingDirectory="/tmp"` was rejected as a non-absolute path. Removed quotes from this setting and added installer-time verification before publishing the service file. Verified the actual installer template for ordinary home directories and paths containing spaces. This is static systemd validation, not a boot-start test.
