## 1. Config: types, parsing, validation

- [x] 1.1 Add `build_contexts?: string[]` to the `SandboxYaml` interface in `config.ts`
- [x] 1.2 Add a `BuildContext { name: string; path: string }` type (in `config.ts` or `docker.ts`, matching where `Mount` lives) and a `buildContexts: BuildContext[]` field to `ResolvedConfig`
- [x] 1.3 Implement `parseBuildContextSpec(spec: string)`: split on first `:` into `name`/`path`; return `null` on malformed input (no `:`, empty name, or empty path)
- [x] 1.4 Validate each parsed entry's `path`: must be absolute (`path.isAbsolute`) and must exist as a directory (`existsSync` + `statSync().isDirectory()`); throw/report a clear error identifying the offending `name:path` entry and scope (global/project) rather than silently dropping it
- [x] 1.5 Extend `mergeConfig(global, project)` to build a `Map<string, BuildContext>` keyed by `name`, global entries first then project entries (project overrides), mirroring `mountsByTarget`/`envByName`; expose as `buildContexts` on the returned `ResolvedConfig`
- [x] 1.6 Add a helper (e.g. `resolveBuildContexts(yaml: SandboxYaml, scope): BuildContext[]`) usable both for the global-only list and as a merge input, so `index.ts` can get a global-only set without duplicating parse/validate logic

## 2. docker.ts: build-context flags

- [x] 2.1 Extend `buildImage()` with a `contexts: { name: string; path: string }[] = []` parameter, positioned after `contextDir` and before the existing `onData` callback
- [x] 2.2 Build the `args` array as `["build", "-f", dockerfilePath, "-t", tag]`, then push `"--build-context", "${c.name}=${c.path}"` for each entry, then push `contextDir` last
- [x] 2.3 Confirm no behavior change when `contexts` is empty (no flags added) — matches today's exact invocation

## 3. index.ts: wire resolved contexts into builds

- [x] 3.1 In `resolveConfig()`, include `buildContexts` from `mergeConfig`'s result in the returned config alongside `mounts`/`env`
- [x] 3.2 In `ensureBaseImage()`, compute the global-only `build_contexts` (parse global `sandbox.yaml` alone, no project merge) and pass it as the `contexts` arg to the global `buildImage(gp.dockerfile, BASE_IMAGE_TAG, gp.dir, contexts)` call
- [x] 3.3 In `selectAndBuildImage()`'s project branch, pass the merged `build_contexts` (from `resolveConfig`'s result, threaded through the existing `projectTrusted`/config plumbing) as the `contexts` arg to the project `buildImage(pp.dockerfile, tag, pp.dir, contexts)` call
- [x] 3.4 Store the resolved `buildContexts` on `SandboxState.config` so `sandbox_view` can read it later

## 4. sandbox_view + README

- [x] 4.1 Add a `Build contexts:` section to `sandbox_view`'s runtime-state text, listing each entry as `  <name> -> <path>` (mirroring the existing `Mounts:` line format), or an explicit "(none)" when empty
- [x] 4.2 Update the `sandbox_view` tool `description` if needed to mention build contexts among the reported runtime state (align wording with `docker-sandbox-tools` spec delta)
- [x] 4.3 Add a `build_contexts:` example block to the `### sandbox.yaml` section of `README.md`, placed immediately after the `mounts:` example, showing the `hermes:/absolute/host/path` shape and the corresponding `COPY --from=hermes . /opt/hermes` Dockerfile usage
- [x] 4.4 Document the Docker/BuildKit version requirement (Docker ≥ 23 / buildx ≥ 0.8) next to the new key in `README.md`
- [x] 4.5 Update the merge-semantics paragraph in `README.md` (the one describing mounts/env deep-merge) to also mention `build_contexts` merges by name with project precedence

## 5. Tool-facing schema discoverability

- [x] 5.1 Update `sandbox_edit`'s `file` parameter description to state the `mounts`/`env`/`build_contexts` string syntax inline (not just key names), so the schema is derivable from the tool call schema alone
- [x] 5.2 Update `sandbox_edit`'s top-level description to clarify `content` replaces the whole file (read-then-edit-in-place, don't drop existing keys)
- [x] 5.3 Add a `sandbox_view` prompt guideline stating the same `mounts`/`env`/`build_contexts` syntax, so it's present in the system prompt even before any tool call
- [x] 5.4 Smoke-test that the updated tool text renders correctly and the extension still runs end-to-end (no regression in registration or execution)

## 6. Verification

- [x] 6.1 Regression: a project/global `sandbox.yaml` with no `build_contexts` key builds identically to before (no `--build-context` flags in the invocation)
- [x] 6.2 Positive: a project `sandbox.yaml` with a `build_contexts` entry builds successfully and a `COPY --from=<name>` in the project Dockerfile resolves to the declared host path's contents
- [x] 6.3 Merge: a global `build_contexts` entry and a project `build_contexts` entry with the same `name` but different `path` — project image build uses the project's path
- [x] 6.4 Validation: a `build_contexts` entry with a relative or non-existent path produces a clear extension-level error, not a raw `docker build` failure
- [x] 6.5 `sandbox_view` output shows the `Build contexts:` section with correct name/path pairs, and shows an explicit empty state when none are declared
- [x] 6.6 Confirm the global base image build never includes `--build-context` flags derived from project `sandbox.yaml`, even when a trusted project declares `build_contexts`
