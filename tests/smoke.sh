#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export OPENCLAW_IMAGE="${1:?Usage: bash tests/smoke.sh IMAGE}"
OPENCLAW_GATEWAY_TOKEN=$(openssl rand -hex 32)
export OPENCLAW_GATEWAY_TOKEN
docker compose --env-file /dev/null config --quiet

# Keep this test off the host's ports and away from any deployed state and API keys.
container=$(docker run --detach --rm --pull never --network none \
  --shm-size 1g --cap-drop ALL --security-opt no-new-privileges:true \
  --security-opt seccomp=./chromium-seccomp.json \
  -v /home/node/.openclaw -v /home/node/.config/openclaw \
  -e OPENCLAW_GATEWAY_TOKEN "$OPENCLAW_IMAGE")
cleanup() {
  if [[ $? != 0 ]]; then docker logs --tail 100 "$container" || true; fi
  docker stop --time 15 "$container" >/dev/null || true
}
trap cleanup EXIT

docker exec "$container" node --input-type=module -e '
  for (let i = 0; i < 90; i++) {
    const res = await fetch("http://127.0.0.1:18789/startupz").catch(() => null);
    if (res?.ok) process.exit(0);
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error("Gateway did not start within 180s");
'
# Loopback is allowed for the local fixture only inside this offline container.
docker exec "$container" openclaw config set browser.ssrfPolicy.allowedHostnames '["127.0.0.1"]' --strict-json
docker exec "$container" openclaw config validate
docker exec "$container" openclaw doctor --lint --only cua-computer/driver-artifacts
# Exercise the cold launch without first opening the Desktop panel.
docker exec "$container" openclaw browser start --timeout 65000
docker exec -i "$container" node --input-type=module < tests/desktop.mjs
# Ask for the same interactive stream as the Desktop panel. Never print the
# one-time viewer URL or the temporary VNC password.
docker exec "$container" openclaw gateway call desktop.observe \
  --params '{"source":{"kind":"host"},"control":true}' --timeout 65000 --json |
  docker exec -i "$container" node -e '
    const stream = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (stream.transport !== "rfb" || !stream.control || !stream.wsPath)
      throw new Error("Interactive desktop stream unavailable");
    console.log("Gateway granted an interactive desktop stream");
  '
