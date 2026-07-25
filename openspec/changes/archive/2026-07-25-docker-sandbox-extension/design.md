## Context

pi executes tool calls on the host. We want a Docker-backed sandbox that behaves as if pi were running inside a container: all `read`/`write`/`edit`/`bash` (and user `!` bash) execute in a long-lived per-session container, only user-mounted paths are visible, and env can be passed through. The agent may evolve the image and mounts over time, but only via host-side tools that require mandatory user approval.

Two proven pi patterns anchor the implementation: the `ssh.ts` example (overriding read/write/edit/bash with custom operations, redirecting user bash, rewriting cwd in the system prompt) and the `sandbox/` example (global+project config merge with project precedence, tool override, status/notify, session lifecycle).

## Goals / Non-Goals

**Goals:**
- Transparent redirection of read/write/edit/bash + user bash into one long-lived container per session.
- Two-layer image model: global base (`pi-sandbox-base:latest`) + optional project image derived from a `FROM pi-sandbox-base` Dockerfile.
- Single `sandbox.yaml` per scope for mounts + env, deep-merged with project precedence.
- Same-path bind mount of project cwd; preserved image-attachment behavior on read.
- Host-side, approval-gated tools to read/edit Dockerfiles and yaml and to rebuild; headless hard-decline.
- Sane default base Dockerfile that is never overwritten on upgrade.

**Non-Goals:**
- Secret spoofing / TLS MITM.
- Running pi itself inside the container (pi stays on the host and authenticates providers there).
- Windows support (Linux/macOS via `docker` CLI only).
- Routing host file access outside mounts (intentionally invisible).

## Decisions

**Docker via CLI shell-out.** Shell out to `docker` (build/run/exec/rm) like `ssh.ts` shells out to `ssh`, rather than a Docker SDK. Rationale: zero heavyweight deps, matches example patterns, easy to debug. Alternative (dockerode) rejected for dependency weight.

**All ops via `docker exec` using pi tool factories.** Reuse `createReadTool`/`createWriteTool`/`createEditTool`/`createBashTool` with custom `ReadOperations`/`WriteOperations`/`EditOperations`/`BashOperations` implemented over `docker exec`. This preserves pi's read image-attachment handling (readFile = `docker exec cat`, mime = `docker exec file --mime-type -b`), write via `base64 -d | tee`, and bash with timeout/abort/stream handling. Alternative (hand-rolled tools) rejected because it would lose native attachment/streaming behavior.

**Long-lived container, lazy start.** Launch on `session_start` (or first tool use if daemon check deferred), keep running, `docker exec` per call, `docker rm -f` on `session_shutdown`. Container name `pi-sandbox-<slug>-<sessionshort>` avoids cross-session collisions. Rationale: persistent state between calls (installed packages, servers).

**Image naming.** Base: `pi-sandbox-base:latest`. Project: `pi-sandbox-<slug>-<shorthash>:latest`, where `<slug>` is a readable lowercased cwd approximation and `<shorthash>` guards against slug collisions. Build lazily; explicit `rebuild_base`/`rebuild_project` tools force rebuild.

**Config: one YAML per scope + separate Dockerfile.** `sandbox.yaml` holds `mounts` (`host:container:ro|rw`) and `env` (passthrough names + `NAME=value` literals). Dockerfile stays a real Dockerfile. Deep-merge global←project, project wins on conflict. Adds a `yaml` dependency. Alternative (two JSON files) rejected per user preference for a single YAML.

**Default base Dockerfile, write-once.** On first run create the global `Dockerfile.sandbox` (`FROM alpine` + bash/coreutils/git/ripgrep/curl/ca-certificates) inside a `DO NOT TOUCH` comment block. Never overwrite if it exists, so upgrades cannot clobber user/agent edits.

**Approval + headless.** Mutating tools always call `ctx.ui.confirm()` (no timeout). In headless (`ctx.hasUI === false`) they return an error result rather than being hidden, so the model gets a clear explanation. Read tools need no approval.

**System prompt note.** On `before_agent_start`, annotate the cwd line to indicate execution occurs inside the Docker sandbox, mirroring the SSH example's cwd rewrite.

## Risks / Trade-offs

- **Docker not installed / daemon down** → Detect early via `docker info`; surface a clear error and refuse to run rather than silently executing on host.
- **`docker exec` overhead per file op** → Slower than host FS, acceptable for sandbox isolation; batch where practical.
- **Image/slug collisions** → Mitigated by `<shorthash>` suffix on project image and session-short suffix on container name.
- **Project Dockerfile not `FROM pi-sandbox-base`** → Validate before build; clear error.
- **Rebuild/relaunch mid-session loses in-container ephemeral state** → Expected; relaunch is explicit (config/Dockerfile edit or rebuild tool) and user-approved.
- **Trust:** project-local config only honored when the project is trusted (`ctx.isProjectTrusted()`), consistent with pi conventions.
- **Bind mount of cwd is read-write by default** → Matches expectation that the project is editable; other mounts default per their `ro|rw` spec.
