#!/bin/bash
set -euo pipefail
APP="$HOME/.local/share/qwen-connect";STATE="${QWEN_CONNECT_STATE:-$HOME/.config/qwen-connect}";USER_ID="$(id -u)"
[[ -z "${SUDO_USER:-}" ]] || { echo 'Run without prefixing sudo.' >&2;exit 1; }
"$APP/run.sh" stop >/dev/null 2>&1 || true
if [[ "$(uname -s)" == Linux ]];then
 systemctl --user disable --now "qwen-connect-$USER_ID.service" >/dev/null 2>&1 || true
 USER_UNIT="$HOME/.config/systemd/user/qwen-connect-$USER_ID.service";[[ ! -f "$USER_UNIT" ]] || rm -f -- "$USER_UNIT"
 if [[ -f "/etc/systemd/system/qwen-connect-$USER_ID.service" ]];then sudo systemctl disable --now "qwen-connect-$USER_ID.service";sudo rm -f -- "/etc/systemd/system/qwen-connect-$USER_ID.service";sudo systemctl daemon-reload;fi
else
 LABEL="com.qwen.connect.$USER_ID";launchctl bootout "gui/$USER_ID/$LABEL" >/dev/null 2>&1 || true;launchctl bootout "user/$USER_ID/$LABEL" >/dev/null 2>&1 || true
 [[ ! -f "$HOME/Library/LaunchAgents/$LABEL.plist" ]] || rm -f -- "$HOME/Library/LaunchAgents/$LABEL.plist"
 if [[ -f "/Library/LaunchDaemons/$LABEL.plist" ]];then sudo launchctl bootout "system/$LABEL" || true;sudo rm -f -- "/Library/LaunchDaemons/$LABEL.plist";fi
fi
POLICY="/etc/sudoers.d/qwen-connect-$USER_ID"
if [[ -e "$POLICY" ]];then sudo grep -qxF "# Managed by Qwen Connect for uid $USER_ID" "$POLICY";sudo rm -f -- "$POLICY";sudo visudo -cf /etc/sudoers;fi
[[ "$APP" == "$HOME/.local/share/qwen-connect" && "$STATE" == "$HOME/.config/qwen-connect" && "$HOME" == /* && "$HOME" != / ]] || { echo 'Custom state retained. Remove it yourself after verifying its path.';exit 0; }
rm -rf -- "$APP" "$STATE"
echo 'Removed Qwen Connect and its managed sudo rule. Revoke the computer in the controller too.'
