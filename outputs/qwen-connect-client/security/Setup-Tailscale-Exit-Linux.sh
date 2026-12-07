#!/bin/bash
set -euo pipefail
[[ "$(uname -s)" == Linux ]] || { echo 'Run on the Linux exit node you own.' >&2;exit 1; }
command -v tailscale >/dev/null || { echo 'Install the official free Tailscale client from https://tailscale.com/download/linux first.' >&2;exit 1; }
sudo -v
SETTING_FILE=/etc/sysctl.d/99-qwen-exit-node.conf
if sudo test -e "$SETTING_FILE";then sudo grep -qxF '# Managed by Qwen Connect exit-node setup' "$SETTING_FILE" || { echo 'An unrelated sysctl file exists. Refusing to replace it.' >&2;exit 1; };fi
TEMP="$(mktemp)";trap 'rm -f -- "$TEMP"' EXIT
printf '# Managed by Qwen Connect exit-node setup\nnet.ipv4.ip_forward = 1\nnet.ipv6.conf.all.forwarding = 1\n' >"$TEMP"
sudo install -o root -g root -m 0644 "$TEMP" "$SETTING_FILE";sudo sysctl -p "$SETTING_FILE"
sudo tailscale up --advertise-exit-node
echo 'Approve this owned exit node in your Tailscale console. Use the free Personal plan when eligible.'
