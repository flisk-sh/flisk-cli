#!/usr/bin/env bash
# Temporary: one install step inside WSL2 Ubuntu. Run as root from the checkout: wsl-setup.sh apt|docker|tools|flisk
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive HOME=/root PATH=/opt/n20/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
get() { curl -4 -fsSL --retry 3 --max-time 120 -o "$2" "$1"; }
case "$1" in
  apt)
    systemctl is-system-running || true
    timeout 120 apt-get -o Acquire::ForceIPv4=true update
    timeout 200 apt-get -o Acquire::ForceIPv4=true install -y docker.io docker-compose-v2 docker-buildx curl xz-utils unzip git jq < /dev/null ;;
  docker)
    timeout 60 systemctl restart docker || { systemctl status docker --no-pager; journalctl -u docker -n 60 --no-pager; exit 1; }
    timeout 20 docker version ;;
  tools)
    mkdir -p /opt/n20
    get https://nodejs.org/dist/v20.9.0/node-v20.9.0-linux-x64.tar.xz /tmp/node.txz; tar -xJf /tmp/node.txz --strip-components=1 -C /opt/n20
    get https://github.com/tilt-dev/tilt/releases/download/v0.37.8/tilt.0.37.8.linux.x86_64.tar.gz /tmp/tilt.tgz; tar -xzf /tmp/tilt.tgz -C /usr/local/bin tilt
    bun="$(tr -d 'v\r\n' < .bun-version)"
    get "https://github.com/oven-sh/bun/releases/download/bun-v$bun/bun-linux-x64.zip" /tmp/bun.zip
    unzip -qjo /tmp/bun.zip '*/bun' -d /usr/local/bin; chmod +x /usr/local/bin/bun; ln -sf bun /usr/local/bin/bunx ;;
  flisk)
    cp out/*.tgz /tmp/
    timeout 120 npm install -g --engine-strict --no-audit --no-fund /tmp/flisk-*.tgz < /dev/null
    node --version; flisk --version ;;
esac
