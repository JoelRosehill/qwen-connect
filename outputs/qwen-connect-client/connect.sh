#!/bin/bash
set -euo pipefail
umask 077
SOURCE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP="$HOME/.local/share/qwen-connect"; STATE="${QWEN_CONNECT_STATE:-$HOME/.config/qwen-connect}"
MODE=standard; [[ ! -f "$SOURCE/mode.txt" ]] || MODE="$(tr -d '\r\n' <"$SOURCE/mode.txt")"
SERVER=""; PORT=8790; CODE=""
while (($#)); do case "$1" in
 --mode) MODE="${2:?}";shift 2;; --server) SERVER="${2:?}";shift 2;; --port) PORT="${2:?}";shift 2;; --code) CODE="${2:?}";shift 2;; *) echo "Unknown option: $1" >&2;exit 1;; esac; done
[[ "$MODE" == standard || "$MODE" == admin ]] || exit 1
[[ -z "${SUDO_USER:-}" ]] || { echo 'Run this launcher without prefixing sudo; admin mode requests sudo locally.' >&2;exit 1; }
[[ "$MODE" != standard || "$(id -u)" != 0 ]] || { echo 'Standard mode must run as a normal account.' >&2;exit 1; }
case "$(uname -s)" in Linux) PLATFORM=linux;; Darwin) PLATFORM=darwin;; *) echo 'Use the Windows .cmd launcher on Windows.' >&2;exit 1;; esac
case "$(uname -m)" in x86_64) ARCH=x64;; arm64|aarch64) ARCH=arm64;; *) echo 'Supported CPUs: x64 and ARM64.' >&2;exit 1;; esac
USER_ID="$(id -u)"; USER_NAME="$(id -un)"; ROOT_CMD=()
[[ "$USER_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_.-]*\$?$ ]] || { echo 'Unsupported account name.' >&2;exit 1; }
[[ "$HOME" != *'%'* && "$HOME" != *'"'* && "$HOME" != *$'\n'* && "$HOME" != *'\'* ]] || { echo 'Unsupported home path.' >&2;exit 1; }
if [[ "$MODE" == admin && "$USER_ID" != 0 ]]; then sudo -v;ROOT_CMD=(sudo);fi
mkdir -p "$APP/bin" "$STATE";chmod 700 "$APP" "$STATE"
if [[ -f "$SOURCE/runtimes/$ARCH/node" ]]; then NODE_SOURCE="$SOURCE/runtimes/$ARCH/node";elif [[ -f "$SOURCE/bin/node" ]];then NODE_SOURCE="$SOURCE/bin/node";else echo 'Missing bundled runtime. Extract the complete package.' >&2;exit 1;fi
if [[ "$SOURCE" != "$APP" ]];then
 cp "$NODE_SOURCE" "$APP/bin/node.new";chmod 755 "$APP/bin/node.new";mv -f -- "$APP/bin/node.new" "$APP/bin/node"
 cp "$SOURCE/"*.mjs "$SOURCE/"*.md "$SOURCE/run.sh" "$SOURCE/uninstall.sh" "$APP/"
 [[ ! -d "$SOURCE/profiles" ]] || cp -R "$SOURCE/profiles" "$APP/"
 [[ ! -d "$SOURCE/tor" ]] || cp -R "$SOURCE/tor" "$APP/"
fi
if [[ -d "$APP/tor" ]];then find "$APP/tor" -type f -name tor -exec chmod 755 {} \;;fi
chmod 755 "$APP/bin/node" "$APP/run.sh" "$APP/uninstall.sh";export QWEN_CONNECT_STATE="$STATE"
"$APP/run.sh" stop >/dev/null 2>&1 || true
if [[ ! -f "$STATE/config.json" ]]; then
 [[ -n "$SERVER" ]] || SERVER="$(tr -d '\r\n' <"$SOURCE/server.txt")"
 [[ -n "$SERVER" ]] || { read -r -p 'Qwen server HTTPS address: ' SERVER; }
 PAIR_ARGS=(pair --server "$SERVER" --mode "$MODE" --port "$PORT")
 [[ -z "$CODE" ]] || PAIR_ARGS+=(--code "$CODE")
 "$APP/run.sh" "${PAIR_ARGS[@]}"
else
 [[ -z "$SERVER" ]] || "$APP/run.sh" server "$SERVER"
 "$APP/run.sh" mode "$MODE"
fi
if [[ "$MODE" == admin && "$USER_ID" != 0 ]];then
 TMP_POLICY="$(mktemp)";trap 'rm -f -- "${TMP_POLICY:-}"' EXIT
 printf '# Managed by Qwen Connect for uid %s\n' "$USER_ID" >"$TMP_POLICY"
 if [[ "$(sudo --version 2>&1)" != *sudo-rs* ]];then printf 'Defaults:%s !requiretty\n' "$USER_NAME" >>"$TMP_POLICY";fi
 printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$USER_NAME" >>"$TMP_POLICY"
 sudo visudo -cf "$TMP_POLICY";POLICY="/etc/sudoers.d/qwen-connect-$USER_ID"
 if sudo test -e "$POLICY";then sudo grep -qxF "# Managed by Qwen Connect for uid $USER_ID" "$POLICY" || { echo 'Refusing to replace an unrelated sudo rule.' >&2;exit 1; };fi
 sudo install -o root -g "$(id -gn root)" -m 0440 "$TMP_POLICY" "$POLICY"
 if ! sudo visudo -cf /etc/sudoers;then sudo rm -f -- "$POLICY";exit 1;fi
fi
UNIT="qwen-connect-$USER_ID.service"; STARTED=0
if [[ "$PLATFORM" == linux ]];then
 if [[ "$MODE" == admin && -d /run/systemd/system ]];then
  TEMP_DIR="$(mktemp -d)";TEMP_UNIT="$TEMP_DIR/$UNIT"
  "$APP/bin/node" "$APP/service.mjs" systemd "$HOME" "$APP" "$STATE" "$USER_ID" "$USER_NAME" "$MODE" >"$TEMP_UNIT"
  if command -v systemd-analyze >/dev/null;then "${ROOT_CMD[@]}" systemd-analyze verify "$TEMP_UNIT";fi
  "${ROOT_CMD[@]}" install -m 0644 "$TEMP_UNIT" "/etc/systemd/system/$UNIT";rm -f -- "$TEMP_UNIT";rmdir "$TEMP_DIR"
  "${ROOT_CMD[@]}" systemctl daemon-reload;"${ROOT_CMD[@]}" systemctl enable "$UNIT";"${ROOT_CMD[@]}" systemctl restart "$UNIT";STARTED=1
 elif [[ "$MODE" == standard ]] && systemctl --user show-environment >/dev/null 2>&1;then
  mkdir -p "$HOME/.config/systemd/user";UNIT_FILE="$HOME/.config/systemd/user/$UNIT"
  "$APP/bin/node" "$APP/service.mjs" systemd "$HOME" "$APP" "$STATE" "$USER_ID" "$USER_NAME" "$MODE" >"$UNIT_FILE"
  systemctl --user daemon-reload;systemctl --user enable "$UNIT";systemctl --user restart "$UNIT";STARTED=1
 fi
else
 LABEL="com.qwen.connect.$USER_ID";DOMAIN="gui/$USER_ID";launchctl print "$DOMAIN" >/dev/null 2>&1 || DOMAIN="user/$USER_ID"
 if [[ "$MODE" == admin ]];then PLIST="/Library/LaunchDaemons/$LABEL.plist";DOMAIN=system;else mkdir -p "$HOME/Library/LaunchAgents";PLIST="$HOME/Library/LaunchAgents/$LABEL.plist";fi
 TEMP_PLIST="$(mktemp)";"$APP/bin/node" "$APP/service.mjs" launchd "$HOME" "$APP" "$STATE" "$USER_ID" "$USER_NAME" "$MODE" >"$TEMP_PLIST"
 plutil -lint "$TEMP_PLIST";"${ROOT_CMD[@]}" install -m 0644 "$TEMP_PLIST" "$PLIST";rm -f -- "$TEMP_PLIST"
 "${ROOT_CMD[@]}" launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
 "${ROOT_CMD[@]}" launchctl bootstrap "$DOMAIN" "$PLIST";STARTED=1
fi
if ((STARTED==0));then nohup "$APP/run.sh" serve >"$STATE/service.log" 2>&1 </dev/null & echo 'Started in background. No startup manager was available; run again after reboot.';fi
echo "Qwen Connect $MODE started. Select this computer in the web controller."
