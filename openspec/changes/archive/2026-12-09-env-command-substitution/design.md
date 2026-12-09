## Context

See `proposal.md` - Why. `mergeConfig` (`docker-sandbox/config.ts`) already resolves each env entry through `resolveEnvEntry` into a `NAME=value` string; `resolveConfig` in `index.ts` calls `mergeConfig` on every launch and relaunch, and `runContainer` passes the result as `-e` flags. Project `sandbox.yaml` is only parsed when `ctx.isProjectTrusted()`. `mergeConfig` already throws on invalid config (`validateScanBudgetKeys`), and callers treat that as a launch failure.

## Goals / Non-Goals

**Goals:**
- Declare a host-command-derived env value in `sandbox.yaml` with no change to how resolved env reaches Docker.
- Keep existing literal and passthrough entries byte-for-byte compatible.

**Non-Goals:**
- No general shell expansion in env values (`$VAR`, backticks, partial substitution like `a$(cmd)`).
- No caching of command output across launches, no per-command timeout configuration.
- No new trust prompt; the existing project-trust gate is the control.
- No masking of the resolved value in `sandbox_view` beyond what exists (it already lists env names only).

## Decisions

**Whole-value `$(...)` syntax.** A value that starts with `$(` and ends with `)` is a command; everything else is literal. This mirrors the shell form users already know from `GH_TOKEN=$(gh auth token)`, while keeping the rule trivially predictable and leaving every existing literal untouched. Alternative: a structured form (`env: [{ name, command }]`) was rejected because it changes the list's element type and breaks the existing string-list schema and `patchProjectSandboxYaml`'s handling.

**Run with `sh -c`, synchronously, in `resolveEnvEntry`.** `execFileSync("sh", ["-c", command])` with `stdio: ["ignore","pipe","pipe"]`, matching the file's existing use of `execFileSync` and keeping `resolveConfig` synchronous (its own comment requires that). Alternative: async spawn was rejected because it would force `mergeConfig`/`resolveConfig` async for one feature.

**Fail the launch on command failure.** Non-zero exit, timeout (10s), or spawn error throws `env <NAME>: command \`<cmd>\` failed: <stderr>`. Silently dropping the variable would start a sandbox that appears configured but lacks a credential, and the failure would surface later as an unrelated auth error. This matches how invalid scan-budget config already fails closed. Cost: an expired login blocks launch until fixed.

**Strip only trailing newlines.** Matches shell command substitution; interior whitespace/newlines are preserved. Empty output yields `NAME=` (not an error).

**Evaluated at every launch/relaunch.** `resolveConfig` already runs then, so tokens are fresh without extra machinery.

## Risks / Trade-offs

- **[Risk] Arbitrary host command execution from config.** → Mitigation: project yaml is only read for trusted projects, global yaml is user-owned, and in-container writes to either config dir are blocked (`protect-sandbox-config-dir`); durable edits go through `sandbox_edit` approval. README documents it.
- **[Risk] Slow command delays launch.** → 10s timeout bounds it, surfaced as a launch error.
- **[Trade-off] Commands re-run on every relaunch** (including `sandbox_edit`/`sandbox_reload`). Acceptable; keeps values fresh.
