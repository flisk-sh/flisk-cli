#!/bin/bash
# Real Docker: two MySQL servers, two Qdrants and two Mailpits in one local-process project (#526, #527).
set -u; cd $(mktemp -d); F=0; ok(){ if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }
flisk create d4 --runtime local --yes | tail -1; cd d4; rm -rf web
flisk tool add mysql --yes | grep -i port; flisk tool add mysql mydb --yes | grep -i port
flisk tool add qdrant q1 --yes | grep -i port; flisk tool add qdrant q2 --yes | grep -i port
for m in mail1 mail2; do flisk resource $m --type mail --framework mailpit --yes | grep -i "port\|UI"; done
f=$(grep -l '"command"' */service.json | head -1); jq '.dependsOn=["mydb","q2","mail2"]|.command="env > /tmp/api.env; bun run dev"' $f > /tmp/x && cp /tmp/x $f
(cd $(dirname $f) && bun install 2>&1 | tail -1)
timeout 500 flisk up --wait --wait-timeout 400 2>&1 | tail -25; flisk status; flisk networks 2>/dev/null | head -30
docker ps --format '{{.Names}} {{.Ports}}'; grep "MYSQL\|QDRANT\|SMTP\|MAILPIT" /tmp/api.env
ask(){ docker run --rm --network host mysql:8.4 mysql -h127.0.0.1 -P$1 -uroot -pflisk -Nse 'select @@hostname' 2>/dev/null; }
A=$(ask 3306); B=$(ask 3307); echo "3306=$A 3307=$B"; ok "two different servers answer" '[ -n "$A" ] && [ -n "$B" ] && [ "$A" != "$B" ]'
for p in 6333 6334 8025 8026; do ok "http $p" "curl -sf -o /dev/null http://127.0.0.1:$p/"; done
ok "api reaches mydb" 'grep -q "127.0.0.1:3307" /tmp/api.env'
flisk down | tail -2; exit $F
