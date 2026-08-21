## Context

See `proposal.md` - Why. The project `cwd` is always bind-mounted whole, read-write, at the same path (`docker-sandbox-runtime`'s "Same-path project mount"), and that mount is pushed last in `resolveConfig()` in `docker-sandbox/config.ts`, then applied via `-v` flags in `runContainer()` in `docker-sandbox/docker.ts`. Docker has no "mount this directory except these sub-paths" primitive; exclusion has to be layered on top as additional mounts. This is the same technique OCI runtimes use for `maskedPaths` (tmpfs over directories, bind-mount of an empty file over files) and the same one ToolHive's `.thvignore` uses for the identical "bind-mounted repo, hide secrets" problem.

## Goals / Non-Goals

**Goals:**
- Mask known secret-like paths at the mount layer so masking is uniform across bash/read/write/edit/user-bash with no per-tool logic.
- Ship a sane, default-on pattern list requiring zero config for the common case.
- Let a project extend or exempt specific patterns via `sandbox.yaml` without inventing a new config file format.
- Never touch, move, or read the real host file/directory being masked.

**Non-Goals:**
- Content-based secret scanning (entropy/gitleaks-style detection of unnamed secrets) — different problem, out of scope.
- Live re-masking of files created mid-session without a relaunch — matches the existing mount/env timing model (computed once per launch/relaunch).
- Blocking access to secrets injected via `sandbox.yaml` `env:` — unrelated mechanism, unaffected by this change.

## Decisions

### Masking mechanism: layered tmpfs/empty-bind mounts, not app-level path blocking
Add mounts *after* the base project mount: `--mount type=tmpfs,destination=<path>,readonly` for directories, `-v <shared-empty-file>:<path>:ro` for files. Later mounts targeting a sub-path of an earlier mount shadow it inside the container's mount namespace — this is standard Docker/OCI behavior (see `maskedPaths` in the OCI runtime spec), not a hack.

Alternative considered: block known paths in the `read`/`write`/`edit` tool wrappers before they reach `docker exec`. Rejected — `bash` has an unrestricted shell inside the container, so the real file is still on disk and reachable by `cat`, `cp`, piping, etc. Mount-layer masking is the only approach that covers `bash` (and any process it spawns) without special-casing it.

### Shared empty file, not `/dev/null`
File masks bind-mount one extension-managed empty regular file (created once under the global config dir, e.g. alongside `Dockerfile.sandbox`/`sandbox.yaml`), not `/dev/null`. A 2025 runc advisory (GHSA-9493-h29p-rfm2) shows bind-mounting `/dev/null` for path masking is subject to race conditions if that inode is ever replaced; a plain empty regular file avoids that class of issue entirely and behaves identically for our purposes (empty, read-only content at the target path).

### Read-only masks, not silently-discarded writable ones
Both mask types are read-only. A tool that tries to write into a masked path gets a permission error instead of appearing to succeed while the write vanishes (tmpfs) or is rejected by the ro bind. Honest failure over silent data loss.

### `secret_paths`/`allow_secret_paths`: additive union, not keyed-override merge
`mounts` and `env` merge by key (container target / var name) with project overriding global, because those represent one intended value per key. Secret patterns aren't like that — a global pattern and a project pattern should both apply. So these two lists merge as a deduplicated union across scopes, and the only way to remove a default or global-scope pattern's effect is to list it explicitly in `allow_secret_paths` (which itself unions across scopes). This keeps the merge model simple: no negation syntax inside the pattern list itself, just two lists with opposite effects.

### Scan timing and scope: computed in `resolveConfig()`, at launch/relaunch, skipping vendor dirs
The scanner runs on the host, synchronously, as part of the same `resolveConfig()` call that already builds the mount list — no new lifecycle hook needed. It walks recursively under `ctx.cwd`, skipping `.git`, `node_modules`, `.venv`, `vendor`, `dist`, `build`, `target`, `.next` (extendable later if needed) to keep it fast even on large repos and to avoid matching vendored files that aren't the user's own secrets.

Alternative considered: only match patterns directly under `cwd` (like ToolHive's `.thvignore`, which doesn't support `**` globs). Rejected for this project specifically because monorepos commonly have a `.env` per package, and "even if they're in-repo" implies catching those too; the vendor-dir skip list keeps the recursive walk cheap enough in practice.

### Visibility: `sandbox_view` lists masked paths, never contents
Consistent with how `sandbox_view` already surfaces mount/env/trust/inheritance state, the resolved mask list (paths + directory-vs-file, never content) is added to its output so masking is never a silent, undiscoverable behavior.

## Risks / Trade-offs

- **Default pattern list is inherently incomplete** → It's a curated starting set (see proposal), not a guarantee; `secret_paths` lets projects extend it. Documented plainly in `sandbox_view`/README, not oversold as exhaustive secret detection.
- **Mid-session secret creation isn't masked until relaunch** → Same limitation as every other mount/env value today; `sandbox_reload`/`sandbox_edit` already relaunch, so the fix is one existing action away, not a new workflow.
- **Recursive scan cost on very large repos** → Vendor-dir skip list bounds the common case; if a repo still has pathological scan time, a future `sandbox.yaml` `secret_scan_ignore`-style knob could add more skip dirs, but isn't needed for v1.
- **False positives from broad defaults (e.g. `*.key`) masking a non-secret file the project wanted visible** → `allow_secret_paths` is the escape hatch; documented alongside the default list.

## Migration Plan

No migration: this is purely additive (new default-on behavior, new optional `sandbox.yaml` keys). Existing sessions get the new default masks on their next container launch/relaunch. No `.openspec.yaml` flags needed since this isn't editing prior archived requirements' text, only adding new ones.
