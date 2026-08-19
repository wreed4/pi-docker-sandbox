# Tasks

- [x] 1. In `docker-sandbox/index.ts`, replace the host fallback in each overridden tool (`read`/`write`/`edit`/`bash`) with a fail-closed path: when `enabled && state?.container == null`, return an `isError` result stating the container is not running, that host execution was refused, and that `/sandbox:toggle` intentionally runs on the host.
- [x] 2. In the `user_bash` handler, return rejecting bash operations under the same blocked condition so `!`/`!!` commands fail with the same refusal instead of executing locally.
- [x] 3. Change `/sandbox:toggle` to key off `enabled` alone (drop the `state == null` no-op): disabling with no container allows intentional host execution; re-enabling with no container returns to the blocked state with a matching notification. Guard the status indicator against `state == null`.
- [x] 4. Add the third state to the `before_agent_start` cwd annotation: enabled-but-unready → "container not running; tool calls will ERROR rather than run on the host".
- [x] 5. Remove the earlier `strict` config draft entirely: the `strict?: boolean` key from `SandboxYaml` in `config.ts`, all `resolveStrict`/strict plumbing in `index.ts`, and the "Strict (fail-closed)" line and yaml-guideline text in `sandbox_view`.
- [x] 6. Update `docker-sandbox/README.md`: replace the strict-mode documentation with fail-closed behavior (no config key), document the toggle as the escape hatch including when the sandbox never started.
- [x] 7a. `node --check` on `index.ts`/`config.ts` (syntax only; no `tsc`/npm available in this sandbox to type-check against `@earendil-works/pi-coding-agent`).
- [ ] 7b. Manual/interactive confirmation still needed before archiving: stop Docker or break the container, confirm a tool call returns an `isError` result with the refusal text (not silent host execution), then run `/sandbox:toggle` and confirm host execution resumes intentionally, then toggle back and confirm it returns to blocked.
