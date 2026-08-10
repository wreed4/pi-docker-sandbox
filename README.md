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
