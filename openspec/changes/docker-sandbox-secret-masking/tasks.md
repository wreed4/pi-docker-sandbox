## 1. Default pattern list and matching

- [ ] 1.1 In `docker-sandbox/config.ts`, add `DEFAULT_SECRET_PATTERNS` with the list from the proposal (`.env`/`.env.*` minus template suffixes, `.ssh/`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`, `*.pem`, `*.key`, `.aws/`, `.gcp/`, `.npmrc`, `.netrc`, `.pypirc`, `.docker/config.json`, `*.p12`, `*.pfx`, `credentials.json`, `secrets.yml`, `secrets.yaml`).
- [ ] 1.2 Implement a glob/pattern matcher (or adopt a small existing dependency) that supports the patterns above: literal names, `*` wildcards, and trailing-`/` directory patterns. Cover the `.env.*` minus-template-suffixes case explicitly (either as a negative sub-pattern list or a dedicated exclusion check).
- [ ] 1.3 Unit-test the matcher against each default pattern with at least one matching and one non-matching example (include `.env.example`/`.env.sample`/`.env.template`/`.env.dist` as non-matches).

## 2. sandbox.yaml schema: secret_paths / allow_secret_paths

- [ ] 2.1 Extend `SandboxYaml` in `docker-sandbox/config.ts` with optional `secret_paths?: string[]` and `allow_secret_paths?: string[]`.
- [ ] 2.2 Add a merge step (alongside `mergeConfig`'s existing mounts/env/build_contexts merges) that unions `secret_paths` (defaults + global + project, deduped) and separately unions `allow_secret_paths` (global + project, deduped), then computes the *effective* pattern set as `(defaults ∪ secret_paths) − allow_secret_paths`.
- [ ] 2.3 Add this effective pattern set to `ResolvedConfig`'s return shape.
- [ ] 2.4 Update the `sandbox_edit` tool's `yaml` parameter description and `promptGuidelines` in `docker-sandbox/index.ts` to document `secret_paths`/`allow_secret_paths` alongside `mounts`/`env`/`build_contexts`.

## 3. Project tree scanner

- [ ] 3.1 In `docker-sandbox/config.ts` (or a new `secrets.ts`), implement a scanner that walks `ctx.cwd` recursively, skipping `.git`, `node_modules`, `.venv`, `vendor`, `dist`, `build`, `target`, `.next`, and returns every path matching the effective pattern set, tagged as `"file" | "dir"` (using `lstat` so symlinks are matched by their own path, not resolved).
- [ ] 3.2 Cap or guard the walk (e.g. skip anything already excluded before recursing) so it stays fast on large repos; add a basic perf sanity test (large synthetic tree with vendor dirs) confirming vendor contents are never stat'd.
- [ ] 3.3 Unit-test: nested match under an allowed subdirectory, match inside a skipped vendor dir (not returned), directory match vs. file match tagging.

## 4. Docker mount mechanics

- [ ] 4.1 In `docker-sandbox/docker.ts`, add a `SecretMask` type (`{ container: string; kind: "file" | "dir" }`) and extend `runContainer` to accept `masks: SecretMask[]`.
- [ ] 4.2 For `kind: "dir"`, append `--mount type=tmpfs,destination=<container>,readonly` after the existing `-v` mount args.
- [ ] 4.3 For `kind: "file"`, ensure a single shared empty regular file exists on the host (create once under `globalPaths().dir`, e.g. `secret-mask-empty`, on `ensureDefaultDockerfile`-style first-run setup), then append `-v <emptyFile>:<container>:ro` after the existing mount args.
- [ ] 4.4 Confirm (via a manual or integration test against a real Docker daemon) that masks added after the base project `-v` mount correctly shadow the corresponding sub-path inside the container, for both a file and a directory.

## 5. Wire scanning + masking into launch/relaunch

- [ ] 5.1 In `docker-sandbox/index.ts`'s `resolveConfig`, call the scanner with the effective pattern set from `mergeConfig`, producing the `SecretMask[]` list, and include it in the returned config alongside `mounts`/`env`/`buildContexts`.
- [ ] 5.2 Pass the mask list through `launchContainer`/`relaunchContainer` into `runContainer`, after the mounts array (ordering guarantee per design.md).
- [ ] 5.3 Store the resolved mask list on `SandboxState` so `sandbox_view` can read it without re-scanning.

## 6. Visibility in sandbox_view

- [ ] 6.1 In the `sandbox_view` tool's `execute`, add a "Masked paths" section listing each mask's container path and kind (`file`/`dir`), or an explicit "(none)" when empty.
- [ ] 6.2 Update `sandbox_view`'s tool description / `promptGuidelines` if needed to mention that masked-path content is never included.

## 7. Docs

- [ ] 7.1 Update `docker-sandbox/README.md` to document default secret masking, the `secret_paths`/`allow_secret_paths` keys, and the mid-session-relaunch staleness caveat.
- [ ] 7.2 Update the root `README.md` capability summary if it enumerates config keys.

## 8. Verification

- [ ] 8.1 Manual end-to-end check: project with a root `.env`, a nested `packages/x/.env`, a `.ssh/` dir, and a `node_modules/pkg/.env` — confirm only the first three are masked and reading each masked path via `bash cat` returns empty content while the host files are untouched after session shutdown.
- [ ] 8.2 Manual check: `allow_secret_paths: [".env"]` in project `sandbox.yaml` un-masks the root `.env` after `sandbox_edit`/relaunch.
- [ ] 8.3 Manual check: `sandbox_view` lists the expected masked paths and kinds.
- [ ] 8.4 Manual check: writing to a masked file from inside the container fails with a permission error.
