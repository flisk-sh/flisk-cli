#!/bin/bash
# Real Docker and Tilt check of `flisk down --purge` (#984), with two checkouts of one project.
set -u; W=$HOME/work; mkdir -p $W; cd $W; FAILS=0
say(){ echo; echo "######## $*"; }
ok(){ if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; FAILS=$((FAILS+1)); fi; }
vols(){ docker volume ls -q | grep postgres_data; }
dbs(){ docker exec shop_postgres psql -U shop -d postgres -Atc "select datname from pg_database" | grep -v '^template\|^postgres$'; }
up(){ timeout 900 flisk up --wait --wait-timeout 800 2>&1 | tail -${N:-6}; }
flisk project --yes --name shop shop >/dev/null 2>&1 || (mkdir -p shop; cd shop; flisk project --yes --name shop | tail -3)
[ -d shop/.flisk ] || { mkdir -p shop; (cd shop && flisk project --yes --name shop | tail -5); }
cd shop; flisk resource api --type backend --stack main --feature prisma --yes | tail -5; ls -A; cat .flisk/project.json | head -8
git init -q . 2>/dev/null; git config user.email t@example.com; git config user.name t; git add -A; git commit -qm init

say "1 up"; N=20 up; docker ps --format '{{.Names}} {{.Status}}'; vols; dbs
ok "volume exists after up" '[ -n "$(vols)" ]'
say "2 dry run"; flisk down --purge --dry-run; ok "dry run names the database" 'flisk down --purge --dry-run | grep -q "databases: shop_main"'
ok "dry run changed nothing" '[ -n "$(dbs)" ]'
say "3 no --yes"; flisk down --purge </dev/null; r=$?; ok "refused with exit 1" "[ $r = 1 ]"; ok "still running" 'docker ps -q --filter name=shop_postgres | grep -q .'
say "4 plain down, then purge"; flisk down 2>&1 | tail -3; flisk down --purge --yes; r=$?; ok "unfinished purge exits 1" "[ $r = 1 ]"; ok "volume kept" '[ -n "$(vols)" ]'
flisk down --purge --yes --json; echo

say "5 second checkout"; git worktree add -q ../shop-task -b task; cp .env ../shop-task/.env 2>/dev/null
(cd ../shop-task && N=12 up; dbs; flisk down 2>&1 | tail -2)
say "6 main checkout purges while the record knows nothing of the other"
ls ~/.flisk/projects; cat ~/.flisk/projects/shop.json
up; echo "databases:"; dbs
OTHER=$(dbs | grep -E '_[0-9a-f]{8}$' | head -1); echo "other=$OTHER"; ok "the other checkout has a database" '[ -n "$OTHER" ]'
flisk down --purge --dry-run | tail -4
node -e 'const f=process.env.HOME+"/.flisk/projects/shop.json",fs=require("fs"),j=JSON.parse(fs.readFileSync(f));j.roots=j.roots.filter(r=>!r.endsWith("shop-task"));fs.writeFileSync(f,JSON.stringify(j))'
flisk down --purge --yes; r=$?; ok "exit 0" "[ $r = 0 ]"; ok "volume kept for the other checkout" '[ -n "$(vols)" ]'
say "7 the other checkout still has its data"
(cd ../shop-task && up); dbs; ok "other database is there" 'dbs | grep -qx "$OTHER"'
(cd ../shop-task && docker exec shop_postgres psql -U shop -d postgres -c "drop database \"$OTHER\" with (force)"; flisk down | tail -1)
say "8 only checkout left"; git worktree remove --force ../shop-task; up; dbs
flisk down --purge --yes --json; r=$?; echo; ok "exit 0" "[ $r = 0 ]"; ok "volume is gone" '[ -z "$(vols)" ]'
ok "no container left" '[ -z "$(docker ps -aq --filter name=shop)" ]'
echo "FAILS=$FAILS"; exit $((FAILS>0))
