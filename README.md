# pi-docker-sandbox

A [pi](https://github.com/earendil-works/pi-coding-agent) extension that runs pi's
built-in `read`, `write`, `edit`, and `bash` tools — plus user `!` bash — inside a
long-lived, per-session **Docker container**. It feels as if pi were running inside
the container: only the paths you explicitly mount are visible, environment variables
are passed through by name, and the agent can (with your approval) evolve the image
and mounts over time.

Unlike disposable/ephemeral agent sandboxes, this extension keeps one container alive
for the whole session and transparently swaps it in for pi's own tool calls — the
agent doesn't need a separate "run in sandbox" tool, and it can propose changes to its
own environment (a `Dockerfile.sandbox`, bind mounts, env passthrough) that you approve
as an ordinary diff before they take effect.

## Highlights

- **Fails closed by default.** If the container isn't ready (Docker down, mid-relaunch),
  tool calls error instead of silently running on the host; `/sandbox:toggle` is the
  only opt-out, and it also lets you drop out of the sandbox for a session at will.
- **Secret paths masked by default.** `.env`, SSH/cloud keys, `.secrets/`, and other
  known secret-like paths are shadowed inside the container (empty file/dir) even
  though the project tree is mounted — configurable via `secret_paths`/
  `allow_secret_paths`.
- **Non-root by default.** The container runs as your host UID/GID, so files it
  creates keep host ownership — no `sudo` cleanup.
- **Git worktree aware.** Linked worktrees inherit project sandbox config from the
  main worktree (read-only, per-file) and get the main worktree's `.git` common dir
  auto-mounted so `git commit`/`add`/branch work inside the container.
- **Named build contexts.** `sandbox.yaml` can declare `build_contexts` so a
  `Dockerfile.sandbox` can `COPY --from=name` a local sibling repo that isn't
  published to a registry.
- **Approval-gated host tools.** `sandbox_view` (no approval) inspects runtime state,
  masks, mounts, and config; `sandbox_edit`/`sandbox_reload` (approval required, with
  a diff preview and sequential execution when batched) evolve the image and config.

See [`docker-sandbox/README.md`](docker-sandbox/README.md) for full details on all of
the above.

## Repository layout

- [`docker-sandbox/`](docker-sandbox) — the extension itself. **Start here:**
  [`docker-sandbox/README.md`](docker-sandbox/README.md) has install steps, the
  config file format, the host-side tools (`sandbox_view`/`sandbox_edit`/
  `sandbox_reload`), and the `/sandbox:toggle` command.
- [`openspec/`](openspec) — the [OpenSpec](https://openspec.dev) specs and change
  history this extension was built from (proposals, design docs, and archived
  changes for each feature).

## Install

```bash
cp -r docker-sandbox ~/.pi/agent/extensions/
cd ~/.pi/agent/extensions/docker-sandbox
npm install
```

See [`docker-sandbox/README.md`](docker-sandbox/README.md) for full details,
configuration, and usage.

## License

No license file yet — treat as all-rights-reserved until one is added.
