#!/bin/bash
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
[[ "$(uname -s)" == Linux ]] || { echo 'Copy this whole folder onto the Linux computer and run it there.'; exit 1; }
case "$(uname -m)" in
 x86_64) ARCH=x64;;
 aarch64|arm64) ARCH=arm64;;
 *) echo 'Supported Linux CPUs: x86_64 and ARM64.' >&2; exit 1;;
esac
if [[ -f "$ROOT/runtimes/node-$ARCH" ]]; then mkdir -p "$ROOT/bin"; cp "$ROOT/runtimes/node-$ARCH" "$ROOT/bin/node"; fi
[[ -f "$ROOT/bin/node" ]] || { echo 'Missing Node runtime. Copy the complete Qwen-Connect-Linux folder.' >&2; exit 1; }
chmod +x "$ROOT/bin/node" "$ROOT/run.sh" "$ROOT/install.sh" "$ROOT/uninstall.sh"
SERVER="$(tr -d '\r\n' <"$ROOT/server.txt")"
echo 'Qwen Connect — headless Linux API'
printf 'Server: %s\n' "$SERVER"
echo 'Open that address, sign in, and choose Connect Linux > Create pairing code.'
echo 'The installer will ask for that code, then your local sudo approval.'
exec /bin/bash "$ROOT/install.sh" --server "$SERVER" "$@"
