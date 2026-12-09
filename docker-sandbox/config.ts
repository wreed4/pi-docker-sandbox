/**
 * Config discovery, default Dockerfile, and global/project merge.
 *
 * Global scope:  ~/.pi/agent/extensions/docker-sandbox/
 * Project scope: <cwd>/.pi/docker-sandbox/
 *
 * Each scope may contain `Dockerfile.sandbox` and `sandbox.yaml`.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve as resolvePath } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { BASE_IMAGE_TAG, type BuildContext, type Mount, type SecretMask } from "./docker.ts";
import { effectiveSecretPatterns } from "./secrets.ts";

export const CONFIG_SUBDIR = "docker-sandbox";
export const DOCKERFILE_NAME = "Dockerfile.sandbox";
export const YAML_NAME = "sandbox.yaml";

export interface ScopePaths {
	dir: string;
	dockerfile: string;
	yaml: string;
}

export interface SandboxYaml {
	/** Bind mounts, each "host:container[:ro|rw]". */
	mounts?: string[];
	/** Env entries: bare "NAME" (host passthrough) or "NAME=value" (literal). */
	env?: string[];
	/** Named Docker build contexts, each "name:path" (path is an absolute host directory). */
	build_contexts?: string[];
	/** Additional secret-like path patterns to mask, on top of the built-in default set. */
	secret_paths?: string[];
	/** Patterns exempted from masking, including built-in defaults. */
	allow_secret_paths?: string[];
	/**
	 * Skip the sandbox entirely for this project: the session runs as if
	 * `/sandbox:toggle` had already been switched off before launch. Plain
	 * scalar, project-overrides-global (see `mergeConfig`). Default `false`.
	 */
	disabled?: boolean;
	/**
	 * Launch and mount the project tree normally, but never run the
	 * secret-path scan (no masks are ever computed). Plain scalar,
	 * project-overrides-global (see `mergeConfig`). Default `false`.
	 */
	skip_secret_scan?: boolean;
	/**
	 * Wall-clock budget, in milliseconds, for the secret-path scan (see the
	 * `docker-sandbox-scan-budget` capability). Plain scalar,
	 * project-overrides-global (see `mergeConfig`). Must be a positive
	 * integer. Default `5000`.
	 */
	secret_scan_timeout_ms?: number;
}

export interface MergedConfig {
	mounts: Mount[];
	/** Fully resolved "NAME=value" strings ready for `docker run -e`. */
	env: string[];
	/** Named build contexts ready for `docker build --build-context`. */
	buildContexts: BuildContext[];
	/** Effective secret-path glob patterns: defaults + secret_paths, minus allow_secret_paths. */
	secretPatterns: string[];
	/** Effective `disabled`. Default `false`. See the `docker-sandbox-scan-budget` capability. */
	disabled: boolean;
	/** Effective `skip_secret_scan`. Default `false`. See the `docker-sandbox-scan-budget` capability. */
	skipSecretScan: boolean;
	/** Effective `secret_scan_timeout_ms`. Default `5000`. See the `docker-sandbox-scan-budget` capability. */
	secretScanTimeoutMs: number;
}

export interface ResolvedConfig extends MergedConfig {
	/** Secret-path masks resolved against the live project tree at scan time. */
	masks: SecretMask[];
}

/** The default base Dockerfile, shipped once and never overwritten. */
export const DEFAULT_DOCKERFILE = `# ============================================================================
# pi Docker Sandbox — base image
#
# This file is built lazily to the tag "pi-sandbox-base:latest" and used as
# the base for every sandbox container. You (or the agent) may edit this file
# to customize the sandbox environment.
#
# DO NOT TOUCH — required additions
# ----------------------------------------------------------------------------
# The FROM line and the package installation below are required for pi's
# built-in tools (bash/read/write/edit) to work inside the container. You may
# ADD to this image, but do not remove these lines.
FROM alpine

RUN apk add --no-cache \\
	bash \\
	coreutils \\
	file \\
	git \\
	ripgrep \\
	curl \\
	ca-certificates
# ----------------------------------------------------------------------------
# END DO NOT TOUCH
# ============================================================================

# Add your own customizations below this line.
`;

export function globalPaths(): ScopePaths {
	const dir = join(getAgentDir(), "extensions", CONFIG_SUBDIR);
	return { dir, dockerfile: join(dir, DOCKERFILE_NAME), yaml: join(dir, YAML_NAME) };
}

