## Why

The sandbox always bind-mounts the whole project `cwd` into the container read-write, so any secret file that lives in-repo — `.env`, SSH keys, cloud credentials — is fully readable by every tool (bash included) the moment the container starts, whether or not it's gitignored. There is currently no way to keep a known secret path out of the container without breaking the same-path, live bind-mount model everything else depends on.

## What Changes

- Add a default, curated list of secret-like path patterns (`.env`, `.env.*` minus safe template suffixes, `.ssh/`, `id_rsa*`/`id_ed25519*`/`id_ecdsa*`, `*.pem`, `*.key`, `.aws/`, `.gcp/`, `.npmrc`, `.netrc`, `.pypirc`, `.docker/config.json`, `*.p12`, `*.pfx`, `credentials.json`, `secrets.yml`/`secrets.yaml`) that is masked inside the sandbox by default, on every project, with no config required.
- At container launch/relaunch, walk the mounted project tree (skipping vendor/heavy directories such as `.git`, `node_modules`, `.venv`, `vendor`, `dist`, `build`, `target`, `.next`) and compute the set of matching paths.
- Mask each matching path by adding extra mounts *after* the base project mount: directories get an empty, read-only `tmpfs`; files get a shared empty host file bind-mounted read-only at that exact container path. The real host file is never read, moved, renamed, or modified — masking happens only in the container's mount namespace, and only bash/read/write/edit tools ever see the sandbox's view.
- Add two new `sandbox.yaml` keys, merged additively (union, deduped) across global + project scope, not keyed-override like `mounts`/`env`:
  - `secret_paths` — additional patterns to mask, on top of the built-in default list.
  - `allow_secret_paths` — patterns to exempt from masking (including built-in defaults), for projects that intentionally want the agent to see a real secret file.
- Surface the resolved mask list (paths, not contents) in `sandbox_view`, consistent with how other sandbox state is already made visible.
- Document the known limitation: masks are computed once per launch/relaunch, so a secret file created mid-session isn't masked until the next relaunch — same timing model as mounts/env today.

## Capabilities

### New Capabilities
- `docker-sandbox-secret-masking`: default secret-path pattern list, path-matching/scan rules, and the tmpfs/empty-file masking mechanics applied on top of the project mount.

### Modified Capabilities
- `docker-sandbox-config`: `sandbox.yaml` gains `secret_paths` and `allow_secret_paths` keys with additive-union merge semantics (global + project), documented alongside the existing `mounts`/`env`/`build_contexts` schema.
- `docker-sandbox-runtime`: container launch applies the computed secret masks as additional mounts layered after the same-path project mount, so masked sub-paths are shadowed inside the container regardless of which tool (bash included) accesses them.

## Impact

- `docker-sandbox/config.ts`: new default pattern list, `sandbox.yaml` schema/merge additions, a project-tree scanner producing resolved mask entries.
- `docker-sandbox/docker.ts`: `runContainer` gains extra mount args (tmpfs for directories, ro bind of a shared empty file for files) appended after existing mounts.
- `docker-sandbox/index.ts`: `resolveConfig`/`launchContainer` wire the scanner into the existing config-resolution → container-launch flow; `sandbox_view` reports the resolved mask list.
- No changes to the `read`/`write`/`edit`/`bash` tool routing itself — masking is enforced at the mount layer, so it covers every tool uniformly, including user `!` bash.
