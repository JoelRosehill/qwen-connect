#!/bin/bash
set -euo pipefail
umask 077
SOURCE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HOME/.local/share/qwen-connect"
STATE="$HOME/.config/qwen-connect"
SERVER=""; NAME="$(hostname)"; ENABLE_SUDO=1
while (($#)); do
 case "$1" in
  --server) SERVER="${2:?Server URL required}"; shift 2;;
  --name) NAME="${2:?Computer name required}"; shift 2;;
  --without-sudo) ENABLE_SUDO=0; shift;;
  *) printf 'Unknown option: %s\n' "$1" >&2; exit 1;;
 esac
done
[[ -n "$SERVER" ]] || { echo 'Usage: ./install.sh --server https://YOUR-SERVER [--name my-linux-pc] [--without-sudo]'; exit 1; }
[[ "$(uname -s)" == Linux ]] || { echo 'This installer requires Linux.' >&2; exit 1; }
[[ -z "${SUDO_USER:-}" || "${SUDO_USER}" == root ]] || { echo 'Run install.sh as your normal user, without prefixing sudo. It requests sudo when needed.' >&2; exit 1; }
USER_NAME="$(id -un)"; USER_ID="$(id -u)"
[[ "$USER_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_.-]*\$?$ ]] || { echo 'Unsupported Linux account name.' >&2; exit 1; }
[[ "$HOME" != *'%'* && "$HOME" != *'"'* && "$HOME" != *$'\n'* && "$HOME" != *'\'* ]] || { echo 'Unsupported characters in home directory.' >&2; exit 1; }
chmod +x "$SOURCE/bin/node" "$SOURCE/run.sh" "$SOURCE/uninstall.sh"
"$SOURCE/bin/node" --version >/dev/null || { echo 'The bundled Node runtime does not run on this CPU or Linux distribution.' >&2; exit 1; }
mkdir -p "$DEST" "$STATE"; chmod 700 "$DEST" "$STATE"
if [[ "$SOURCE" != "$DEST" ]]; then
 cp "$SOURCE/agent.mjs" "$SOURCE/run.sh" "$SOURCE/uninstall.sh" "$SOURCE/README.md" "$SOURCE/API.md" "$DEST/"
 mkdir -p "$DEST/bin"; cp "$SOURCE/bin/node" "$DEST/bin/node.new"; mv -f -- "$DEST/bin/node.new" "$DEST/bin/node"
 [[ ! -f "$SOURCE/NODE-LICENSE" ]] || cp "$SOURCE/NODE-LICENSE" "$DEST/"
 chmod 755 "$DEST/bin/node" "$DEST/run.sh" "$DEST/uninstall.sh"
fi
export QWEN_CONNECT_STATE="$STATE"
"$DEST/run.sh" pair --server "$SERVER" --name "$NAME"

ROOT_CMD=(); if ((USER_ID != 0)); then ROOT_CMD=(sudo); fi
SYSTEMD=0; [[ ! -d /run/systemd/system ]] || SYSTEMD=1
if ((ENABLE_SUDO || SYSTEMD)); then
 if ((USER_ID != 0)); then command -v sudo >/dev/null || { echo 'Install sudo first, or use --without-sudo and run ./run.sh serve manually.' >&2; exit 1; }; sudo -v; fi
fi
POLICY="/etc/sudoers.d/qwen-connect-$USER_ID"
if ((ENABLE_SUDO && USER_ID != 0)); then
 echo 'Enabling automatic sudo: this account will have full passwordless root access while Qwen Connect is installed.'
 TEMP_POLICY="$(mktemp)"; trap 'rm -f -- "${TEMP_POLICY:-}" "${TEMP_UNIT:-}"' EXIT
 printf '# Managed by Qwen Connect for uid %s\n' "$USER_ID" >"$TEMP_POLICY"
 # sudo-rs does not implement requiretty; classic sudo may require this override.
 if [[ "$(sudo --version 2>&1)" != *sudo-rs* ]]; then printf 'Defaults:%s !requiretty\n' "$USER_NAME" >>"$TEMP_POLICY"; fi
 printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$USER_NAME" >>"$TEMP_POLICY"
 "${ROOT_CMD[@]}" visudo -cf "$TEMP_POLICY"
 if "${ROOT_CMD[@]}" test -e "$POLICY"; then
  "${ROOT_CMD[@]}" grep -qxF "# Managed by Qwen Connect for uid $USER_ID" "$POLICY" || { echo "Refusing to overwrite unrelated sudo policy: $POLICY" >&2; exit 1; }
 fi
 "${ROOT_CMD[@]}" install -o root -g root -m 0440 "$TEMP_POLICY" "$POLICY"
 if ! "${ROOT_CMD[@]}" visudo -cf /etc/sudoers; then "${ROOT_CMD[@]}" rm -f -- "$POLICY"; echo 'Sudo validation failed; the new rule was removed.' >&2; exit 1; fi
 sudo -n true
fi
if ((SYSTEMD)); then
 TEMP_UNIT="$(mktemp --suffix=.service)"; trap 'rm -f -- "${TEMP_POLICY:-}" "${TEMP_UNIT:-}"' EXIT
 cat >"$TEMP_UNIT" <<UNIT
[Unit]
Description=Qwen Connect Linux command API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USER_ID
WorkingDirectory=$HOME
Environment="QWEN_CONNECT_STATE=$STATE"
ExecStart="$DEST/bin/node" "$DEST/agent.mjs" serve
Restart=on-failure
RestartSec=5
TimeoutStopSec=10
KillMode=control-group
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
 if command -v systemd-analyze >/dev/null; then "${ROOT_CMD[@]}" systemd-analyze verify "$TEMP_UNIT"; fi
 "${ROOT_CMD[@]}" install -o root -g root -m 0644 "$TEMP_UNIT" "/etc/systemd/system/qwen-connect-$USER_ID.service"
 "${ROOT_CMD[@]}" systemctl daemon-reload
 "${ROOT_CMD[@]}" systemctl enable --now "qwen-connect-$USER_ID.service"
 "${ROOT_CMD[@]}" systemctl restart "qwen-connect-$USER_ID.service"
 echo "Installed and started. Status: $DEST/run.sh status"
else
 if [[ -f "$STATE/service.pid" ]]; then
  OLD_PID="$(cat "$STATE/service.pid")"
  if [[ "$OLD_PID" =~ ^[0-9]+$ && -f "/proc/$OLD_PID/cmdline" ]] && grep -zqF "$DEST/agent.mjs" "/proc/$OLD_PID/cmdline"; then
   kill "$OLD_PID" || true
   for ((i=0;i<30;i++)); do kill -0 "$OLD_PID" 2>/dev/null || break; sleep 0.1; done
  fi
 fi
 nohup "$DEST/run.sh" serve >"$STATE/service.log" 2>&1 </dev/null &
 sleep 1
 kill -0 "$!" 2>/dev/null || { echo "API did not start. Read $STATE/service.log" >&2; exit 1; }
 echo "Installed and started in the background. This system has no active systemd; add $DEST/run.sh serve to your preferred startup manager if needed."
fi
echo "Select '$NAME' in the web controller. Uninstall: $DEST/uninstall.sh"