export function projectPaths(cwd: string): ScopePaths {
	const dir = join(cwd, CONFIG_DIR_NAME, CONFIG_SUBDIR);
	return { dir, dockerfile: join(dir, DOCKERFILE_NAME), yaml: join(dir, YAML_NAME) };
}

/**
 * Whether `target` (a mount's container-side path) is the project-scope or
 * global-scope docker-sandbox config directory for `cwd`, or a path nested
 * under either one. Used to drop any `sandbox.yaml` `mounts` entry that
 * would otherwise reopen write access to a config directory that is always
 * forced read-only — see the docker-sandbox-config capability's "Config
 * directories cannot be reopened for write via mounts" requirement. Plain
 * string comparison, matching the existing `m.container !== ctx.cwd` style
 * used for the cwd/worktree-git-dir special cases; callers are expected to
 * pass already-absolute paths, as `sandbox.yaml` mount specs and `cwd`
 * always are.
 */
export function isUnderProtectedConfigDir(target: string, cwd: string): boolean {
	for (const dir of [projectPaths(cwd).dir, globalPaths().dir]) {
		if (target === dir || target.startsWith(`${dir}/`)) return true;
	}
	return false;
}

interface MainWorktreeInfo {
	/** Main worktree's root directory (`dirname(gitDir)`). */
	root: string;
	/** The shared git common directory, per `git rev-parse --git-common-dir`. */
	gitDir: string;
}

/** Process-lifetime memo of `mainWorktreeInfo` results, keyed by `cwd`. */
const mainWorktreeInfoCache = new Map<string, MainWorktreeInfo | null>();

/**
 * If `cwd` is inside a *linked* git worktree (not the main worktree), return
 * the main worktree's root directory and shared git common directory.
 * Returns `null` when `cwd` is the main worktree, when `cwd` is not inside
 * any git repository, when `git` is not installed, or on any other git
 * error — all fail safe to "no fallback", so the extension works
 * identically to today outside a git repo.
 */
function mainWorktreeInfo(cwd: string): MainWorktreeInfo | null {
	const cached = mainWorktreeInfoCache.get(cwd);
	if (cached !== undefined) return cached;

	let result: MainWorktreeInfo | null = null;
	try {
		const run = (args: string[]) =>
			execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
		const gitDir = resolvePath(cwd, run(["rev-parse", "--git-dir"]));
		const commonDir = resolvePath(cwd, run(["rev-parse", "--git-common-dir"]));
		if (gitDir !== commonDir) {
			// Linked worktree: the common dir is `<main-worktree>/.git`.
			result = { root: dirname(commonDir), gitDir: commonDir };
		}
	} catch {
		// Not a git repo, git not installed, or any other git error: fail safe
		// to "no fallback" so behavior outside a git repo is unchanged.
		result = null;
	}

	mainWorktreeInfoCache.set(cwd, result);
	return result;
}

/**
 * If `cwd` is inside a *linked* git worktree (not the main worktree), return
 * the main worktree's root directory. See `mainWorktreeInfo` for the
 * fail-safe semantics.
 */
export function mainWorktreeRoot(cwd: string): string | null {
	return mainWorktreeInfo(cwd)?.root ?? null;
}

/**
 * If `cwd` is inside a *linked* git worktree (not the main worktree), return
 * the main worktree's shared git common directory (`git rev-parse
 * --git-common-dir`, resolved to an absolute path) — the directory a linked
 * worktree's `.git` file and `commondir` ultimately point at. Used to mount
 * that directory into the sandbox so git write operations work from a
 * linked worktree. See `mainWorktreeInfo` for the fail-safe semantics.
 */
export function mainWorktreeGitDir(cwd: string): string | null {
	return mainWorktreeInfo(cwd)?.gitDir ?? null;
}

/**
 * Resolve the effective path for one project-scope config file, applying the
 * linked-worktree read fallback: the local file always wins when it exists;
 * otherwise, when `cwd` is a linked worktree and the main worktree has the
 * file, its path is returned with `source: "main-worktree"`. Never used for
 * writes — `sandbox_edit` always writes the local `projectPaths(cwd)` path.
 */
export function resolveProjectFile(
	cwd: string,
	kind: "dockerfile" | "yaml",
): { path: string; source: "local" | "main-worktree" } {
	const local = projectPaths(cwd);
	const localPath = kind === "dockerfile" ? local.dockerfile : local.yaml;
	if (existsSync(localPath)) return { path: localPath, source: "local" };

	const mainRoot = mainWorktreeRoot(cwd);
	if (mainRoot) {
		const main = projectPaths(mainRoot);
		const mainPath = kind === "dockerfile" ? main.dockerfile : main.yaml;
		if (existsSync(mainPath)) return { path: mainPath, source: "main-worktree" };
	}

	return { path: localPath, source: "local" };
}

