#!/bin/bash
# Real Docker and Tilt: status, wait and doctor after `flisk up --only` (#982), a stack name and a real stale service.
set -u; W=$HOME/work; mkdir -p $W; cd $W; F=0
ok(){ if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; F=1; fi; }; say(){ echo; echo "######## $*"; }
flisk create dock2 --yes --runtime docker --frontend react --backend hono --extras queue:nats 2>&1 | tail -2; cd dock2
flisk resource orders --yes --feature prisma 2>&1 | tail -1
say "up --only"; timeout 900 flisk up --only dock2-web --wait --wait-timeout 800 2>&1 | tail -3
tilt get tiltfiles -o json | jq -c '.items[]|{n:.metadata.name,a:.spec.args}'
flisk status | tee /tmp/s; flisk status --json > /tmp/s.json; jq -c '.data|{s:.tilt.staleDisabled,st:.stacks,u:.unhealthy,r:[.resources[]|[.name,.status,.statusReason]]}' /tmp/s.json
ok "no restart warning" '! grep -q "restart needed" /tmp/s'; ok "staleDisabled empty" '[ "$(jq -c .data.tilt.staleDisabled /tmp/s.json)" = "[]" ]'
ok "2/2 healthy" 'grep -q "2/2 healthy" /tmp/s'
timeout 90 flisk wait --timeout 60; r=$?; ok "wait exits 0" "[ $r = 0 ]"
timeout 90 flisk wait orders --timeout 20 >/dev/null 2>&1; r=$?; ok "wait for a left out service fails" "[ $r = 1 ]"
flisk doctor 2>&1 | grep -A3 "Tilt Resources"
say "a real stale service: web now needs orders"; f=$(grep -l '"dock2-web"' */service.json services/*/*/service.json 2>/dev/null | head -1); echo $f; jq '.dependsOn=((.dependsOn//[])+["orders"])' $f > /tmp/x && cp /tmp/x $f; sleep 20
flisk status > /tmp/s2; grep -A1 "keeps" /tmp/s2; flisk status --json | jq -c .data.tilt.staleDisabled; ok "warning shown" 'grep -q "restart needed" /tmp/s2'
exit $F
