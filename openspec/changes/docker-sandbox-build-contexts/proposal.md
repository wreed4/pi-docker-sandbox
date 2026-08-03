## Why

`docker-sandbox` image builds are hardcoded to a single build context: the directory holding the `Dockerfile.sandbox` being built. A `Dockerfile.sandbox` can therefore only `COPY` files that live inside that one directory, which breaks down for a local-only tool with real dependencies whose source lives elsewhere on the host (e.g. a sibling repo under active development, not published to any registry). Runtime bind mounts don't help — mounts only attach at `docker run` time, after any `RUN`/`COPY` build step has already executed. Vendoring/symlinking the source into the context dir goes stale immediately or is unreliably rejected by BuildKit. Docker's named additional build contexts (`docker build --build-context <name>=<host-path>`) solve this cleanly and are stable on any modern Docker install.

## What Changes

- New optional `build_contexts` top-level key in `sandbox.yaml`, sibling to `mounts`/`env`, using the same `name:path` string shape (mirrors `mounts`' `host:container[:ro|rw]` shape).
- `path` is validated as an absolute host path that exists and is a directory, mirroring existing mount host-path handling.
- Global and project `build_contexts` deep-merge by `name`, project wins on conflict — exactly like `mounts`/`env`.
- The global Dockerfile build continues to run with the global-only config (no project config exists yet at that point). The project Dockerfile build receives the merged global+project `build_contexts` set.
- `buildImage()` in `docker.ts` gains a `contexts` parameter and emits one `--build-context name=path` flag per entry before the positional context dir. No entries means no flags — byte-identical build behavior to today.
- `sandbox_view` output gains a `Build contexts:` section alongside `Mounts:`/`Env (names):` so this new host-filesystem exposure is visible, not silent.
- `README.md` documents the new key right after `mounts:`, including the `COPY --from=<name>` usage pattern and the Docker/BuildKit version caveat.
- `sandbox_edit`'s `file` parameter description and `sandbox_view`'s prompt guidelines are extended to state the actual `mounts`/`env`/`build_contexts` string syntax inline, so an agent can construct a correct yaml entry for any of these keys from the tool schema alone, without needing to read `README.md` or reverse-engineer the format from an existing file (discovered via live agent testing: the agent had no way to learn the `build_contexts` syntax at all, since only README.md documented it).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `docker-sandbox-config`: `sandbox.yaml` schema gains `build_contexts`, with its own validation and deep-merge-by-name rule (project overrides global).
- `docker-sandbox-runtime`: image builds (global and project) pass named build contexts to `docker build`, with the global build always using the global-only set and the project build using the merged set.
- `docker-sandbox-tools`: `sandbox_view` reports declared build contexts as part of runtime state.

## Impact

- `docker-sandbox/config.ts`: `SandboxYaml`/`ResolvedConfig` types, a `parseBuildContextSpec` helper, host-path validation, and `mergeConfig` extension.
- `docker-sandbox/docker.ts`: `buildImage()` signature change (additive `contexts` param) and `--build-context` flag construction.
- `docker-sandbox/index.ts`: thread resolved build contexts into `ensureBaseImage`/`selectAndBuildImage`'s `buildImage()` calls; extend `sandbox_view`'s runtime state text and prompt guidelines, and `sandbox_edit`'s tool/parameter descriptions, with the yaml schema syntax.
- `docker-sandbox/README.md`: new `build_contexts` documentation section.
- No new dependencies. No change to `mounts`/`env` behavior; existing configs without `build_contexts` build identically to today.
