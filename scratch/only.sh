#!/bin/bash
# Real Docker and Tilt: #982 (reproduce), and #980, #983, #994 (are they fixed?).
set -u; W=$HOME/work; mkdir -p $W; cd $W
say(){ echo; echo "######## $*"; }
flisk create dock2 --yes --runtime docker --frontend react --backend hono --extras queue:nats 2>&1 | tail -4; cd dock2
flisk resource orders --yes --feature prisma 2>&1 | tail -3
say "982 up --only"; timeout 900 flisk up --only dock2-web --wait --wait-timeout 800 2>&1 | tail -15
flisk status; flisk status --json | jq '{stale:.data.tilt,stacks:.data.stacks,unhealthy:.data.unhealthy}'; timeout 90 flisk wait; echo "wait rc=$?"
say "982 raw"; P=$(cat .flisk/run/* 2>/dev/null | head -c 1500); echo "$P"; ls -la .flisk .flisk/.flisk-out | head -60
tilt get uiresource -o json 2>/dev/null | jq -c '.items[]|{n:.metadata.name,d:.status.disableStatus.state,u:.status.updateStatus,r:.status.runtimeStatus}'
say "983 full up"; flisk down 2>&1 | tail -1; timeout 900 flisk up --wait --wait-timeout 800 2>&1 | tail -6
flisk resource billing --yes 2>&1 | tail -1; sleep 45
for a in "" orders billing; do s=$(date +%s); timeout 75 flisk wait --timeout 10 $a | tail -4; echo "983 wait '$a' rc=${PIPESTATUS[0]} $(( $(date +%s)-s ))s"; done
say "994 profile"; f=$(find . -path ./node_modules -prune -o -path '*billing/service.json' -print | head -1); flisk down 2>&1 | tail -1; jq '.profiles=["admin"]' $f > /tmp/x && cp /tmp/x $f
timeout 900 flisk up --wait --wait-timeout 800 2>&1 | tail -6; s=$(date +%s); timeout 400 flisk up --profile admin --wait --wait-timeout 300 2>&1 | tail -12; echo "994 rc=${PIPESTATUS[0]} $(( $(date +%s)-s ))s"; flisk status | tail -25
say "980 postgres stopped"; docker stop dock2_postgres; sleep 15; flisk status; flisk status --json | jq -c .data.unhealthy; docker start dock2_postgres; sleep 45; flisk status --json | jq -c .data.unhealthy
