## 1. Project scaffolding

- [x] 1.1 Create extension package directory with `package.json` (type module, `pi.extensions` = `["./index.ts"]`) and a `yaml` dependency
- [x] 1.2 Run `npm install` and verify `yaml` resolves from `node_modules/`
- [x] 1.3 Add a `README.md` documenting install (copy to `~/.pi/agent/extensions/`), Docker requirement, and config file locations
- [x] 1.4 Create `index.ts` entry exporting the default extension factory skeleton

## 2. Docker CLI helpers

- [x] 2.1 Implement `dockerAvailable()` (checks `docker` binary + `docker info` daemon) with a clear error message when unavailable
- [x] 2.2 Implement `buildImage(dockerfilePath, tag, contextDir)` shelling out to `docker build`
- [x] 2.3 Implement `imageExists(tag)` via `docker image inspect`
- [x] 2.4 Implement `runContainer(name, image, mounts, env, workdir, cwdMount)` via `docker run -d` with same-path cwd bind mount
- [x] 2.5 Implement `execInContainer(name, command, cwd, {onData, signal, timeout})` via `docker exec` with stream, timeout, and abort handling
- [x] 2.6 Implement `removeContainer(name)` via `docker rm -f`
- [x] 2.7 Implement slug + short-hash helpers for image/container naming (`pi-sandbox-<slug>-<shorthash>`, container `-<sessionshort>`)

## 3. Config discovery and merge

- [x] 3.1 Define global (`~/.pi/agent/extensions/docker-sandbox/`) and project (`<cwd>/.pi/docker-sandbox/`) path resolution using `getAgentDir()` and `CONFIG_DIR_NAME`
- [x] 3.2 Ship default global `Dockerfile.sandbox` on first run (Alpine + bash/coreutils/git/ripgrep/curl/ca-certificates in a DO NOT TOUCH comment block); never overwrite if present
- [x] 3.3 Parse `sandbox.yaml` (`mounts`, `env`) for each scope, tolerating missing files
- [x] 3.4 Implement deep-merge of global/project config with project precedence on conflicts (mounts by target, env by key)
- [x] 3.5 Resolve env: passthrough names read real host values; literal `NAME=value` used verbatim
- [x] 3.6 Only honor project-local config when `ctx.isProjectTrusted()` is true
- [x] 3.7 Validate project `Dockerfile.sandbox` uses `FROM pi-sandbox-base`; clear error otherwise

## 4. Image + container lifecycle

- [x] 4.1 Lazily build `pi-sandbox-base:latest` from the global Dockerfile when missing
- [x] 4.2 Lazily build per-project image when a project Dockerfile exists; otherwise use base directly
- [x] 4.3 On `session_start`, check Docker, resolve config, build/select image, and launch the long-lived container
- [x] 4.4 On `session_shutdown`, remove the container
- [x] 4.5 Implement `relaunchContainer()` (stop+remove+run with current config) and `rebuildAndRelaunch(scope)` helpers
- [x] 4.6 Set a status indicator and notify on ready/error states

## 5. Tool redirection into container

- [x] 5.1 Implement container-backed `ReadOperations` (`readFile`=cat, `access`=test, `detectImageMimeType`=file) preserving image attachments
- [x] 5.2 Implement container-backed `WriteOperations` (`writeFile` via base64 + tee, `mkdir -p`)
- [x] 5.3 Implement container-backed `EditOperations` reusing read+write ops
- [x] 5.4 Implement container-backed `BashOperations` (`exec` via `execInContainer`)
- [x] 5.5 Override built-in `read`/`write`/`edit`/`bash` tools to use container operations when the container is ready
- [x] 5.6 Handle `user_bash` to route `!`/`!!` commands through the container
- [x] 5.7 On `before_agent_start`, annotate the cwd line to indicate execution inside the Docker sandbox

## 6. Host-side approval-gated tools

- [x] 6.1 Implement a shared approval helper: mandatory `ctx.ui.confirm()` (no timeout) in interactive mode; hard-decline with helpful error when `ctx.hasUI` is false
- [x] 6.2 Register read tools for global/project `Dockerfile.sandbox` and `sandbox.yaml` (no approval)
- [x] 6.3 Register edit tools for global/project `Dockerfile.sandbox` (approval → rebuild + relaunch)
- [x] 6.4 Register edit tools for global/project `sandbox.yaml` (approval → relaunch only)
- [x] 6.5 Register `rebuild_base` and `rebuild_project` tools (approval → rebuild + relaunch)
- [x] 6.6 Add `promptSnippet`/`promptGuidelines` so the model knows these tools exist and their approval/headless semantics

## 7. Verification

- [x] 7.1 Manual test: base image builds lazily; bash/read/write/edit run in container; state persists across calls
- [x] 7.2 Manual test: project Dockerfile `FROM pi-sandbox-base` builds and is used; invalid FROM errors clearly
- [x] 7.3 Manual test: mounts + env from merged config appear in container; project overrides global on conflict
- [x] 7.4 Manual test: reading an image file returns a model-visible attachment
- [x] 7.5 Manual test: mutating tools prompt for approval; headless mode declines with error
- [x] 7.6 Manual test: editing Dockerfile rebuilds+relaunches; editing yaml relaunches only; container removed on shutdown
