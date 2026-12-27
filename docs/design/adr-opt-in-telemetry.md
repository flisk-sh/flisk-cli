# ADR: Opt-in telemetry, one number a week

**Status:** Proposed
**Date:** 2026-12-27

## Context

The [north star](https://github.com/flisk-sh/.github/blob/main/docs/NORTH_STAR.md) of Flisk is weekly active projects with a healthy stack. It has never been measured, because the CLI sends nothing. npm downloads do not answer it: they also count CI and bots.

Flisk has said "no telemetry" in public. Whatever changes that must be asked for, be small enough to explain in one sentence, and cost nothing: the budget is $0 and the free Cloudflare plan allows 100,000 requests a day for all Flisk sites together.

## Decision

1. **Off by default.** Without a yes, nothing is counted and nothing is sent.
2. **Asked once, after Flisk has worked.** The question comes at the start of the first `flisk up` after a run with a healthy stack. The first run is never slower and never has a question. Enter means no, and so does closing the question.
3. **Only a person is asked.** Not without a terminal, not with `--json`, `--quiet`, `--wait` or `--dry-run`, not in CI and not in a cloud coding agent.
4. **One request a week.** The first healthy stack of a new week sends the count of the week before, for example `{"week":"2026-W52","healthyStacks":2}`. The count is the number of project folders in which `flisk up` had a healthy stack; a service whose health check is optional does not hold it back. One attempt of at most two seconds, no retry.
5. **No identifier.** No name, project name, path, version, system or random ID is sent. The list of folders that the count needs stays in `~/.config/flisk/telemetry.json`.
6. **Easy to see and to stop.** `flisk telemetry` shows what is counted, `flisk telemetry off` stops it and deletes the list. `DO_NOT_TRACK=1`, `FLISK_TELEMETRY=0`, `FLISK_OFFLINE=1` and CI keep it off after a yes too.

## Where the count goes

To `https://analytics.flisk.si/cli`, an address of Flisk Analytics. **It is not live yet**: it is a draft in [analytics#290](https://github.com/flisk-sh/analytics/pull/290). This change must not be released before that one is merged. The address:

- writes the week and the count as one Analytics Engine record, and nothing else. The address for page views (`/e`) is not used: it also stores the city, the network and a visitor code made from the IP address
- uses no D1 table and no Durable Object, because their daily limits have run out before
- refuses anything that is not a recent week and a small whole number
- is described in the privacy page of Flisk Analytics

GEL's bot check cannot stop it: that check never covers analytics.flisk.si, and it meets only `GET` requests.

Cloudflare sees the IP address of every request while it handles it. That cannot be avoided, so the documentation says so.

## Cost

One Worker request and one record for each person who said yes, each week. A thousand people cost 1,000 requests a week, of the 700,000 that the free plan allows. Most would arrive on Mondays: even all of them on one day would be 1% of that day's limit. The price is $0.

## Consequences

- The number is too low by design. It leaves out everyone who says no, and the last week of somebody who stops using Flisk, because a week is sent by the first healthy stack after it.
- It is a count of projects per computer. Two people on one project count as two, and so do two checkouts of it.
- `flisk demo` without Docker is not counted. A project of local processes counts when it is started: `flisk up` beside one that already runs does not look at its health.
- Anyone can send a false number to a public address. The number is good for a direction, not for a claim.
- Four-week retention cannot be calculated from it, because nothing connects two weeks. `docs/gel.json` asks for retention before this metric becomes the north star. Either that condition changes, or a later decision adds a field and asks again.
- Analytics Engine keeps records for three months, so the weekly totals have to be saved elsewhere before that.
- Every page that said "no telemetry" now says that it is off by default.

## Not chosen

- **On by default with an opt-out**, as many tools do. It gives a better number and breaks what Flisk has promised.
- **The question during the first run.** It would stand between a new user and the first result.
- **The question right after the stack is healthy.** Tilt or the services own the terminal then, and Ctrl+C has to stop them.
- **A random ID per computer.** It would give retention, but it follows a computer from week to week.
- **A request at every healthy stack.** Simpler, but it costs many times more requests and tells Flisk when somebody works.
