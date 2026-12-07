#!/bin/bash
set -euo pipefail
USER_ID="$(id -u)"; DEST="$HOME/.local/share/qwen-connect"; STATE="$HOME/.config/qwen-connect"
[[ -z "${SUDO_USER:-}" || "${SUDO_USER}" == root ]] || { echo 'Run uninstall.sh without prefixing sudo.' >&2; exit 1; }
ROOT_CMD=(); if ((USER_ID != 0)); then ROOT_CMD=(sudo); sudo -v; fi
if [[ -f "$STATE/service.pid" ]]; then
 API_PID="$(cat "$STATE/service.pid")"
 if [[ "$API_PID" =~ ^[0-9]+$ && -f "/proc/$API_PID/cmdline" ]] && grep -zqF "$DEST/agent.mjs" "/proc/$API_PID/cmdline"; then kill "$API_PID" || true; fi
fi
if [[ -f "/etc/systemd/system/qwen-connect-$USER_ID.service" ]]; then
 "${ROOT_CMD[@]}" systemctl disable --now "qwen-connect-$USER_ID.service"
 "${ROOT_CMD[@]}" rm -f -- "/etc/systemd/system/qwen-connect-$USER_ID.service"
 "${ROOT_CMD[@]}" systemctl daemon-reload
fi
POLICY="/etc/sudoers.d/qwen-connect-$USER_ID"
if "${ROOT_CMD[@]}" test -f "$POLICY"; then
 "${ROOT_CMD[@]}" grep -qxF "# Managed by Qwen Connect for uid $USER_ID" "$POLICY" || { echo 'Unrecognized sudo policy; leaving it in place.' >&2; exit 1; }
 "${ROOT_CMD[@]}" rm -f -- "$POLICY"
 "${ROOT_CMD[@]}" visudo -cf /etc/sudoers
fi
# Both paths are fixed account-local installation directories, never caller input.
[[ "$DEST" == "$HOME/.local/share/qwen-connect" && "$STATE" == "$HOME/.config/qwen-connect" && "$HOME" == /* && "$HOME" != / ]] || exit 1
rm -rf -- "$DEST" "$STATE"
echo 'Removed the Linux service, its credentials, and its managed sudo policy. Revoke this computer in the web controller too.'
