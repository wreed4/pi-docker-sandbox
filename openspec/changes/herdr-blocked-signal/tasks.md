## 1. index.ts: emit herdr:blocked around the confirm dialog

- [x] 1.1 In `approveMutation()` in `docker-sandbox/index.ts`, before calling `ctx.ui.confirm(title, body)`, emit `pi.events.emit("herdr:blocked", { active: true, label: title })`
- [x] 1.2 Wrap the `ctx.ui.confirm()` call in `try`/`finally`, emitting `pi.events.emit("herdr:blocked", { active: false })` in `finally` so it clears whether approved, declined, thrown, or cancelled
- [x] 1.3 Leave the `!ctx.hasUI` early-return branch untouched — no emit added there
- [x] 1.4 Add a short comment above the emits explaining the Herdr pane-status contract (mirrors the docstring-style comments already on `approveMutation`)

## 2. Cleanup

- [x] 2.1 Delete `~/.pi/agent/extensions/herdr-needs-attention.ts` (standalone workaround made obsolete by this change) if it exists on this host — found and deleted; it hooked `tool_execution_start`/`tool_execution_end` for `sandbox_edit`/`sandbox_reload` to emit the same event, now superseded by the precise confirm-dialog-scoped emit in `approveMutation`

## 3. Docs

- [x] 3.1 Mention the `herdr:blocked` emission in `docker-sandbox/README.md`'s approval section (if present), so the behavior isn't only discoverable by reading `index.ts`

## 4. Verification

- [x] 4.1 Type-check `docker-sandbox/index.ts` (e.g. via `tsc` against the mounted SDK) to confirm `pi.events.emit` is a valid call in `approveMutation`'s scope and the change introduces no new type errors — verified by installing `@earendil-works/pi-coding-agent`, `typescript`, and `typebox` into a scratch `node_modules` (not committed; `package.json`/`package-lock.json` untouched via `--no-save`) and running `tsc --noEmit` on `HEAD` vs. the edited tree: identical 3 pre-existing, unrelated errors (a `renderCall` theme-signature mismatch and two `details`-missing errors on `sandbox_edit`/`sandbox_reload`'s `execute` return types) on both, zero new errors introduced
- [x] 4.2 Confirm by reading the edited code that both `sandbox_edit` and `sandbox_reload` go through `approveMutation()` (no separate `ctx.ui.confirm()` call site was missed) — `grep -n "ctx.ui.confirm"` shows exactly one call site, inside `approveMutation`
- [x] 4.3 Confirm the `finally` block runs on the declined path, the approved path, and (by reasoning about `try`/`finally` semantics) a thrown/cancelled `ctx.ui.confirm()` — both `return` statements inside the `try` (declined and approved) and any exception thrown by `ctx.ui.confirm()` all pass through the `finally` before propagating/returning, per JS `try`/`finally` semantics
