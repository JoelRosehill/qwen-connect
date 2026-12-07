#!/bin/bash
set -euo pipefail
APP="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec "$APP/bin/node" "$APP/agent.mjs" "$@"
