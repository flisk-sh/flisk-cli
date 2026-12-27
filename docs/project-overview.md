# Project overview

Flisk runs your whole app on your computer with one command. It organizes microservices using a **Project → Stack → Resource** hierarchy, then uses Tilt to build, run, and hot-reload them locally. It generates a Tiltfile, Dockerfiles, and supporting configuration; Tilt runs the local containers. See [Flisk + Helm](with-helm.md) for the production handoff.

For a runnable one-service introduction, use [one-backend](../examples/one-backend/README.md). For a larger local multi-service project, see the [bundled Flisk project example](../examples/flisk-example/README.md) or create a template with `flisk project example`.

A `.flisk/project.json` groups stacks into phases (`pre_alpha`, `alpha`, `beta`, `out_of_scope`) so a large system can be brought up in stages. `flisk up` runs stacks from the first three phases and adds newly discovered stacks to `pre_alpha`.

## History

Development started on 21 April 2026 in the archived [flisk-sh/flisk](https://github.com/flisk-sh/flisk-cli) repository (first
commit [`1714637`](https://github.com/flisk-sh/flisk-cli/commit/1714637637196ed54cbfa18534230a782c05ab36)). This repository was created
on 19 September 2026 and the npm package was first published on 21 September 2026, so the repository and package are younger than the
project. The archived repository is read-only; new work happens here.

## Repository map

This is the core monorepo. Day-to-day CLI work is under `cli/`; `runtime/engine/` and `runtime/discovery/` implement the Tilt orchestration the CLI drives.

| Path | Contents |
|------|----------|
| [`cli/`](../cli) | CLI commands, UI, and templates. See [cli/README.md](../cli/README.md). |
| [`runtime/engine/`](../runtime/engine) | Starlark Tilt framework for Docker, networking, database virtualization, secrets, and observability. |
| [`runtime/discovery/`](../runtime/discovery) | Manifest discovery and dependency graphs. |
| [`runtime/ext/`](../runtime/ext) | Tilt extension and IDE/UI components. |
| [`scripts/`](../scripts) | Release, benchmark, and development tooling. |
| [`docs/benchmarks/results/`](benchmarks/results) | Container and landscape scale measurements. |
| [`Tiltfile`](../runtime/Tiltfile) | Entry point connecting Tilt to the engine. |

## Features and licensing

Flisk includes Traefik and PostgreSQL, with optional monitoring, ELK, Debezium CDC, a local npm registry, and other project features. See [docs/FEATURES.md](FEATURES.md) for the full list.

The CLI, engine, and repository are MIT-licensed. Some optional features require a `FLISK_LICENSE_KEY`, including on-demand service start/stop, Verdaccio, DDD scaffolding, Playwright configuration, C4 diagrams, synthetic monitoring, and selected generators. In this repository those are disabled stubs; with a key the CLI downloads their implementations. See [docs/FEATURES.md](FEATURES.md). Request a key through the [website](https://flisk.sh/#waitlist) or a [premium license issue](https://github.com/flisk-sh/flisk-cli/issues/new?template=premium_license.yml).

## Telemetry

Telemetry is off by default. `flisk up` asks you once in a terminal, after a run in which your stack was healthy, and Enter means no. Without a yes, nothing is counted and nothing is sent.

If you say yes, Flisk sends one number a week to `analytics.flisk.si`: in how many project folders `flisk up` had a healthy stack on this computer. This is the whole message:

```json
{"week":"2026-W52","healthyStacks":2}
```

It holds no name, project name, path or ID. As with every request, the server sees your IP address while it answers.

- `flisk telemetry` shows your answer and what is counted this week. The folders stay in `~/.config/flisk/telemetry.json`.
- `flisk telemetry off` stops it and deletes that list. `flisk telemetry on` turns it on.
- `DO_NOT_TRACK=1`, `FLISK_TELEMETRY=0`, `FLISK_OFFLINE=1` and CI keep it off, whatever you answered.

Apart from that, the CLI connects to the network only when you ask it to, such as upgrading or fetching licensed extensions. Why it works this way: [the decision record](design/adr-opt-in-telemetry.md).
