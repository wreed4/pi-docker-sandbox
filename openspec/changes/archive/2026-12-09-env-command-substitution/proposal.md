## Why

`sandbox.yaml` `env` only supports host passthrough by name or a literal value, so a short-lived credential such as `gh auth token` has to be exported in the shell before pi starts. There is no way to declare in config that a variable's value comes from a host command.

## What Changes

- An `env` entry of the form `NAME=$(command)` SHALL be resolved by running `command` on the host (via `sh -c`) each time the container is launched or relaunched; the container receives the command's stdout with trailing newlines stripped as the value of `NAME`.
- The command SHALL have a bounded wall-clock timeout (10 seconds). A non-zero exit, timeout, or spawn failure SHALL abort the launch with an error naming the variable, the command, and its stderr, rather than silently omitting the variable.
- Only a value consisting entirely of one `$(...)` is treated as a command. Every other `NAME=value` form (including values that merely contain `$`, `$(`, or `=`) stays a literal, so existing configs are unaffected.
- The README documents the syntax and the security implication: `$(...)` commands run on the host, outside the sandbox. A project `sandbox.yaml` is only read when the project is trusted, so commands from it only run for trusted projects.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `docker-sandbox-config`: the "Mount and env schema" requirement gains a third env form, `NAME=$(command)`, with its evaluation timing, output handling, and failure behavior.

## Impact

- `docker-sandbox/config.ts`: `resolveEnvEntry` gains command evaluation (new `runEnvCommand` helper); `mergeConfig` is unchanged apart from now being able to throw from env resolution.
- `docker-sandbox/index.ts`: `sandbox_edit` tool description mentions the new env form.
- `docker-sandbox/README.md`: env syntax and security notes.
- No change to `docker.ts` (`runContainer` still receives resolved `NAME=value` strings) and no change to trust gating.
