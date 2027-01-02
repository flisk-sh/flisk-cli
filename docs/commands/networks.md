For HTTP service routes, `flisk networks` (also `flisk urls`) omits the default port 80 and shows nondefault ingress ports explicitly, matching `flisk status` and `flisk up`.

Choose only one output mode for `flisk networks`: `--raw`, `--json` or `--json-legacy`. Combining them exits with status 2. If `--json` is present, the error uses the versioned JSON envelope; otherwise it is printed on stderr.

`flisk networks --stack <name>` requires an existing stack name. An empty value, including `--stack "$STACK"` when `STACK` is unset, reports an error and exits with status 1. Omit `--stack` to list all stacks.
