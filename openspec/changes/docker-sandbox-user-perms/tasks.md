## 1. User mapping plumbing (docker.ts)

- [ ] 1.1 Add an optional `user?: string` param (format `"uid:gid"`) to `runContainer` and inject `--user <user>` into the `docker run` args when present
- [ ] 1.2 Add an optional `user?: string` to `ExecOptions` and inject `--user <user>` into `docker exec` args in `execInContainer` when present
- [ ] 1.3 Add an optional `user?: string` param to `execCapture` and inject `--user <user>` into its `docker exec` args when present

## 2. Host identity resolution (index.ts)

- [ ] 2.1 Compute the host user mapping at launch using `process.getuid?.()`/`process.getgid?.()`, producing `"uid:gid"` on POSIX and `undefined` on unsupported platforms
- [ ] 2.2 Store the resolved `user` string in `SandboxState`
- [ ] 2.3 Pass `user` to `runContainer` at launch and to every `docker exec` via the container operations (`operations.ts` exec paths)

## 3. HOME env var (config.ts)

- [ ] 3.1 Add a default env passthrough set (initially `HOME`) that is merged beneath user/project `env` so explicit `sandbox.yaml` entries override it
- [ ] 3.2 Confirm `HOME` is present in the container env passed to `docker run` (env var only — do NOT mount or create the home directory)

## 4. Operations wiring (operations.ts)

- [ ] 4.1 Thread the `user` mapping into `createContainerReadOps`/`WriteOps`/`EditOps`/`BashOps` so their `execCapture`/`execInContainer` calls run as the mapped user

## 5. Verification

- [ ] 5.1 Verify `docker exec <container> id` reports the host UID/GID (non-root) on a POSIX host
- [ ] 5.2 Write a file via the agent into the project mount and confirm host ownership matches the launching user (no root-owned files)
- [ ] 5.3 Confirm `$HOME` is set and `~` resolves to the host home path value inside the container (env var only; directory is not mounted)
- [ ] 5.4 Confirm a root-only operation (e.g. runtime `apk add`) now fails with a permission error
- [ ] 5.5 Confirm graceful fallback when UID/GID is unavailable (no `--user` flag emitted)

## 6. Docs

- [ ] 6.1 Update README to describe non-root execution, host-matched permissions, `HOME` env-var passthrough (not mounted), and the Windows fallback
