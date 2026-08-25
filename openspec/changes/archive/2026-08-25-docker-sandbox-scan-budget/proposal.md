## Why

Launching pi with `cwd` at a large directory (e.g. `$HOME`) makes the secret-path
scan walk the entire tree with no bound on cost. The scan can take a long time to
finish, and when it does finish it can find thousands of matches, each becoming its
own `docker run` mount flag — an unsustainable, unreliable container launch. The
scan needs a bound, and a safe, explicit way for the user to proceed when that bound
is hit, instead of silently launching in a degraded or unsafe state.

## What Changes

- Add a wall-clock timeout (default `5000` ms) to `scanSecretPaths`, checked
  frequently enough (inside the entry loop, not just once per directory) that a
  single very large flat directory trips it too, and via an injectable clock so the
  behavior is deterministically unit-testable without a real sleep.
- On timeout, the scan result is **truncated**, not partial-but-usable: the caller
  MUST NOT apply whatever masks were found so far as if they were a complete list.
- At container launch/relaunch, when the scan is truncated, the extension blocks and
  (in an interactive session) presents the user a choice:
  - Continue launching (ignore the budget once, finish the full scan)
  - Skip secret masking (this session only)
  - Run on host (this session only)
  - Run on host, always in this directory (persisted)
  - Skip secret masking, always in this directory (persisted)
- Headless sessions (`print`/`json`, no UI to prompt) hard-block with a clear error
  instead of prompting, matching the existing headless-decline pattern used by
  `sandbox_edit`/`sandbox_reload`. They never silently degrade to an unmasked or
  unbounded launch.
- New `sandbox.yaml` keys, scalar and project-overrides-global (like `mounts`/`env`,
  not the additive-union merge used by `secret_paths`):
  - `disabled: true` — skip the sandbox entirely for this project; the session runs
    as if `/sandbox:toggle` had already been switched off before launch.
  - `skip_secret_scan: true` — launch and mount the project tree normally, but never
    run the secret-path scan (no masks are ever computed).
  - `secret_scan_timeout_ms: <number>` — overrides the default `5000`; this is what
    "run always" and "continue, always" persist to, and what a user can pre-set for
    a known-huge trusted project.
- `sandbox_view` reports the effective scan timeout, whether scanning is
  skipped/disabled, and whether the most recent launch's scan was truncated.

**Explicitly out of scope / accepted limitations for this change:**
- The timeout bounds scan *latency* only, not the *number* of matches found. A scan
  that finishes quickly can still find enough matches to produce a very large
  `docker run` invocation. Not addressed here.
- If a session launches with `disabled: true` (no container ever started) and the
  user later runs `/sandbox:toggle` to turn the sandbox on, that lands in the
  existing fail-closed "blocked" state (enabled, no container) rather than lazily
  launching one. Not addressed here.

## Capabilities

### New Capabilities
- `docker-sandbox-scan-budget`: the wall-clock scan budget and its default, the
  truncated-scan block/choice flow (5 interactive choices, headless hard-block), and
  the runtime effects of the `disabled` and `skip_secret_scan` config keys.

### Modified Capabilities
- `docker-sandbox-config`: adds the `disabled`, `skip_secret_scan`, and
  `secret_scan_timeout_ms` `sandbox.yaml` keys and their scalar merge precedence.
- `docker-sandbox-secret-masking`: the project-tree scan is now bounded by the scan
  budget instead of running to completion unconditionally; a truncated scan is never
  treated as a complete mask list; `sandbox_view`'s masked-paths reporting gains
  scan-budget state.

## Impact

- `docker-sandbox/secrets.ts`: `scanSecretPaths` return contract changes to signal
  truncation; timeout check needs an injectable clock.
- `docker-sandbox/config.ts`: `SandboxYaml` schema gains three keys; `mergeConfig`
  gains their scalar project-overrides-global resolution.
- `docker-sandbox/index.ts`: launch flow gains the truncated-scan block/prompt
  (`ctx.ui.select`), the headless hard-block path, `disabled`/`skip_secret_scan`
  handling in `resolveConfig`/`launchContainer`, and `sandbox_view` output additions.
- `docker-sandbox/secrets.test.ts`: new tests for the timeout/truncation contract,
  requiring a fake-clock injection point.
