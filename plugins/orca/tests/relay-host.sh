#!/usr/bin/env bash
# Orca's own runtime behind the stand-in relay of Orca's own tests, for relay.e2e.ts: tests/relay-host.sh <folder of Orca's source>.
# It takes Docker, and runs until `docker rm -f pockon-orca-relay`. The source is https://github.com/stablyai/orca (MIT).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$1"
to=src/main/runtime/rpc/testing
cp "$here/relay-host.ts" $to/pockon.test.ts
# Their fixture pairs a desktop; here it is a phone, with all that the runtime answers, and nobody on the other end yet.
python3 - $to <<'P'
import sys
s = open(sys.argv[1] + "/relay-runtime-host.test-fixtures.ts").read()
s = s[:s.index("  // The desktop: paired over Relay only")] + "  return { server, offer, relay, cell, cellState, installs }\n}\n"
for a, b in (("scope: 'runtime'", "scope: 'mobile'"), ("startHostOverRelay", "startPhoneHost"),
             ("methods: options.methods ?? [...STATUS_METHODS, ...PAIRING_METHODS, burst, ticks]", "...(options.methods ? { methods: options.methods } : {})")):
    assert a in s, a
    s = s.replace(a, b)
open(sys.argv[1] + "/pockon-host.ts", "w").write(s)
P
docker run -d --name pockon-orca-relay --network host --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=1 -e ELECTRON_SKIP_BINARY_DOWNLOAD=1 -e FRONT=https://localhost:6791 -v "$PWD:/w" -w /w node:24-bookworm sh -c '
  npm i --silent --prefix /tmp/p pnpm@12.18.0 && export PATH=/tmp/p/node_modules/.bin:$PATH && [ -d node_modules ] || pnpm install --frozen-lockfile --ignore-scripts --store-dir /w/.pnpm-store
  node config/scripts/workspace-package-build/build-workspace-packages.mjs && npx vitest run --config config/vitest.config.ts src/main/runtime/rpc/testing/pockon.test.ts'
until curl -sf http://127.0.0.1:6790/state > /dev/null; do docker inspect -f '{{.State.Running}}' pockon-orca-relay | grep -q true || { docker logs --tail 30 pockon-orca-relay; exit 1; }; sleep 1; done
echo ready
