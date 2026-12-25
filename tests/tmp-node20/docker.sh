#!/usr/bin/env bash
# Temporary: `flisk up` with Docker and Tilt: a backend and a frontend, then `flisk down`. Runs on macOS and in WSL2.
set -euo pipefail
export CI=1
echo "$(uname -sm), node $(node --version), flisk $(flisk --version), bash $BASH_VERSION"
docker version --format 'docker {{.Server.Version}} {{.Server.Os}}/{{.Server.Arch}}'; docker compose version; docker buildx version; tilt version; bun --version
[[ "$(node --version)" == v20.9.0 ]]
dir="$HOME/flisk-n20/shop"; rm -rf "$dir"; mkdir -p "$dir"; cd "$dir"
flisk project --yes
flisk doctor || echo "doctor exit $?"
flisk resource orders-api --type backend --stack shop --yes
flisk resource storefront --type frontend --stack shop --base-path /storefront --yes
code=0; SECONDS=0
flisk up shop --wait --wait-timeout 1200 > up.log 2>&1 || code=$?
echo "flisk up exit $code after ${SECONDS}s"; tail -150 up.log
flisk status || true
docker ps -a --format 'table {{.Names}}\t{{.Status}}'
if [ "$code" -ne 0 ]; then
  tilt get uiresources 2>&1 | tail -40 || true
  for c in $(docker ps -aq --filter status=exited --filter health=unhealthy); do docker logs --tail 30 "$c" 2>&1; done
  echo "FAIL: flisk up"; exit 1
fi
for url in $(grep -oE 'https?://[^ )]*/health' up.log | sort -u); do
  host="$(echo "$url" | sed -E 's#https?://([^/]+).*#\1#')"
  echo "$url -> $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$host:80:127.0.0.1" "$url")"
done
flisk down
echo "containers left:"; docker ps --format '{{.Names}} {{.Status}}'
echo "PASS: flisk up with Docker"
