## 1. `config.ts`: command evaluation

- [x] 1.1 Add `runEnvCommand(name, command)` running `sh -c` via `execFileSync` with a 10s timeout, trailing-newline stripping, and an error naming the variable, command, and stderr on failure.
- [x] 1.2 Extend `resolveEnvEntry` so a `NAME=` value wholly wrapped in `$(...)` is evaluated; all other `NAME=value` forms remain verbatim literals and bare `NAME` remains passthrough.
- [x] 1.3 Unit tests in `config.test.ts`: stdout with trailing newlines stripped; partial/non-wrapped values (`a=b`, `$HOME`, `x$(echo y)`) stay literal; project command entry overrides a global entry by name; failing command throws naming the variable and stderr.

## 2. Docs and tool text

- [x] 2.1 Update `docker-sandbox/README.md` env example/comment and add the host-execution/trust note to the security section.
- [x] 2.2 Update the `sandbox_edit` tool description in `docker-sandbox/index.ts` so the `env` key's documented forms include `NAME=$(command)`.

## 3. Verification

- [x] 3.1 `npm run check` passes.
