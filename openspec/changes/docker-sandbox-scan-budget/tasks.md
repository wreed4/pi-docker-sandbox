## 1. Scan timeout and truncation contract (`secrets.ts`)

- [x] 1.1 Change `scanSecretPaths` to accept `opts?: { timeoutMs?: number; now?: () => number }` and return `{ masks: SecretMask[]; truncated: boolean }` instead of a bare `SecretMask[]`.
- [x] 1.2 Compute a deadline (`now() + timeoutMs`, or unbounded when `timeoutMs` is `0`/`undefined`) once per call; default `now` to `Date.now`.
- [x] 1.3 Check the deadline at the top of every `walk()` call, and every ~256 entries inside the per-directory loop; once tripped, short-circuit all remaining recursion without further `readdirSync` calls.
- [x] 1.4 On truncation, return `{ masks: [], truncated: true }` — never the partial matches found so far.
- [x] 1.5 Update the existing call site(s) and the existing performance sanity test in `secrets.test.ts` for the new return shape.

## 2. `sandbox.yaml` schema for the three new keys (`config.ts`)

- [x] 2.1 Add `disabled?: boolean`, `skip_secret_scan?: boolean`, `secret_scan_timeout_ms?: number` to the `SandboxYaml` interface.
- [x] 2.2 Validate each on parse: `disabled`/`skip_secret_scan` must be boolean when present; `secret_scan_timeout_ms` must be a positive integer when present. Throw a clear, scope-labeled error otherwise (matching `resolveBuildContexts`'s existing error style).
- [x] 2.3 In `mergeConfig`, resolve all three as plain scalars with project-overrides-global precedence (project's value wins outright when both scopes set it; otherwise whichever scope set it applies; default when neither sets it: `disabled: false`, `skip_secret_scan: false`, `secret_scan_timeout_ms: 5000`).
- [x] 2.4 Add the three resolved scalars to `MergedConfig`.
- [x] 2.5 Add a small helper to patch exactly one of these keys into the project `sandbox.yaml` on disk: read via `parseSandboxYaml`, set the key on the parsed object, serialize with the `yaml` package's `stringify`, write to `projectPaths(cwd).yaml` (creating the directory if needed). Must not touch any other key or the global file.

## 3. Launch-flow integration (`index.ts`)

- [x] 3.1 Split the project-tree scan out of `resolveConfig` so `resolveConfig` stays synchronous and returns merged config + mounts without scanning.
- [x] 3.2 Add an async step (used by both `launchContainer` and `relaunchContainer`) that: skips straight to host-fallback when `disabled` is set; skips straight to build/run with empty masks when `skip_secret_scan` is set; otherwise calls the timeout-bounded scan.
- [x] 3.3 When `disabled` is set (from config, at session start): set the session-local `enabled` flag to `false`, report status/notify exactly as `/sandbox:toggle`-off does, and return without scanning, building, or running anything.
- [x] 3.4 When the scan truncates and `ctx.hasUI`: show a `ctx.ui.select` with exactly five options and branch:
  - Continue launching → re-run the scan with no timeout, use the resulting masks.
  - Skip secret masking (session) → proceed with `masks = []`, no disk write.
  - Run on host (session) → same effect as 3.3, no disk write.
  - Run on host, always in this directory → patch `disabled: true` into project `sandbox.yaml` (task 2.5), then same effect as 3.3.
  - Skip secret masking, always in this directory → patch `skip_secret_scan: true` into project `sandbox.yaml` (task 2.5), then proceed with `masks = []`.
- [x] 3.5 When the scan truncates and `!ctx.hasUI`: throw a clear error naming the directory and the three resolving `sandbox.yaml` keys; rely on the existing `session_start`/`rebuildAndRelaunch` catch blocks to turn it into the standard failure status/notify, matching today's Docker-unavailable/build-failure handling.
- [x] 3.6 Track the most recent launch's scan outcome (`"complete" | "skipped" | "truncated-then-<choice>"`) in session state for `sandbox_view` to report.

## 4. `sandbox_view` reporting

- [x] 4.1 Report the effective `secret_scan_timeout_ms` for the current project.
- [x] 4.2 Report whether `skip_secret_scan` or `disabled` is currently in effect.
- [x] 4.3 Report whether the most recent scan was truncated (and if so, which choice was taken), distinctly from "scan skipped" and from "scan found no matches".
- [x] 4.4 Adjust the "Sandbox not yet started" state text to distinguish a `disabled`-config start from any other not-yet-started state.

## 5. Tests

- [x] 5.1 `secrets.test.ts`: fake-clock tests proving the deadline trips both on deep recursion and inside one large flat directory (simulate via the injected `now`, no real sleeping and no huge fixture required).
- [x] 5.2 `secrets.test.ts`: a real-clock smoke test using a near-zero `timeoutMs` against the existing small fixture, asserting `truncated: true` and `masks: []`.
- [x] 5.3 `secrets.test.ts`: unbounded (`timeoutMs: 0`/omitted) behaves exactly as today, `truncated: false`.
- [x] 5.4 Config tests: schema validation errors for wrong-typed/non-positive values; scalar merge precedence (global-only, project-only, both-set-project-wins) for all three keys.
- [ ] 5.5 Manual/interactive verification: confirm `ctx.ui.select` renders correctly when invoked from `session_start`, before first render (flagged as a risk in design.md) — do this early, before finishing task 3.4.

## 6. Docs

- [x] 6.1 `docker-sandbox/README.md`: document the three new keys, the five-choice truncation prompt, and the headless hard-block behavior.
- [x] 6.2 Call out the new default `5000` ms scan timeout as a behavior change for any project whose scan currently takes longer, with a pointer to `secret_scan_timeout_ms`.
