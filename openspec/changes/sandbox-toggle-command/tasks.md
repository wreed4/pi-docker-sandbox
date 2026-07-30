## 1. Session state model

- [ ] 1.1 Add a module-level `let enabled = true;` in `docker-sandbox/index.ts`, alongside the existing `state` variable.
- [ ] 1.2 Update `ready()` to `() => enabled && state?.container != null`.
- [ ] 1.3 Reset `enabled = true` at the top of the `session_start` handler so every new session starts enabled regardless of prior sessions.

## 2. `/sandbox:toggle` command

- [ ] 2.1 Implement a `toggleSandbox(ctx)` helper that:
  - reports "sandbox not active" via `ctx.ui.notify` and returns early if `state == null`;
  - otherwise flips `enabled`, updates the status indicator (see Section 4), and notifies the user of the new state and its effect on tool routing.
- [ ] 2.2 Register the command with `pi.registerCommand("sandbox:toggle", { description: "...", handler: async (_args, ctx) => toggleSandbox(ctx) })`.
- [ ] 2.3 Confirm (manually, via `pi -e ./docker-sandbox`) that a colon-namespaced command name is accepted by pi's command parser/autocomplete; if not, fall back to `sandbox-toggle` and update all docs/specs accordingly before finishing this change.

## 3. Tool routing while disabled

- [ ] 3.1 Verify (no code change expected, since it flows through `ready()`) that the `read`/`write`/`edit`/`bash` tool wrappers and the `user_bash` handler fall back to local execution when `ready()` is false due to `enabled === false`, matching the existing "no container" fallback path.
- [ ] 3.2 Add/adjust the `label` on the `bash` tool registration (currently `"bash (docker sandbox)"`) to not be misleading while disabled — either make the label dynamic per-call or leave the static label but ensure the system prompt annotation (Section 5) is the authoritative signal for the model.

## 4. Status indicator

- [ ] 4.1 On disable, call `ctx.ui.setStatus("docker-sandbox", ...)` with a distinct "sandbox disabled (host)" representation.
- [ ] 4.2 On enable, restore the normal `🐳 Sandbox: <image>` status text using `state.image`.

## 5. System prompt annotation

- [ ] 5.1 In `before_agent_start`, remove the `if (!ready()) return;` early return and instead always compute one of two replacement strings for the `Current working directory: ${localCwd}` line:
  - ready: `${localCwd} (executing inside a Docker sandbox container)` (unchanged wording);
  - not ready: `${localCwd} (executing directly on the host; the Docker sandbox is currently disabled or unavailable)`.
- [ ] 5.2 Apply the replacement unconditionally (both branches return a modified `systemPrompt`), so the annotation is present in every turn's system prompt, not just when ready.

## 6. `sandbox_view` reporting

- [ ] 6.1 Add a line to `sandbox_view`'s runtime state output stating whether the sandbox is currently enabled or disabled (e.g. `Toggle: enabled` / `Toggle: disabled`), placed near the existing `Container`/`Image`/`User` lines.
- [ ] 6.2 Ensure this line is present both when `state != null` (normal case) and reflects `enabled` correctly even if `state == null` (in which case toggle state is moot — state the sandbox is inactive as today, without a separate toggle line).

## 7. Docs

- [ ] 7.1 Update `docker-sandbox/README.md` to document `/sandbox:toggle`: what it does, that it preserves the container, that it's session-local/not persisted, and how the system prompt annotation reflects the live state.

## 8. Verification

- [ ] 8.1 Manual test: start a session, run `/sandbox:toggle`, confirm status indicator and a notification appear, then run a `bash` tool call and confirm (e.g. via `docker` absence markers or a host-only file) that it executed on the host.
- [ ] 8.2 Manual test: toggle back on, confirm the same container resumes handling tool calls (e.g. a package installed at runtime before disabling is still present after re-enabling) rather than a fresh container.
- [ ] 8.3 Manual test: toggle with no container ever launched (e.g. rename `docker` off `PATH` temporarily) and confirm the command reports "not active" and does not error.
- [ ] 8.4 Manual test: invoke `sandbox_view` before and after toggling and confirm the reported toggle state matches.
- [ ] 8.5 Run `openspec validate sandbox-toggle-command --type change --strict` and fix any issues before archiving.
