## Context

`buildImage()` in `docker.ts` currently runs `docker build -f <dockerfile> -t <tag> <contextDir>` with a single positional context directory: `gp.dir` for the global build, `pp.dir` for the project build (see `config.ts::globalPaths()`/`projectPaths()`). A `Dockerfile.sandbox` can only `COPY` files from that one directory tree.

The motivating case is a local-only CLI tool (source repo elsewhere on the host, with real Python/Node deps) that a project's sandbox image needs to `pip install`/`uv tool install` from source at build time. Runtime bind mounts (`sandbox.yaml` `mounts:`) don't help because `RUN`/`COPY` execute at build time, before any `docker run -v` mount exists. Vendoring/symlinking into the context dir is stale-prone or actively rejected by BuildKit for paths outside the context root.

Docker's named additional build contexts (`--build-context <name>=<path>`, BuildKit, Docker ≥ 23 / buildx ≥ 0.8, default builder on any current Docker install) let a Dockerfile reference an arbitrary host directory via `COPY --from=<name> ...` without changing the primary context directory. This is the standard fix for exactly this class of problem.

## Goals / Non-Goals

**Goals:**
- Let `sandbox.yaml` declare named build contexts pointing at arbitrary host directories.
- Wire those through to `docker build --build-context name=path` for both the global and project image builds, with the project build seeing the merged global+project set (mirroring the existing `mounts`/`env` merge and build-layering behavior).
- Make the new key visible in `sandbox_view`'s output, consistent with how `mounts`/`env` are already surfaced.
- Zero behavior change when `build_contexts` is absent (regression safety).

**Non-Goals:**
- No new approval/trust mechanism — `sandbox.yaml` is already gated by `sandbox_edit`'s mandatory approval and headless hard-decline.
- No opinion on the exact install invocation inside a Dockerfile (`uv tool install` vs `pip install .` vs wheel build) — that's a per-project Dockerfile authoring detail, not part of this extension's surface.
- No support for build-context specs other than a local host directory (e.g. no git-URL or image-ref build contexts, even though `--build-context` supports those upstream) — out of scope for this change; can be revisited later if needed.

## Decisions

**1. Schema shape: reuse the `"name:path"` string-list style used by `mounts`.**
`build_contexts: ["hermes:/home/wreed/Documents/pi-ext-hermes"]`. Alternative considered: a map (`{hermes: /path}`) — rejected to keep the on-disk shape consistent with `mounts`' `host:container[:mode]` strings, which is the existing convention users/agents already read in this file, and to reuse the same parse-a-colon-separated-spec pattern already established for mounts.

**2. Parsing: a `parseBuildContextSpec` sibling to `parseMountSpec`.**
Split on the first `:`; unlike mounts there is no trailing `:ro|rw` mode suffix to strip, and the path may legitimately contain colons only on non-unix hosts (not a concern here). Validate: the path must be absolute (`path.isAbsolute`) and must exist as a directory (`existsSync` + `statSync().isDirectory()`), mirroring the spirit of existing mount handling (mounts are not currently validated for existence either — see Risks — so this is new, stricter validation introduced specifically for build contexts because a missing/wrong path here fails the *build*, not just a `docker run`, and should fail fast with a clear message rather than surfacing docker's own error text).

**3. Merge: deep-merge by `name`, project wins — identical rule to `mounts` (by container target) and `env` (by variable name).**
Implemented as a `Map<string, {name, path}>` populated global-first then project-second, same pattern as `mountsByTarget`/`envByName` in `mergeConfig`.

**4. Scoping: global build gets global-only contexts; project build gets merged global+project contexts.**
This matches the existing asymmetry already present in `index.ts`: the global `buildImage(gp.dockerfile, BASE_IMAGE_TAG, gp.dir)` call happens in `ensureBaseImage`, before any project config is loaded (there is no project yet, by construction — the global base image is meant to be usable standalone). The project `buildImage(pp.dockerfile, tag, pp.dir)` call in `selectAndBuildImage` happens after `resolveConfig` has produced the merged config, so it naturally receives the merged set. Concretely: `mergeConfig` gains a return field `buildContexts: {name, path}[]` computed from global+project; `ensureBaseImage` additionally computes a global-only list (parse `global.build_contexts` alone, no merge) to pass to its `buildImage` call.

**5. `docker.ts::buildImage()` signature: additive 4th parameter, not a breaking change to call sites that omit it.**
```ts
export function buildImage(
  dockerfilePath: string,
  tag: string,
  contextDir: string,
  contexts: { name: string; path: string }[] = [],
  onData?: (chunk: Buffer) => void,
): Promise<void>
```
Placing `contexts` before `onData` (rather than after) keeps it adjacent to the other "what to build" parameters and out of the way of the existing streaming-callback tail position used in tests/call sites; `onData` remains optional and last. All existing call sites are updated to pass `[]` or the resolved list explicitly — there are only two call sites (`ensureBaseImage`, `selectAndBuildImage`'s project branch), both in `index.ts`, so this is a small, fully-auditable change.

**6. Flag placement: one `--build-context name=path` per entry, inserted before the positional `contextDir`.**
Order of flags relative to the positional arg does not matter to the Docker CLI, but keeping all flags before the trailing positional keeps `buildImage`'s arg-building code readable and consistent with how `-f`/`-t` are already emitted.

## Risks / Trade-offs

- **[Risk] New, stricter path validation for `build_contexts` vs. today's unvalidated `mounts` paths** → could feel inconsistent. **Mitigation**: documented explicitly in this design (Decision 2) as intentional: a bad mount path merely produces an empty/failed bind at `docker run` (well-known Docker behavior, visible immediately), whereas a bad build-context path would otherwise surface as an opaque `docker build` failure deep in the build log. Failing fast in `mergeConfig`/parse time with a clear extension-level error is strictly better UX and doesn't regress any existing behavior since `mounts` validation is unchanged.
- **[Risk] Docker/buildx version too old** (pre-23 / pre-buildx-0.8, or legacy non-BuildKit builder) → `--build-context` is rejected by the CLI with an unrecognized-flag error, surfaced as a normal build failure. **Mitigation**: README documents the version requirement explicitly next to the new key; no runtime feature-detection is added (out of scope — `dockerAvailable()` already only checks daemon reachability, not BuildKit feature support).
- **[Risk] Silent host filesystem exposure** — a build context is host directory access, same trust class as a mount. **Mitigation**: `sandbox.yaml` is already only mutable via `sandbox_edit`'s mandatory interactive approval (hard-declined headless); `sandbox_view` is extended to list `build_contexts` in the same runtime-state section as `Mounts:`, so it's never a silent surface.
- **[Trade-off] Global-only vs. merged contexts for the base build** — mirrors an existing asymmetry (global build never sees project config at all, for any of mounts/env/build_contexts) rather than introducing new inconsistency; documented as a caveat in the proposal so it isn't mistaken for an oversight.

## Migration Plan

No migration needed. `build_contexts` is a new optional key; absence means an empty `contexts` list is passed to `buildImage`, producing the exact same `docker build` invocation as before this change (regression-checked in tasks).

## Open Questions

None — the exact package-install invocation inside a consuming Dockerfile (`uv tool install` vs `pip install .`) is explicitly left to the Dockerfile author per the proposal, not a question this design needs to answer.
