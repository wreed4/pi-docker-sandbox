## Why

The project-scope config directory `<cwd>/.pi/docker-sandbox/` (holding `sandbox.yaml` and `Dockerfile.sandbox`) lives inside the same-path, read-write project mount, so an agent running `bash`/`edit`/`write` *inside* the container can rewrite it directly — adding mounts, un-masking secrets (`allow_secret_paths`), setting `disabled`/`skip_secret_scan`, or planting a hostile Dockerfile — with no diff, no approval, and no host-side record. This completely bypasses the `sandbox_edit` approval gate that exists specifically to prevent unreviewed sandbox-config changes, and the tampered file is silently picked up on the next `session_start` with zero confirmation. Global scope is not exposed this way today because it is never mounted into the container.

## What Changes

- The extension SHALL always bind-mount `<cwd>/.pi/docker-sandbox/` back onto itself **read-only** inside the container, unconditionally and non-overridably (appended after the read-write project mount, following the same depth-wins pattern already used for the linked-worktree git-dir mount), so writes from inside the container fail at the mount layer regardless of what `sandbox.yaml` says.
- Any user-declared `mounts:` entry in `sandbox.yaml` targeting `<cwd>/.pi/docker-sandbox/` or a path nested under it SHALL be dropped before mounts are built, so the read-only guarantee cannot be defeated from within the very file it protects.
- The extension SHALL create `<cwd>/.pi/docker-sandbox/` on the host (if missing) before launch, owned by the invoking host user, so Docker never auto-creates it as root when the read-only mount is applied to a not-yet-existing project.
- As defense in depth, the extension SHALL also always bind-mount the global config directory (`~/.pi/agent/extensions/docker-sandbox/`) read-only at its own path, in case an unrelated broad user mount (e.g. `$HOME`) would otherwise expose it read-write.
- `sandbox_view` SHALL report both protected paths in a distinct "Protected config paths (read-only in container)" section, separate from the general mount list, so the guarantee reads as inherent rather than user-configured.
- `sandbox_edit`/`sandbox_reload` are unaffected: they write via the host filesystem directly, never through the container mount, so the approved-edit path continues to work exactly as today.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `docker-sandbox-config`: adds the requirement that the project- and global-scope config directories are always read-only inside the container, and that a user `mounts:` entry cannot re-open write access to them.
- `docker-sandbox-runtime`: adds the requirement describing the unconditional read-only self-mount of both config directories as part of container launch, including precedence over conflicting user mounts and visibility in `sandbox_view`.

## Impact

- `docker-sandbox/config.ts`: `resolveConfig` — filter conflicting user mounts targeting the protected directories; ensure the project config directory exists on the host before launch.
- `docker-sandbox/index.ts`: `resolveConfig`/`launchContainer` — append the two unconditional read-only mounts; `sandbox_view` — new "Protected config paths" section.
- No change to `docker-sandbox/docker.ts` (`Mount`/`runContainer` already support `mode: "ro"` bind mounts and destination-depth ordering).
- No change to `sandbox_edit`/`sandbox_reload` behavior or their approval gate.
