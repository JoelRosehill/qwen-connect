#!/bin/bash
set -euo pipefail
umask 077
[[ "$(uname -s)" == Linux && "$(id -u)" == 0 ]] || { echo 'Run with sudo on the Linux exit server you own.' >&2;exit 1; }
ENDPOINT="";PORT=51820
while (($#));do case "$1" in --endpoint)ENDPOINT="${2:?}";shift 2;;--port)PORT="${2:?}";shift 2;;*)echo "Unknown option $1" >&2;exit 1;;esac;done
[[ "$ENDPOINT" =~ ^[a-zA-Z0-9.-]+$ && "$PORT" =~ ^[0-9]+$ && "$PORT" -ge 1024 && "$PORT" -le 65535 ]] || { echo 'Use --endpoint YOUR-PUBLIC-IP-OR-HOST [--port 51820].' >&2;exit 1; }
for TOOL in wg wg-quick ip iptables ip6tables;do command -v "$TOOL" >/dev/null || { echo "Install the free wireguard-tools and iptables packages first (missing $TOOL)." >&2;exit 1; };done
SERVER_CONFIG=/etc/wireguard/wg-qwen.conf
[[ ! -e "$SERVER_CONFIG" ]] || { echo 'wg-qwen already exists; refusing to overwrite its keys.' >&2;exit 1; }
[[ ! -e /etc/sysctl.d/99-qwen-wireguard.conf && ! -e "$HOME/qwen-wireguard-client.conf" ]] || { echo 'Qwen WireGuard settings or client export already exist; refusing to overwrite them.' >&2;exit 1; }
WAN="$(ip -o route show default | awk '{print $5;exit}')";[[ "$WAN" =~ ^[a-zA-Z0-9_.:-]+$ ]] || { echo 'Cannot determine a safe outbound interface.' >&2;exit 1; }
KEY_DIR=/etc/wireguard/qwen-keys;[[ ! -e "$KEY_DIR" ]] || { echo 'Private key directory already exists; refusing to overwrite keys.' >&2;exit 1; };mkdir -p "$KEY_DIR";chmod 700 "$KEY_DIR"
wg genkey >"$KEY_DIR/server.private";wg pubkey <"$KEY_DIR/server.private" >"$KEY_DIR/server.public"
wg genkey >"$KEY_DIR/client.private";wg pubkey <"$KEY_DIR/client.private" >"$KEY_DIR/client.public"
SERVER_KEY="$(cat "$KEY_DIR/server.private")";SERVER_PUBLIC="$(cat "$KEY_DIR/server.public")";CLIENT_KEY="$(cat "$KEY_DIR/client.private")";CLIENT_PUBLIC="$(cat "$KEY_DIR/client.public")"
cat >"$SERVER_CONFIG" <<CONF
[Interface]
Address = 10.88.0.1/24, fd42:88::1/64
ListenPort = $PORT
PrivateKey = $SERVER_KEY
PostUp = iptables -A FORWARD -i %i -o $WAN -j ACCEPT; iptables -A FORWARD -o %i -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; iptables -t nat -A POSTROUTING -s 10.88.0.0/24 -o $WAN -j MASQUERADE; ip6tables -A FORWARD -i %i -o $WAN -j ACCEPT; ip6tables -A FORWARD -o %i -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; ip6tables -t nat -A POSTROUTING -s fd42:88::/64 -o $WAN -j MASQUERADE
PostDown = iptables -D FORWARD -i %i -o $WAN -j ACCEPT; iptables -D FORWARD -o %i -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; iptables -t nat -D POSTROUTING -s 10.88.0.0/24 -o $WAN -j MASQUERADE; ip6tables -D FORWARD -i %i -o $WAN -j ACCEPT; ip6tables -D FORWARD -o %i -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT; ip6tables -t nat -D POSTROUTING -s fd42:88::/64 -o $WAN -j MASQUERADE

[Peer]
PublicKey = $CLIENT_PUBLIC
AllowedIPs = 10.88.0.2/32, fd42:88::2/128
CONF
CLIENT_CONFIG="$HOME/qwen-wireguard-client.conf"
cat >"$CLIENT_CONFIG" <<CONF
[Interface]
PrivateKey = $CLIENT_KEY
Address = 10.88.0.2/32, fd42:88::2/128
DNS = 9.9.9.9

[Peer]
PublicKey = $SERVER_PUBLIC
Endpoint = $ENDPOINT:$PORT
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
CONF
chmod 600 "$SERVER_CONFIG" "$CLIENT_CONFIG" "$KEY_DIR/"*
printf '# Managed by Qwen Connect WireGuard exit setup\nnet.ipv4.ip_forward=1\nnet.ipv6.conf.all.forwarding=1\n' >/etc/sysctl.d/99-qwen-wireguard.conf
sysctl -p /etc/sysctl.d/99-qwen-wireguard.conf
wg-quick up wg-qwen
if [[ -d /run/systemd/system ]];then systemctl enable wg-quick@wg-qwen;fi
echo "Exit node started. Private client configuration: $CLIENT_CONFIG"
echo "Permit UDP $PORT on this owned server and its upstream router/firewall if required. Keep the client configuration secret."
