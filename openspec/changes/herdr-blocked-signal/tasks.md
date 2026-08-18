## 1. index.ts: emit herdr:blocked around the confirm dialog

- [ ] 1.1 In `approveMutation()` in `docker-sandbox/index.ts`, before calling `ctx.ui.confirm(title, body)`, emit `pi.events.emit("herdr:blocked", { active: true, label: title })`
- [ ] 1.2 Wrap the `ctx.ui.confirm()` call in `try`/`finally`, emitting `pi.events.emit("herdr:blocked", { active: false })` in `finally` so it clears whether approved, declined, thrown, or cancelled
- [ ] 1.3 Leave the `!ctx.hasUI` early-return branch untouched — no emit added there
- [ ] 1.4 Add a short comment above the emits explaining the Herdr pane-status contract (mirrors the docstring-style comments already on `approveMutation`)

## 2. Cleanup

- [ ] 2.1 Delete `~/.pi/agent/extensions/herdr-needs-attention.ts` (standalone workaround made obsolete by this change) if it exists on this host

## 3. Docs

- [ ] 3.1 Mention the `herdr:blocked` emission in `docker-sandbox/README.md`'s approval section (if present), so the behavior isn't only discoverable by reading `index.ts`

## 4. Verification

- [ ] 4.1 Type-check `docker-sandbox/index.ts` (e.g. via `tsc` against the mounted SDK) to confirm `pi.events.emit` is a valid call in `approveMutation`'s scope and the change introduces no new type errors
- [ ] 4.2 Confirm by reading the edited code that both `sandbox_edit` and `sandbox_reload` go through `approveMutation()` (no separate `ctx.ui.confirm()` call site was missed)
- [ ] 4.3 Confirm the `finally` block runs on the declined path, the approved path, and (by reasoning about `try`/`finally` semantics) a thrown/cancelled `ctx.ui.confirm()`
