## Context

See `proposal.md` - Why. Relevant existing mechanics (`docker-sandbox/config.ts`, `docker-sandbox/index.ts`, `docker-sandbox/docker.ts`):

- `resolveConfig` builds `mounts: Mount[]`, always pushing an unconditional `{ host: ctx.cwd, container: ctx.cwd, mode: "rw" }` (and the linked-worktree git-dir mount) last, overriding any user mount at that exact target. This is the precedent this change follows.
- `runContainer` passes every `Mount` as `-v host:container:mode` plus, separately, `SecretMask[]` as either `--mount type=tmpfs,...,readonly` (dir) or a shared empty ro file bind (file). Docker (moby) sorts all mounts by destination depth before applying them, so a deeper target always wins regardless of flag order — already relied on by the secret-mask mechanism and documented on `runContainer`.
- The global config directory (`~/.pi/agent/extensions/docker-sandbox/`) is never mounted into the container today unless a user's own `mounts:` entry happens to expose it.
- `sandbox_view` already reads and displays the full content of both scopes' `Dockerfile.sandbox`/`sandbox.yaml` directly from the host filesystem, independent of anything mounted in the container.

## Goals / Non-Goals

**Goals:**
- Make it impossible to durably change sandbox config from inside the container; every durable change must go through `sandbox_edit` (or manual host editing).
- Keep the read-only mounts unconditional and non-overridable by `sandbox.yaml`, since the file being protected is exactly the file that would otherwise control the override.
- Preserve read access to real content from inside the container (parity with `sandbox_view`, no new confidentiality claim).
- Reuse the existing `Mount`/`runContainer` machinery; no new Docker mount type.

**Non-Goals:**
- Not attempting to prevent a `--privileged`/`SYS_ADMIN` container from remounting itself — out of scope; this extension never grants those capabilities.
- Not changing `sandbox_edit`/`sandbox_reload`'s approval flow, diff rendering, or headless-decline behavior.
- Not masking (hiding) content — rejected in exploration because `sandbox_view` already discloses it unconditionally, so hiding would only create an inconsistency between what `sandbox_view` and in-container `cat` report, with no confidentiality benefit.
- Not extending protection to a linked worktree's main-worktree `.pi/docker-sandbox/` — that directory is never mounted into a linked worktree's container today (only the main worktree's git common dir is), so there is nothing to protect there.

## Decisions

**Read-only self-mount, not tmpfs mask, when the directory exists.** The project/global config directories are bind-mounted back onto themselves with `mode: "ro"` rather than shadowed with an empty `tmpfs` (the existing `SecretMask` mechanism). Rationale: `sandbox_view` already discloses real content, so an empty mask would only make `cat`/`bash` inside the container disagree with `sandbox_view` for no security gain. `mode: "ro"` is already a first-class `Mount` field consumed by `runContainer`, so this needs no new Docker invocation shape — reuse `Mount`, not `SecretMask`.

**Host-side pre-creation of the project config directory before launch.** `docker run -v host:container` auto-creates a missing host-side bind source, and on typical (rootful) Docker installs that new directory is owned by root, which would later block `sandbox_edit`'s own `mkdirSync`/`writeFileSync` (run as the invoking host user) from working. Creating the directory ourselves via Node `mkdirSync(dir, { recursive: true })` before the container launches — mirroring `ensureDefaultDockerfile`'s existing global-dir creation — guarantees correct host ownership regardless of Docker's rootful/rootless configuration. The global config directory already exists by launch time via the existing `ensureDefaultDockerfile()` call at `session_start`, so it needs no new pre-creation step.

**Filtering happens in `resolveConfig`, unconditionally, before the mount list is finalized.** Any user `mounts:` entry (either scope) whose container target equals or is nested under either protected directory is dropped in the same pass that already special-cases `ctx.cwd`/`worktreeGitDir`, then the two protective `ro` mounts are appended last — identical shape to the existing cwd/worktree-git-dir handling, so reviewers already familiar with that code read this as the same pattern applied twice more.

**`sandbox_view` gets a new, separate section rather than joining the general mounts list.** Folding these into `Mounts:` would make them look like something the user configured (and invite a bug report asking "why can't I override this mount"). A distinct "Protected config paths (read-only in container)" section states the guarantee directly.

**Alternatives considered** (see proposal's exploration): full tmpfs masking (rejected — no confidentiality gain, creates a `sandbox_view`-vs-`cat` inconsistency); relying on `secret_paths`/`allow_secret_paths` (rejected — circular, since that list lives inside the very file being protected and an agent could edit `allow_secret_paths` to defeat it before this change).

## Risks / Trade-offs

- **[Risk] A project that legitimately wants to script sandbox.yaml generation from inside the container (e.g. a setup script) breaks.** → Mitigation: none needed by design — that workflow must go through `sandbox_edit` instead, which is the point of this change. If a real use case surfaces, it argues for a host-side CLI/script entry point outside the container, not for weakening this guarantee.
- **[Risk] Docker mount-ordering (destination-depth sort) behavior changes in a future Docker version.** → Mitigation: already an existing dependency of the secret-masking and worktree-git-dir mounts; no new exposure. Covered by the existing scenario tests for those features plus this change's own tests asserting the config-dir mount appears last / wins at its target.
- **[Trade-off] Slightly more mounts per container (+1 or +2).** → Negligible; consistent with the existing per-project-mask mount count, which can already be much larger.