/**
 * Ensure the default global Dockerfile exists. Never overwrites an existing
 * file, so upgrades cannot clobber user/agent edits.
 */
export function ensureDefaultDockerfile(): void {
	const { dir, dockerfile } = globalPaths();
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
	if (!existsSync(dockerfile)) {
		writeFileSync(dockerfile, DEFAULT_DOCKERFILE, "utf-8");
	}
}

/**
 * Ensure the project-scope docker-sandbox config directory exists on the
 * host, owned by the invoking host user. Called before the container
 * launches so the unconditional read-only self-mount of this directory (see
 * the docker-sandbox-runtime capability's "Config directories are
 * read-only inside the container" requirement) never causes Docker to
 * auto-create it — which would make it root-owned on a typical rootful
 * Docker install and later block `sandbox_edit`'s own host-side
 * `mkdirSync`/`writeFileSync`. Never overwrites or touches an existing
 * directory's contents.
 */
export function ensureProjectConfigDir(cwd: string): void {
	const { dir } = projectPaths(cwd);
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Parse a sandbox.yaml file, tolerating a missing file. */
export function parseSandboxYaml(path: string): SandboxYaml {
	if (!existsSync(path)) return {};
	try {
		const parsed = parseYaml(readFileSync(path, "utf-8")) as SandboxYaml | null;
		return parsed ?? {};
	} catch (e) {
		console.error(`Warning: could not parse ${path}: ${e}`);
		return {};
	}
}

/** Parse a single "host:container[:mode]" mount spec into a Mount. */
function parseMountSpec(spec: string): Mount | null {
	const parts = spec.split(":");
	if (parts.length < 2) return null;
	let mode: "ro" | "rw" = "rw";
	let host: string;
	let container: string;
	if (parts.length >= 3 && (parts[parts.length - 1] === "ro" || parts[parts.length - 1] === "rw")) {
		mode = parts.pop() as "ro" | "rw";
	}
	// Re-join in case container path contained a colon (unlikely on unix).
	host = parts[0];
	container = parts.slice(1).join(":");
	if (!host || !container) return null;
	return { host, container, mode };
}

/** Parse a single "name:path" build-context spec, without validation. */
function parseBuildContextSpec(spec: string): BuildContext | null {
	const idx = spec.indexOf(":");
	if (idx <= 0) return null;
	const name = spec.slice(0, idx).trim();
	const path = spec.slice(idx + 1).trim();
	if (!name || !path) return null;
	return { name, path };
}

/**
 * Resolve and validate one scope's `build_contexts` entries. Throws a clear,
 * scope-labeled error (rather than silently dropping the entry or forwarding
 * it unvalidated to `docker build`) when an entry is malformed, its path is
 * not absolute, or its path does not exist as a directory.
 */
export function resolveBuildContexts(yaml: SandboxYaml, scope: "global" | "project"): BuildContext[] {
	const out: BuildContext[] = [];
	for (const spec of yaml.build_contexts ?? []) {
		const parsed = parseBuildContextSpec(spec);
		if (!parsed) {
			throw new Error(`Invalid ${scope} build_contexts entry "${spec}": expected "name:path".`);
		}
		const { name, path } = parsed;
		if (!isAbsolute(path)) {
			throw new Error(`Invalid ${scope} build_contexts entry "${name}:${path}": path must be an absolute host path.`);
		}
		if (!existsSync(path) || !statSync(path).isDirectory()) {
			throw new Error(`Invalid ${scope} build_contexts entry "${name}:${path}": path does not exist or is not a directory.`);
		}
		out.push({ name, path });
	}
	return out;
}

/**
 * Validate the three scan-budget scalar keys on one scope's parsed yaml.
 * Throws a clear, scope-labeled error (matching `resolveBuildContexts`'s
 * existing error style) rather than silently ignoring or coercing an invalid
 * value. See the `docker-sandbox-config` capability's "Sandbox disable and
 * scan-budget schema" requirement.
 */
export function validateScanBudgetKeys(yaml: SandboxYaml, scope: "global" | "project"): void {
	if (yaml.disabled !== undefined && typeof yaml.disabled !== "boolean") {
		throw new Error(`Invalid ${scope} disabled value "${yaml.disabled}": must be a boolean.`);
	}
	if (yaml.skip_secret_scan !== undefined && typeof yaml.skip_secret_scan !== "boolean") {
		throw new Error(`Invalid ${scope} skip_secret_scan value "${yaml.skip_secret_scan}": must be a boolean.`);
	}
	if (yaml.secret_scan_timeout_ms !== undefined) {
		const v = yaml.secret_scan_timeout_ms;
		if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) {
			throw new Error(`Invalid ${scope} secret_scan_timeout_ms value "${v}": must be a positive integer.`);
		}
	}
}

