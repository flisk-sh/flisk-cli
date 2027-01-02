`flisk agent sessions <resource> --watch` refreshes every two seconds. In a terminal it redraws the display and retries failed requests so it can recover after an agent restart. When stdout is piped or redirected, it appends snapshots without clear-screen escape codes and exits with status 1 on a failed request. `--watch` cannot be combined with `--json`.

`flisk agent sessions <resource> --session-id <id>` accepts 1-128 ASCII letters, digits, hyphens or underscores. Invalid IDs are rejected before contacting the agent. Omit `--session-id` to list all sessions.
