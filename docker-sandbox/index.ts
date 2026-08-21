/**
 * Docker Sandbox Extension
 *
 * Redirects pi's built-in read/write/edit/bash tools (and user `!` bash) into
 * a long-lived per-session Docker container via `docker exec`. Provides a
 * two-layer image model (global base + optional project image), a single
 * `sandbox.yaml` per scope for mounts/env, and host-side approval-gated tools
 * for evolving the sandbox.
 *
 * See README.md for install and configuration details.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	createBashTool,
	createEditTool,
	createReadTool,
	createWriteTool,
	generateDiffString,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	ensureDefaultDockerfile,
	ensureSecretMaskEmptyFile,
	globalPaths,
	mainWorktreeGitDir,
	mergeConfig,
	parseSandboxYaml,
	projectPaths,
	resolveBuildContexts,
	resolveProjectFile,
	type ResolvedConfig,
	validateProjectDockerfile,
} from "./config.ts";
import {
	BASE_IMAGE_TAG,
	buildImage,
	type BuildContext,
	containerName,
	dockerAvailable,
	imageExists,
	type Mount,
	projectImageTag,
	removeContainer,
	runContainer,
} from "./docker.ts";
import { scanSecretPaths } from "./secrets.ts";
import {
	createContainerBashOps,
	createContainerEditOps,
	createContainerReadOps,
	createContainerWriteOps,
} from "./operations.ts";

interface SandboxState {
	container: string | null;
	image: string;
	config: ResolvedConfig;
	projectTrusted: boolean;
	/** `uid:gid` mapping for docker `--user`, or undefined on non-POSIX hosts. */
	user?: string;
}

/**
 * Resolve the host user's `uid:gid` for docker `--user` mapping so files written
 * to bind mounts keep host ownership and the container does not run as root.
 * Returns undefined on platforms without POSIX uid/gid (e.g. Windows).
 */
function resolveHostUser(): string | undefined {
	const getuid = process.getuid?.bind(process);
	const getgid = process.getgid?.bind(process);
	if (!getuid || !getgid) return undefined;
	return `${getuid()}:${getgid()}`;
}