/** Wall-clock limit for a host-side `$(command)` env entry. */
const ENV_COMMAND_TIMEOUT_MS = 10_000;

/**
 * Run an env-entry command on the host via `sh -c` and return its stdout with
 * trailing newlines stripped (like shell command substitution). Throws on
 * non-zero exit, timeout, or spawn failure so a broken credential command
 * fails the launch visibly instead of silently dropping the variable.
 */
function runEnvCommand(name: string, command: string): string {
	try {
		const out = execFileSync("sh", ["-c", command], {
			encoding: "utf8",
			timeout: ENV_COMMAND_TIMEOUT_MS,
			stdio: ["ignore", "pipe", "pipe"],
		});
		return out.replace(/\n+$/, "");
	} catch (err) {
		const e = err as { message?: string; stderr?: string | Buffer };
		const stderr = e.stderr ? String(e.stderr).trim() : "";
		throw new Error(`env ${name}: command \`${command}\` failed: ${stderr || e.message || "unknown error"}`);
	}
}

/**
 * Resolve one env entry into a "NAME=value" literal. Forms:
 * - `NAME`            host passthrough (skipped if unset on the host)
 * - `NAME=value`      literal, used verbatim
 * - `NAME=$(command)` value is the stdout of `command`, run on the host via
 *                     `sh -c` at launch (the whole value must be one `$(...)`)
 */
function resolveEnvEntry(entry: string): string | null {
	const eq = entry.indexOf("=");
	if (eq >= 0) {
		const name = entry.slice(0, eq);
		const value = entry.slice(eq + 1);
		if (value.startsWith("$(") && value.endsWith(")")) {
			return `${name}=${runEnvCommand(name, value.slice(2, -1))}`;
		}
		// Literal NAME=value, used verbatim.
		return entry;
	}
	// Passthrough: read the real host value.
	const val = process.env[entry];
	if (val === undefined) return null;
	return `${entry}=${val}`;
}

/**
 * Environment variables passed through from the host by default (env var only;
 * no directories are mounted). `HOME` is included so `~`/`$HOME` resolve inside
 * the container. Explicit `sandbox.yaml` `env` entries override these.
 */
export const DEFAULT_ENV_PASSTHROUGH = ["HOME"];

/**
 * Deep-merge global and project sandbox config with project precedence.
 * Mounts merge by container target; env merges by variable name; build
 * contexts merge by name. `secret_paths`/`allow_secret_paths` merge
 * additively (deduplicated union across scopes) instead — see the
 * `docker-sandbox-config` capability's "Secret path list merge is additive,
 * not keyed" requirement.
 */
