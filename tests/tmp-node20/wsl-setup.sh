#!/usr/bin/env bash
# Temporary: Docker, Tilt, Bun, Node 20.9.0 and the packed CLI inside WSL2 Ubuntu. Run as root from the checkout.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive HOME=/root PATH=/opt/n20/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 docker-buildx curl xz-utils unzip git jq >/dev/null
systemctl enable --now docker
mkdir -p /opt/n20
curl -fsSL https://nodejs.org/dist/v20.9.0/node-v20.9.0-linux-x64.tar.xz | tar -xJ --strip-components=1 -C /opt/n20
curl -fsSL https://github.com/tilt-dev/tilt/releases/download/v0.37.8/tilt.0.37.8.linux.x86_64.tar.gz | tar -xz -C /usr/local/bin tilt
bun="$(cat .bun-version)"
curl -fsSL -o /tmp/bun.zip "https://github.com/oven-sh/bun/releases/download/bun-v${bun#v}/bun-linux-x64.zip"
unzip -qjo /tmp/bun.zip '*/bun' -d /usr/local/bin && chmod +x /usr/local/bin/bun && ln -sf bun /usr/local/bin/bunx
npm install -g --engine-strict --no-audit --no-fund ./out/*.tgz
node --version; flisk --version; docker version --format '{{.Server.Version}}'
