`flisk resource --local` suggests the package manager used by the generated local service (for example, `bun install` for a service with `command: "bun run dev"`).

New agents using the file checkpoint store ignore the default `.agent-state/` folder, including agents created without `--local` and later run as local processes. Registering an existing resource preserves its custom `.gitignore`.