export function mergeConfig(global: SandboxYaml, project: SandboxYaml): MergedConfig {
	validateScanBudgetKeys(global, "global");
	validateScanBudgetKeys(project, "project");

	// Mounts keyed by container target for conflict resolution.
	const mountsByTarget = new Map<string, Mount>();
	for (const spec of global.mounts ?? []) {
		const m = parseMountSpec(spec);
		if (m) mountsByTarget.set(m.container, m);
	}
	for (const spec of project.mounts ?? []) {
		const m = parseMountSpec(spec);
		if (m) mountsByTarget.set(m.container, m); // project overrides
	}

	// Env keyed by variable name for conflict resolution.
	const envByName = new Map<string, string>();
	const addEnv = (entries: string[] | undefined) => {
		for (const entry of entries ?? []) {
			const resolved = resolveEnvEntry(entry);
			if (resolved === null) continue;
			const name = resolved.slice(0, resolved.indexOf("="));
			envByName.set(name, resolved);
		}
	};
	// Defaults first (lowest precedence), then global, then project.
	addEnv(DEFAULT_ENV_PASSTHROUGH);
	addEnv(global.env);
	addEnv(project.env); // project overrides

	// Build contexts keyed by name for conflict resolution.
	const buildContextsByName = new Map<string, BuildContext>();
	for (const c of resolveBuildContexts(global, "global")) buildContextsByName.set(c.name, c);
	for (const c of resolveBuildContexts(project, "project")) buildContextsByName.set(c.name, c); // project overrides

	// Secret path patterns: deduplicated union across scopes (not keyed
	// override) — a global pattern and a project pattern both apply. The only
	// way to remove a pattern's effect (including a built-in default) is to
	// list it in allow_secret_paths, itself unioned the same way.
	const secretPathsUnion = [...new Set([...(global.secret_paths ?? []), ...(project.secret_paths ?? [])])];
	const allowSecretPathsUnion = [
		...new Set([...(global.allow_secret_paths ?? []), ...(project.allow_secret_paths ?? [])]),
	];
	const secretPatterns = effectiveSecretPatterns(secretPathsUnion, allowSecretPathsUnion);

	// disabled/skip_secret_scan/secret_scan_timeout_ms: plain scalars, project
	// wins outright when both scopes set one, matching the mounts/env conflict
	// rule rather than secret_paths' additive-union merge. `??` falls through
	// only on null/undefined, so an explicit `false` at project scope correctly
	// overrides a global `true` instead of being treated as "unset".
	const disabled = project.disabled ?? global.disabled ?? false;
	const skipSecretScan = project.skip_secret_scan ?? global.skip_secret_scan ?? false;
	const secretScanTimeoutMs = project.secret_scan_timeout_ms ?? global.secret_scan_timeout_ms ?? 5000;

	return {
		mounts: [...mountsByTarget.values()],
		env: [...envByName.values()],
		buildContexts: [...buildContextsByName.values()],
		secretPatterns,
		disabled,
		skipSecretScan,
		secretScanTimeoutMs,
	};
}

/**
 * Patch exactly one of the two persistable scan-budget keys into the
 * *project*-scope `sandbox.yaml` on disk, preserving every other key
 * untouched. Used by the truncated-scan "always in this directory" choices
 * (see the `docker-sandbox-scan-budget` capability's "Persisted choices
 * write to project-scope config" requirement). Deliberately narrower than
 * `sandbox_edit`'s "content is the full file" contract: this write path is
 * extension-initiated in direct response to one menu selection, not an
 * agent-submitted full-file replace, so a full-file overwrite would risk
 * silently dropping unrelated keys the agent never saw. Always targets
 * project scope, never global.
 */
export function patchProjectSandboxYaml(
	cwd: string,
	key: "disabled" | "skip_secret_scan",
	value: boolean,
): void {
	const paths = projectPaths(cwd);
	const current = parseSandboxYaml(paths.yaml);
	const updated: SandboxYaml = { ...current, [key]: value };
	if (!existsSync(paths.dir)) mkdirSync(paths.dir, { recursive: true });
	writeFileSync(paths.yaml, stringifyYaml(updated), "utf-8");
}

export const SECRET_MASK_EMPTY_FILE_NAME = "secret-mask-empty";

/**
 * Ensure the shared, empty, read-only placeholder file used to mask
 * secret-like files exists under the global config dir, and return its path.
 * One file is reused for every file-kind mask across every project; it is
 * never written to after creation, so it is always empty by construction.
 */
export function ensureSecretMaskEmptyFile(): string {
	const { dir } = globalPaths();
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
	const path = join(dir, SECRET_MASK_EMPTY_FILE_NAME);
	if (!existsSync(path)) writeFileSync(path, "", "utf-8");
	return path;
}

/**
 * Validate that a project Dockerfile builds from the base image.
 * Returns null if valid, otherwise an error message.
 */
export function validateProjectDockerfile(contents: string): string | null {
	// Find the first non-comment, non-blank line; it must be a FROM pi-sandbox-base.
	const lines = contents.split(/\r?\n/);
	for (const raw of lines) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const m = /^FROM\s+(\S+)/i.exec(line);
		if (!m) {
			return `Project ${DOCKERFILE_NAME} must begin with a FROM instruction using ${BASE_IMAGE_TAG}.`;
		}
		const image = m[1];
		if (image !== "pi-sandbox-base" && image !== BASE_IMAGE_TAG) {
			return `Project ${DOCKERFILE_NAME} must use \`FROM pi-sandbox-base\` (found \`FROM ${image}\`).`;
		}
		return null; // valid
	}
	return `Project ${DOCKERFILE_NAME} is empty or has no FROM instruction.`;
}