export default function (pi: ExtensionAPI) {
	const localCwd = process.cwd();
	const localRead = createReadTool(localCwd);
	const localWrite = createWriteTool(localCwd);
	const localEdit = createEditTool(localCwd);
	const localBash = createBashTool(localCwd);

	// Populated on session_start once the container is ready.
	let state: SandboxState | null = null;
	// Session-local on/off switch for tool routing. Reset to true at the top of
	// every session_start; not persisted to disk. See docker-sandbox-toggle spec.
	let enabled = true;
	const ready = () => enabled && state?.container != null;
	// Fail-closed check: the sandbox is enabled but no container is running
	// (launch failed, Docker unavailable, mid-relaunch). In this state tool
	// calls return an error rather than silently executing on the host — the
	// only opt-out is an explicit /sandbox:toggle-off. See design.md decision 1.
	const blocked = () => enabled && state?.container == null;
	const BLOCKED_MESSAGE =
		"Docker sandbox: the sandbox is enabled but no container is running, so this call was NOT executed (refusing to fall through to the host). " +
		"Fix the container problem and relaunch, or run /sandbox:toggle to intentionally run on the host for the rest of this session.";
	function blockedResult() {
		if (!blocked()) return null;
		return { content: [{ type: "text" as const, text: BLOCKED_MESSAGE }], isError: true };
	}

	// ---- Config resolution -------------------------------------------------

	function resolveConfig(ctx: ExtensionContext): { config: ResolvedConfig; projectTrusted: boolean } {
		const gp = globalPaths();
		const globalYaml = parseSandboxYaml(gp.yaml);
		const trusted = ctx.isProjectTrusted();
		// Per docker-sandbox-config's worktree fallback requirement: reads the
		// local project sandbox.yaml, or the main worktree's copy when cwd is a
		// linked worktree and no local file exists. Only applied when trusted,
		// matching the existing trust gate.
		const projectYaml = trusted ? parseSandboxYaml(resolveProjectFile(ctx.cwd, "yaml").path) : {};
		const merged = mergeConfig(globalYaml, projectYaml);

		// When cwd is a linked git worktree, the main worktree's shared git
		// common directory must also be mounted (read-write) at the same host
		// path, or git write operations (add/commit/branch) fail inside the
		// container because that path doesn't exist there at all. Only the git
		// common dir is mounted — never the main worktree's working tree.
		const worktreeGitDir = mainWorktreeGitDir(ctx.cwd);

		// Always same-path bind-mount the project cwd (read-write), and the
		// linked-worktree git common dir when applicable. These override any
		// conflicting user mount at the same target so both stay functional.
		const mounts: Mount[] = merged.mounts.filter((m) => m.container !== ctx.cwd && m.container !== worktreeGitDir);
		mounts.push({ host: ctx.cwd, container: ctx.cwd, mode: "rw" });
		if (worktreeGitDir) mounts.push({ host: worktreeGitDir, container: worktreeGitDir, mode: "rw" });

		// Scan the live project tree for secret-like paths matching the effective
		// pattern set and compute the masks to layer on top of `mounts` at launch
		// time. See the docker-sandbox-secret-masking capability.
		const masks = scanSecretPaths(ctx.cwd, merged.secretPatterns);

		return {
			config: { mounts, env: merged.env, buildContexts: merged.buildContexts, secretPatterns: merged.secretPatterns, masks },
			projectTrusted: trusted,
		};
	}

	// ---- Image selection + build ------------------------------------------

	/**
	 * Build the base image if missing (or force). The global build only ever
	 * sees the global scope's `build_contexts` — no project config exists at
	 * this point, by construction (the base image must be usable standalone).
	 */
	async function ensureBaseImage(ctx: ExtensionContext, force = false): Promise<void> {
		const gp = globalPaths();
		if (force || !(await imageExists(BASE_IMAGE_TAG))) {
			const globalYaml = parseSandboxYaml(gp.yaml);
			const contexts = resolveBuildContexts(globalYaml, "global");
			ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", "🐳 Building base image…"));
			await buildImage(gp.dockerfile, BASE_IMAGE_TAG, gp.dir, contexts);
		}
	}

	/**
	 * Determine which image to run and build it lazily. Returns the image tag.
	 * Builds the base first, then a per-project image when a project Dockerfile
	 * exists (validated to `FROM pi-sandbox-base`). `buildContexts` is the
	 * merged global+project set and is only used for the project build.
	 */
	async function selectAndBuildImage(
		ctx: ExtensionContext,
		projectTrusted: boolean,
		buildContexts: BuildContext[],
		force = false,
	): Promise<string> {
		await ensureBaseImage(ctx, force);

		// Per docker-sandbox-config's worktree fallback requirement: resolves to
		// the local project Dockerfile.sandbox, or the main worktree's copy when
		// cwd is a linked worktree and no local file exists. The build context
		// directory follows the resolved file so relative COPYs in an inherited
		// Dockerfile resolve against the main worktree's config dir.
		const resolvedDockerfile = resolveProjectFile(ctx.cwd, "dockerfile");
		if (projectTrusted && existsSync(resolvedDockerfile.path)) {
			const contents = readFileSync(resolvedDockerfile.path, "utf-8");
			const err = validateProjectDockerfile(contents);
			if (err) throw new Error(err);
			const tag = projectImageTag(ctx.cwd);
			if (force || !(await imageExists(tag))) {
				ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", "🐳 Building project image…"));
				await buildImage(resolvedDockerfile.path, tag, dirname(resolvedDockerfile.path), buildContexts);
			}
			return tag;
		}
		return BASE_IMAGE_TAG;
	}

	// ---- Container lifecycle ----------------------------------------------

	async function launchContainer(ctx: ExtensionContext): Promise<void> {
		const { config, projectTrusted } = resolveConfig(ctx);
		const image = await selectAndBuildImage(ctx, projectTrusted, config.buildContexts);
		const name = containerName(ctx.cwd, ctx.sessionManager.getSessionId?.() ?? String(process.pid));
		const user = resolveHostUser();
		const emptyMaskFile = ensureSecretMaskEmptyFile();
		// Remove any stale container with the same name before launching.
		await removeContainer(name);
		await runContainer(name, image, config.mounts, config.env, ctx.cwd, user, config.masks, emptyMaskFile);
		state = { container: name, image, config, projectTrusted, user };
		ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", `🐳 Sandbox: ${image}`));
		ctx.ui.notify(`Docker sandbox ready (${image})`, "info");
	}

	/** Stop + remove the current container and launch a fresh one with current config. */
	async function relaunchContainer(ctx: ExtensionContext): Promise<void> {
		if (state?.container) await removeContainer(state.container);
		state = null;
		await launchContainer(ctx);
	}

	/** Rebuild the image(s) for a scope, then relaunch. */
	async function rebuildAndRelaunch(ctx: ExtensionContext, scope: "base" | "project"): Promise<void> {
		const { config, projectTrusted } = resolveConfig(ctx);
		if (scope === "base") {
			await ensureBaseImage(ctx, true);
			// Project image derives from base; rebuild it too when present.
			await selectAndBuildImage(ctx, projectTrusted, config.buildContexts, true);
		} else {
			await selectAndBuildImage(ctx, projectTrusted, config.buildContexts, true);
		}
		await relaunchContainer(ctx);
	}

	// ---- /sandbox:toggle command --------------------------------------------

	/**
	 * Flip `enabled` for the current session. Works even when no container
	 * exists: disabling is the explicit escape hatch from the fail-closed
	 * blocked state, and re-enabling with no container returns to blocked.
	 * Never touches the container itself.
	 */
	async function toggleSandbox(ctx: ExtensionContext): Promise<void> {
		enabled = !enabled;
		if (enabled) {
			if (state?.container) {
				ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", `🐳 Sandbox: ${state.image}`));
				ctx.ui.notify("Docker sandbox re-enabled; tool calls resume running in the container.", "info");
			} else {
				ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("error", "🐳 Sandbox unavailable (blocked)"));
				ctx.ui.notify(
					"Docker sandbox re-enabled but no container is running; tool calls will error (refusing to run on the host) until a container is available.",
					"warning",
				);
			}
		} else {
			ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("warning", "🐳 Sandbox disabled (host)"));
			ctx.ui.notify(
				state?.container
					? "Docker sandbox disabled; tool calls will run on the host. The container is left running."
					: "Docker sandbox disabled; tool calls will intentionally run on the host until re-enabled.",
				"warning",
			);
		}
	}

	pi.registerCommand("sandbox:toggle", {
		description: "Toggle the Docker sandbox on/off for this session, without stopping the container.",
		handler: async (_args, ctx) => toggleSandbox(ctx),
	});

	pi.on("session_start", async (_event, ctx) => {
		enabled = true;
		ensureDefaultDockerfile();
		const err = await dockerAvailable();
		if (err) {
			ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("error", "🐳 Docker unavailable"));
			ctx.ui.notify(`Docker sandbox disabled: ${err}`, "error");
			return;
		}
		try {
			await launchContainer(ctx);
		} catch (e) {
			state = null;
			const msg = e instanceof Error ? e.message : String(e);
			ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("error", "🐳 Sandbox error"));
			ctx.ui.notify(`Docker sandbox failed to start: ${msg}`, "error");
		}
	});

	pi.on("session_shutdown", async () => {
		if (state?.container) {
			await removeContainer(state.container);
			state = null;
		}
	});

	// ---- Tool redirection into container ----------------------------------

	pi.registerTool({
		...localRead,
		async execute(id, params, signal, onUpdate, _ctx) {
			if (ready() && state) {
				const tool = createReadTool(localCwd, { operations: createContainerReadOps(state.container!, state.user) });
				return tool.execute(id, params, signal, onUpdate);
			}
			const blockedRes = blockedResult();
			if (blockedRes) return blockedRes;
			return localRead.execute(id, params, signal, onUpdate);
		},
	});

	pi.registerTool({
		...localWrite,
		async execute(id, params, signal, onUpdate, _ctx) {
			if (ready() && state) {
				const tool = createWriteTool(localCwd, { operations: createContainerWriteOps(state.container!, state.user) });
				return tool.execute(id, params, signal, onUpdate);
			}
			const blockedRes = blockedResult();
			if (blockedRes) return blockedRes;
			return localWrite.execute(id, params, signal, onUpdate);
		},
	});

	pi.registerTool({
		...localEdit,
		async execute(id, params, signal, onUpdate, _ctx) {
			if (ready() && state) {
				const tool = createEditTool(localCwd, { operations: createContainerEditOps(state.container!, state.user) });
				return tool.execute(id, params, signal, onUpdate);
			}
			const blockedRes = blockedResult();
			if (blockedRes) return blockedRes;
			return localEdit.execute(id, params, signal, onUpdate);
		},
	});

	pi.registerTool({
		...localBash,
		label: "bash (docker sandbox)",
		async execute(id, params, signal, onUpdate, _ctx) {
			if (ready() && state) {
				const tool = createBashTool(localCwd, { operations: createContainerBashOps(state.container!, state.user) });
				return tool.execute(id, params, signal, onUpdate);
			}
			const blockedRes = blockedResult();
			if (blockedRes) return blockedRes;
			return localBash.execute(id, params, signal, onUpdate);
		},
	});

	// Route user ! / !! bash commands through the container.
	pi.on("user_bash", () => {
		if (ready() && state) return { operations: createContainerBashOps(state.container!, state.user) };
		if (blocked()) {
			// Fail closed here too: a `!` command must not silently land on the
			// host when the sandbox was expected to be up.
			return { operations: { exec: () => Promise.reject(new Error(BLOCKED_MESSAGE)) } };
		}
		return; // Sandbox off: local execution.
	});

	// Annotate the cwd line in the system prompt to indicate sandbox execution.
	// Re-evaluated fresh on every turn so a mid-session toggle is reflected on
	// the very next turn (see docker-sandbox-runtime spec, "System prompt
	// reflects live execution target").
	pi.on("before_agent_start", (event) => {
		const annotation = ready()
			? "(executing inside a Docker sandbox container)"
			: blocked()
				? "(the Docker sandbox container is not running; tool calls will ERROR rather than run on the host — use /sandbox:toggle to intentionally run on the host)"
				: "(executing directly on the host; the Docker sandbox is currently disabled)";
		const modified = event.systemPrompt.replace(
			`Current working directory: ${localCwd}`,
			`Current working directory: ${localCwd} ${annotation}`,
		);
		return { systemPrompt: modified };
	});

	// ---- Host-side approval-gated tools -----------------------------------

	/**
	 * Shared approval gate for mutating tools. In interactive/RPC mode, prompts
	 * with a mandatory (no-timeout) confirm. In headless mode, hard-declines.
	 * Returns null when allowed to proceed, or a tool result describing refusal.
	 */
	async function approveMutation(ctx: ExtensionContext, title: string, body: string) {
		if (!ctx.hasUI) {
			return {
				content: [
					{
						type: "text" as const,
						text: `This operation modifies the Docker sandbox and is not allowed in a headless session. Re-run pi interactively to approve "${title}".`,
					},
				],
				isError: true,
			};
		}
		// Bracket the confirm dialog with a `herdr:blocked` event on the shared
		// event bus so a terminal multiplexer's pi integration (if listening) can
		// report this pane as blocked instead of working while the dialog is open.
		// `pi.events.emit` with no listener attached is a no-op, so this is safe
		// whether or not that integration is installed. `finally` guarantees the
		// clear fires even if `ctx.ui.confirm()` throws or the call is cancelled.
		pi.events.emit("herdr:blocked", { active: true, label: title });
		try {
			const ok = await ctx.ui.confirm(title, body);
			if (!ok) {
				return {
					content: [{ type: "text" as const, text: `User declined: ${title}` }],
					isError: true,
				};
			}
			return null; // approved
		} finally {
			pi.events.emit("herdr:blocked", { active: false });
		}
	}

	function readFileOrMissing(path: string): string {
		return existsSync(path) ? readFileSync(path, "utf-8") || "(empty)" : "(none — file does not exist)";
	}

	// Line-level diff for showing what an edit changed. Reuses the same
	// context-trimmed diff format the built-in `edit` tool uses (a handful of
	// lines of context around each change, with "..." collapsing everything
	// else) instead of dumping the whole file — see docker-sandbox-tools spec.
	function diffPreview(oldText: string, newText: string): string {
		if (oldText === newText) return "(no changes)";
		const { diff } = generateDiffString(oldText, newText);
		return diff || "(no changes)";
	}

	// Custom tool-call title for sandbox_edit so the pending/completed call in
	// the transcript reads e.g. "sandbox_edit global dockerfile" instead of a
	// bare "sandbox_edit" — otherwise global vs. project edits are indistinguishable
	// until you read the confirm/result text. Falls back to "?" for either field
	// if args aren't in the expected shape (defensive only; the tool's own schema
	// already constrains scope/file to fixed literals).
	function formatSandboxEditCallTitle(args: unknown, theme: { fg: (color: string, text: string) => string; bold: (text: string) => string }): string {
		const record = (args ?? {}) as Record<string, unknown>;
		const scope = typeof record.scope === "string" ? record.scope : "?";
		const file = typeof record.file === "string" ? record.file : "?";
		return `${theme.fg("toolTitle", theme.bold("sandbox_edit"))} ${theme.fg("accent", `${scope} ${file}`)}`;
	}

	// --- view (no approval): all sandbox info in one call ---

	pi.registerTool({
		name: "sandbox_view",
		label: "view sandbox",
		description:
			"Show everything about the current Docker sandbox in one call: runtime state (container, image, user, trust, toggle enabled/disabled, mounts, masked secret paths, build contexts, env) plus the current global and project Dockerfile and config contents. Non-mutating; no approval required.",
		promptSnippet: "Inspect and evolve the Docker sandbox (view state/config, edit Dockerfiles and config, reload)",
		promptGuidelines: [
			"All bash/read/write/edit run inside a Docker sandbox container; only mounted host paths are visible.",
			"Use `sandbox_view` to inspect runtime state and the global/project Dockerfile and config in a single call (no approval needed).",
			"Use `sandbox_edit` (scope: global|project, file: dockerfile|yaml, content) to change config: editing a Dockerfile rebuilds+relaunches; editing the yaml config relaunches only.",
			"Use `sandbox_reload` to force-rebuild the base image (and the project image when a project Dockerfile exists) and relaunch.",
			"A project Dockerfile must `FROM pi-sandbox-base`.",
			"`sandbox_edit` and `sandbox_reload` require interactive user approval and are declined in headless (print/JSON) sessions; `sandbox_view` is always available.",
			'The yaml config (`sandbox_edit` with `file: yaml`) supports five top-level list keys, each optional: ' +
				'`mounts` — bind mounts as "host:container[:ro|rw]" (mode defaults to rw); ' +
				'`env` — bare "NAME" passes the real host value through, "NAME=value" sets a literal; ' +
				'`build_contexts` — named Docker build contexts as "name:/absolute/host/path", each becoming a `docker build --build-context name=path` flag so a Dockerfile can `COPY --from=name . /dest` from that host directory at build time (requires Docker >= 23 / buildx >= 0.8); ' +
				'`secret_paths` — additional gitignore-lite patterns (e.g. "*.token") to mask inside the sandbox on top of the built-in default set (`.env`/`.env.*`, `.ssh/`, key/credential files — see `sandbox_view`\'s "Masked paths" section for what is currently masked); ' +
				'`allow_secret_paths` — patterns exempted from masking, including built-in defaults, for a project that intentionally wants the agent to see a real secret file. ' +
				"Always read the current file via `sandbox_view` first and edit it in place — `sandbox_edit` overwrites the whole file, so omitting an existing key deletes it.",
			"Secret-path masking is default-on and enforced at the mount layer (empty tmpfs for directories, a shared empty read-only file for files), so it covers bash and every other tool uniformly; masks are computed once per container launch/relaunch, so a secret file created mid-session is not masked until the next relaunch.",
			"The sandbox always fails closed: if it's enabled but no container is running, tool calls error instead of running on the host — there is no config to change this; the only opt-out is `/sandbox:toggle`.",
		],
		parameters: Type.Object({}),
		async execute(_id, _params, _signal, _onUpdate, ctx) {
			const gp = globalPaths();
			// Per docker-sandbox-config's worktree fallback requirement: label each
			// project file's section with its main-worktree source when the shown
			// content is inherited rather than local, so inheritance is never silent.
			const resolvedDockerfile = resolveProjectFile(ctx.cwd, "dockerfile");
			const resolvedYaml = resolveProjectFile(ctx.cwd, "yaml");
			const sectionHeader = (label: string, resolved: { path: string; source: "local" | "main-worktree" }) =>
				resolved.source === "main-worktree" ? `${label} (inherited from ${resolved.path})` : label;

			const stateLines: string[] = [];
			if (!state) {
				const err = await dockerAvailable();
				stateLines.push(err ? `Sandbox inactive: ${err}` : "Sandbox not yet started.");
			} else {
				stateLines.push(
					`Container: ${state.container}`,
					`Image: ${state.image}`,
					`User: ${state.user ?? "(image default)"}`,
					`Project trusted: ${state.projectTrusted}`,
					`Toggle: ${enabled ? "enabled" : "disabled"}`,
					`Mounts:`,
					...state.config.mounts.map((m) => `  ${m.host} -> ${m.container} (${m.mode})`),
					`Masked paths (secret-like, never readable in the container):`,
					...(state.config.masks.length > 0
						? state.config.masks.map((m) => `  ${m.container} (${m.kind})`)
						: ["  (none)"]),
					`Build contexts:`,
					...(state.config.buildContexts.length > 0
						? state.config.buildContexts.map((c) => `  ${c.name} -> ${c.path}`)
						: ["  (none)"]),
					`Env (names): ${state.config.env.map((e) => e.slice(0, e.indexOf("="))).join(", ") || "(none)"}`,
				);
			}

			const text = [
				"# Sandbox state",
				stateLines.join("\n"),
				"",
				"# Global Dockerfile",
				readFileOrMissing(gp.dockerfile),
				"",
				"# Global config (yaml)",
				readFileOrMissing(gp.yaml),
				"",
				sectionHeader("# Project Dockerfile", resolvedDockerfile),
				readFileOrMissing(resolvedDockerfile.path),
				"",
				sectionHeader("# Project config (yaml)", resolvedYaml),
				readFileOrMissing(resolvedYaml.path),
			].join("\n");

			return { content: [{ type: "text", text }], details: undefined };
		},
	});

	// --- edit (approval → rebuild/relaunch) ---

	pi.registerTool({
		name: "sandbox_edit",
		label: "edit sandbox config",
		description:
			"Overwrite a Docker sandbox config. `scope` is global or project; `file` is dockerfile or yaml. `content` is the FULL new file contents (this replaces the whole file — read it first via `sandbox_view` and edit in place, don't drop existing keys). Editing a Dockerfile rebuilds the affected image and relaunches; editing the yaml config relaunches only (recomputing secret-path masks against the current project tree). A project Dockerfile must `FROM pi-sandbox-base`. Shows a diff of what changed. Requires user approval. Multiple calls in the same turn are confirmed one at a time, never concurrently.",
		// Forces the whole tool-call batch to run sequentially whenever this tool
		// appears in it, so concurrent `ctx.ui.confirm()` calls from this tool (or
		// `sandbox_reload`) never race for the TUI's single dialog slot — see the
		// docker-sandbox-sequential-approval change.
		executionMode: "sequential",
		parameters: Type.Object({
			scope: Type.Union([Type.Literal("global"), Type.Literal("project")], {
				description: "Which config to edit: the global (base) sandbox or the per-project sandbox.",
			}),
			file: Type.Union([Type.Literal("dockerfile"), Type.Literal("yaml")], {
				description:
					'Which part to edit: the Dockerfile (image), or the yaml config. The yaml config supports five optional top-level list keys: `mounts` (bind mounts, each "host:container[:ro|rw]", mode defaults to rw), `env` (bare "NAME" passes the host value through, "NAME=value" sets a literal), `build_contexts` (named Docker build contexts, each "name:/absolute/host/path"; passed to `docker build` as `--build-context name=path` so a Dockerfile can `COPY --from=name . /dest` from that host directory at build time — requires Docker >= 23 / buildx >= 0.8), `secret_paths` (additional gitignore-lite patterns to mask on top of the built-in default secret-path set, e.g. "*.token"), and `allow_secret_paths` (patterns exempted from masking, including built-in defaults).',
			}),
			content: Type.String({ description: "The full new file contents." }),
		}),
		// Custom call title only (scope + file, e.g. "sandbox_edit global dockerfile");
		// no renderResult override, so the result still falls back to the tool's
		// default plain-text rendering (the diff text returned from execute).
		renderCall(args: unknown, theme: { fg: (color: string, text: string) => string; bold: (text: string) => string }) {
			return { render: () => [formatSandboxEditCallTitle(args, theme)] };
		},
		async execute(_id, params, _signal, onUpdate, ctx) {
			const paths = params.scope === "global" ? globalPaths() : projectPaths(ctx.cwd);
			const buildScope: "base" | "project" = params.scope === "global" ? "base" : "project";
			const target = params.file === "dockerfile" ? paths.dockerfile : paths.yaml;

			// Validate a project Dockerfile before doing anything destructive.
			if (params.file === "dockerfile" && params.scope === "project") {
				const err = validateProjectDockerfile(params.content);
				if (err) return { content: [{ type: "text", text: err }], isError: true };
			}

			// Compute the diff and stream it into the tool's own (scrollable) output
			// area via onUpdate *before* asking for approval, rather than cramming it
			// into the fixed-size ctx.ui.confirm body (which can't scroll). Skipped in
			// headless mode, where approveMutation hard-declines below before any diff
			// is computed or shown — see docker-sandbox-tools spec.
			let diff = "";
			if (ctx.hasUI) {
				const previous = existsSync(target) ? readFileSync(target, "utf-8") : "";
				diff = diffPreview(previous, params.content);
				onUpdate?.({ content: [{ type: "text", text: diff }], details: undefined });
			}

			const refusal = await approveMutation(
				ctx,
				`Edit ${params.scope} ${params.file}`,
				`Update the ${params.scope} ${params.file} and ${params.file === "dockerfile" ? "rebuild + relaunch" : "relaunch"} the sandbox container? See the diff shown above.`,
			);
			if (refusal) return refusal;

			if (!existsSync(paths.dir)) {
				const { mkdirSync } = await import("node:fs");
				mkdirSync(paths.dir, { recursive: true });
			}
			writeFileSync(target, params.content, "utf-8");

			try {
				if (params.file === "dockerfile") {
					await rebuildAndRelaunch(ctx, buildScope);
				} else {
					await relaunchContainer(ctx);
				}
			} catch (e) {
				const msg = e instanceof Error ? e.message : String(e);
				return {
					content: [
						{ type: "text", text: `Updated the ${params.scope} ${params.file} but relaunch failed: ${msg}\n\n${diff}` },
					],
					isError: true,
				};
			}

			const action = params.file === "dockerfile" ? "rebuilt + relaunched" : "relaunched";
			return {
				content: [
					{
						type: "text",
						text: `Updated the ${params.scope} ${params.file} and ${action} the sandbox container.\n\n${diff}`,
					},
				],
				details: undefined,
			};
		},
	});

	// --- reload (approval → force rebuild + relaunch) ---

	pi.registerTool({
		name: "sandbox_reload",
		label: "reload sandbox",
		description:
			"Force-rebuild the base sandbox image, additionally rebuild the project image when a project Dockerfile exists, then relaunch the container. Requires user approval. Multiple calls in the same turn are confirmed one at a time, never concurrently.",
		// See the matching comment on `sandbox_edit` above.
		executionMode: "sequential",
		parameters: Type.Object({}),
		async execute(_id, _params, _signal, _onUpdate, ctx) {
			const refusal = await approveMutation(
				ctx,
				"Reload sandbox",
				"Force-rebuild the base image (and project image if present) and relaunch the sandbox?",
			);
			if (refusal) return refusal;
			try {
				// scope "base" rebuilds the base and, when a project Dockerfile exists,
				// the derived project image too, then relaunches.
				await rebuildAndRelaunch(ctx, "base");
			} catch (e) {
				const msg = e instanceof Error ? e.message : String(e);
				return { content: [{ type: "text", text: `Reload failed: ${msg}` }], isError: true };
			}
			return { content: [{ type: "text", text: "Rebuilt the sandbox image(s) and relaunched the container." }], details: undefined };
		},
	});
}
