# ADR: What to do with the 153 open issues

**Status:** Proposed
**Date:** 2026-12-25

## Context

The repository has 153 open issues and 4 open pull requests. Most of the issues were fixed long ago and stayed open, so nobody can see what is really left. Each one was checked against `main` at 6e2475a:

| Group | Issues |
| --- | --- |
| Fixed: the steps were run again on Linux and the problem is gone | 62 |
| Fixed: the merged fix, the new code or a contributor's check was read, not run | 31 |
| Belongs to [flisk-export](https://github.com/flisk-sh/flisk-export), the package that writes the deploy files | 12 |
| Real, with an ADR of its own | 5 |
| Real and small | 7 |
| Real, but not worth doing now, or a matter of taste | 15 |
| Repository rules and housekeeping | 13 |
| "Find 10 bugs" calls for contributors | 8 |

## Decision

ICE is impact × confidence × ease, each from 1 to 10. The scores are a judgement, not a measurement.

| Work | Impact | Confidence | Ease | ICE |
| --- | --- | --- | --- | --- |
| [Registering a folder never changes its code](adr-adopt-existing-folder.md) (#320) | 10 | 9 | 8 | **720** |
| Close the 93 fixed issues, each with a comment that says how it was checked | 7 | 9 | 9 | **567** |
| The hook that stops AI agents from editing generated files also follows symlinks (#1214) | 6 | 9 | 9 | **486** |
| [What `--purge` deletes](adr-purge-postgres.md) (#984, PR 1282) | 9 | 7 | 5 | **315** |
| [Two databases of the same kind](adr-tool-host-ports.md) (#526, #527) | 6 | 8 | 6 | **288** |
| [A project inside a project](adr-nested-projects.md) (#118) | 5 | 8 | 7 | **280** |
| `flisk stack --move` says so when nothing changed (#802) | 3 | 9 | 9 | **243** |
| One shape for `--json` errors: `data` is `null`, and stderr gets one line (#177, #541) | 4 | 8 | 7 | **224** |
| `flisk up` asks Docker once per container, not every 2 seconds (#869) | 3 | 8 | 7 | **168** |
| The MCP tools declare what they return (#302) | 4 | 8 | 5 | **160** |
| After `flisk up --only`, the services left out are not reported as broken (#982). Reproduce it with Docker first | 5 | 5 | 4 | **100** |

They are done in this order, one pull request each. The small ones need no ADR of their own.

The rest:

1. **flisk-export.** The 12 issues move to that repository. The newest version on npm is 0.10.0, which this CLI already uses, so nothing can be fixed here until that package has a release.
2. **Pull requests.** [1331](https://github.com/flisk-sh/flisk-cli/pull/1331) is closed with thanks: its issue (#1322) no longer happens on `main`. [1069](https://github.com/flisk-sh/flisk-cli/pull/1069) and [1070](https://github.com/flisk-sh/flisk-cli/pull/1070) wait for their author, because nobody else can sign off their commits.
3. **Not now.** #123, #130, #147, #297, #301, #342, #866, #868, #870, #875, #887, #894, #104, #185, #704 stay open. For #297, Node itself reads `--env-file` before Flisk starts.
4. **Repository rules.** #210, #236, #237, #455, #456, #458, #460, #461, #462, #463, #464, #466, #467 need a choice about settings or habits, not code.

## The fixed issues

- Run again: #85, #100, #102, #106, #108, #112, #116, #127, #128, #137, #139, #151, #154, #176, #196, #285, #287, #289, #290, #292, #294, #303, #305, #306, #307, #308, #311, #312, #313, #314, #321, #323, #326, #328, #330, #331, #333, #338, #349, #353, #534, #535, #549, #586, #594, #599, #602, #604, #613, #696, #825, #876, #877, #893, #1005, #1009, #1010, #1205, #1208, #1209, #1313, #1322.
- Read only: #10, #17, #117, #148, #295, #465, #522, #591, #592, #596, #709, #723, #799, #801, #804, #807, #813, #861, #872, #873, #885, #889, #980, #983, #991, #992, #993, #994, #1113, #1203, #1213. Those that need Docker, Windows or macOS could not be run here.
