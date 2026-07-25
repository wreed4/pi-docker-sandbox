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
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	CONFIG_DIR_NAME,
	createBashTool,
	createEditTool,
	createReadTool,
	createWriteTool,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	ensureDefaultDockerfile,
	globalPaths,
	mergeConfig,
	parseSandboxYaml,
	projectPaths,
	type ResolvedConfig,
	type ScopePaths,
	validateProjectDockerfile,
} from "./config.ts";
import {
	BASE_IMAGE_TAG,
	buildImage,
	containerName,
	dockerAvailable,
	imageExists,
	type Mount,
	projectImageTag,
	removeContainer,
	runContainer,
} from "./docker.ts";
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
	const ready = () => state?.container != null;

	// ---- Config resolution -------------------------------------------------

	function resolveConfig(ctx: ExtensionContext): { config: ResolvedConfig; projectTrusted: boolean } {
		const gp = globalPaths();
		const pp = projectPaths(ctx.cwd);
		const globalYaml = parseSandboxYaml(gp.yaml);
		const trusted = ctx.isProjectTrusted();
		const projectYaml = trusted ? parseSandboxYaml(pp.yaml) : {};
		const merged = mergeConfig(globalYaml, projectYaml);

		// Always same-path bind-mount the project cwd (read-write). This overrides
		// any conflicting user mount at the same target so the project stays editable.
		const mounts: Mount[] = merged.mounts.filter((m) => m.container !== ctx.cwd);
		mounts.push({ host: ctx.cwd, container: ctx.cwd, mode: "rw" });

		return { config: { mounts, env: merged.env }, projectTrusted: trusted };
	}

	// ---- Image selection + build ------------------------------------------

	/** Build the base image if missing (or force). */
	async function ensureBaseImage(ctx: ExtensionContext, force = false): Promise<void> {
		const gp = globalPaths();
		if (force || !(await imageExists(BASE_IMAGE_TAG))) {
			ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", "🐳 Building base image…"));
			await buildImage(gp.dockerfile, BASE_IMAGE_TAG, gp.dir);
		}
	}

	/**
	 * Determine which image to run and build it lazily. Returns the image tag.
	 * Builds the base first, then a per-project image when a project Dockerfile
	 * exists (validated to `FROM pi-sandbox-base`).
	 */
	async function selectAndBuildImage(ctx: ExtensionContext, projectTrusted: boolean, force = false): Promise<string> {
		await ensureBaseImage(ctx, force);

		const pp = projectPaths(ctx.cwd);
		if (projectTrusted && existsSync(pp.dockerfile)) {
			const contents = readFileSync(pp.dockerfile, "utf-8");
			const err = validateProjectDockerfile(contents);
			if (err) throw new Error(err);
			const tag = projectImageTag(ctx.cwd);
			if (force || !(await imageExists(tag))) {
				ctx.ui.setStatus("docker-sandbox", ctx.ui.theme.fg("accent", "🐳 Building project image…"));
				await buildImage(pp.dockerfile, tag, pp.dir);
			}
			return tag;
		}
		return BASE_IMAGE_TAG;
	}

	// ---- Container lifecycle ----------------------------------------------

	async function launchContainer(ctx: ExtensionContext): Promise<void> {
		const { config, projectTrusted } = resolveConfig(ctx);
		const image = await selectAndBuildImage(ctx, projectTrusted);
		const name = containerName(ctx.cwd, ctx.sessionManager.getSessionId?.() ?? String(process.pid));
		const user = resolveHostUser();
		// Remove any stale container with the same name before launching.
		await removeContainer(name);
		await runContainer(name, image, config.mounts, config.env, ctx.cwd, user);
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
		const { projectTrusted } = resolveConfig(ctx);
		if (scope === "base") {
			await ensureBaseImage(ctx, true);
			// Project image derives from base; rebuild it too when present.
			await selectAndBuildImage(ctx, projectTrusted, true);
		} else {
			await selectAndBuildImage(ctx, projectTrusted, true);
		}
		await relaunchContainer(ctx);
	}

	pi.on("session_start", async (_event, ctx) => {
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
			return localBash.execute(id, params, signal, onUpdate);
		},
	});

	// Route user ! / !! bash commands through the container.
	pi.on("user_bash", () => {
		if (!ready() || !state) return; // No container, use local execution.
		return { operations: createContainerBashOps(state.container!, state.user) };
	});

	// Annotate the cwd line in the system prompt to indicate sandbox execution.
	pi.on("before_agent_start", (event) => {
		if (!ready()) return;
		const modified = event.systemPrompt.replace(
			`Current working directory: ${localCwd}`,
			`Current working directory: ${localCwd} (executing inside a Docker sandbox container)`,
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
		const ok = await ctx.ui.confirm(title, body);
		if (!ok) {
			return {
				content: [{ type: "text" as const, text: `User declined: ${title}` }],
				isError: true,
			};
		}
		return null; // approved
	}

	function readTextFile(path: string): string {
		return existsSync(path) ? readFileSync(path, "utf-8") : "";
	}

	// --- Read tools (no approval) ---

	function registerReadFileTool(name: string, label: string, desc: string, getPath: (ctx: ExtensionContext) => string) {
		pi.registerTool({
			name,
			label,
			description: desc,
			parameters: Type.Object({}),
			async execute(_id, _params, _signal, _onUpdate, ctx) {
				const path = getPath(ctx);
				if (!existsSync(path)) {
					return { content: [{ type: "text", text: `File does not exist: ${path}` }], details: undefined };
				}
				return { content: [{ type: "text", text: readTextFile(path) }], details: undefined };
			},
		});
	}

	registerReadFileTool(
		"sandbox_read_global_dockerfile",
		"read global Dockerfile",
		"Read the global Docker sandbox Dockerfile (~/.pi/agent/extensions/docker-sandbox/Dockerfile.sandbox).",
		() => globalPaths().dockerfile,
	);
	registerReadFileTool(
		"sandbox_read_project_dockerfile",
		"read project Dockerfile",
		`Read the project Docker sandbox Dockerfile (<cwd>/${CONFIG_DIR_NAME}/docker-sandbox/Dockerfile.sandbox).`,
		(ctx) => projectPaths(ctx.cwd).dockerfile,
	);
	registerReadFileTool(
		"sandbox_read_global_yaml",
		"read global sandbox.yaml",
		"Read the global Docker sandbox config (~/.pi/agent/extensions/docker-sandbox/sandbox.yaml).",
		() => globalPaths().yaml,
	);
	registerReadFileTool(
		"sandbox_read_project_yaml",
		"read project sandbox.yaml",
		`Read the project Docker sandbox config (<cwd>/${CONFIG_DIR_NAME}/docker-sandbox/sandbox.yaml).`,
		(ctx) => projectPaths(ctx.cwd).yaml,
	);

	// --- Edit tools (approval → rebuild/relaunch) ---

	interface EditToolSpec {
		name: string;
		label: string;
		description: string;
		getPaths: (ctx: ExtensionContext) => ScopePaths;
		file: "dockerfile" | "yaml";
		scope: "base" | "project";
	}

	function registerEditTool(spec: EditToolSpec) {
		pi.registerTool({
			name: spec.name,
			label: spec.label,
			description: spec.description,
			parameters: Type.Object({
				content: Type.String({ description: "The full new file contents." }),
			}),
			async execute(_id, params, _signal, _onUpdate, ctx) {
				const paths = spec.getPaths(ctx);
				const target = spec.file === "dockerfile" ? paths.dockerfile : paths.yaml;

				// Validate a project Dockerfile before doing anything destructive.
				if (spec.file === "dockerfile" && spec.scope === "project") {
					const err = validateProjectDockerfile(params.content);
					if (err) return { content: [{ type: "text", text: err }], isError: true };
				}

				const refusal = await approveMutation(
					ctx,
					`Edit ${spec.label}`,
					`Write ${target} and ${spec.file === "dockerfile" ? "rebuild + relaunch" : "relaunch"} the sandbox container?`,
				);
				if (refusal) return refusal;

				if (!existsSync(paths.dir)) {
					const { mkdirSync } = await import("node:fs");
					mkdirSync(paths.dir, { recursive: true });
				}
				writeFileSync(target, params.content, "utf-8");

				try {
					if (spec.file === "dockerfile") {
						await rebuildAndRelaunch(ctx, spec.scope);
					} else {
						await relaunchContainer(ctx);
					}
				} catch (e) {
					const msg = e instanceof Error ? e.message : String(e);
					return { content: [{ type: "text", text: `Wrote ${target} but relaunch failed: ${msg}` }], isError: true };
				}

				return {
					content: [
						{
							type: "text",
							text: `Wrote ${target} and ${spec.file === "dockerfile" ? "rebuilt + relaunched" : "relaunched"} the sandbox container.`,
						},
					],
					details: undefined,
				};
			},
		});
	}

	registerEditTool({
		name: "sandbox_edit_global_dockerfile",
		label: "edit global Dockerfile",
		description:
			"Overwrite the global Docker sandbox Dockerfile, then rebuild the base image and relaunch the container. Requires user approval.",
		getPaths: () => globalPaths(),
		file: "dockerfile",
		scope: "base",
	});
	registerEditTool({
		name: "sandbox_edit_project_dockerfile",
		label: "edit project Dockerfile",
		description:
			"Overwrite the project Docker sandbox Dockerfile (must `FROM pi-sandbox-base`), then rebuild the project image and relaunch. Requires user approval.",
		getPaths: (ctx) => projectPaths(ctx.cwd),
		file: "dockerfile",
		scope: "project",
	});
	registerEditTool({
		name: "sandbox_edit_global_yaml",
		label: "edit global sandbox.yaml",
		description:
			"Overwrite the global sandbox.yaml (mounts + env), then relaunch the container (no rebuild). Requires user approval.",
		getPaths: () => globalPaths(),
		file: "yaml",
		scope: "base",
	});
	registerEditTool({
		name: "sandbox_edit_project_yaml",
		label: "edit project sandbox.yaml",
		description:
			"Overwrite the project sandbox.yaml (mounts + env), then relaunch the container (no rebuild). Requires user approval.",
		getPaths: (ctx) => projectPaths(ctx.cwd),
		file: "yaml",
		scope: "project",
	});

	// --- Explicit rebuild tools (approval → rebuild + relaunch) ---

	function registerRebuildTool(name: string, label: string, desc: string, scope: "base" | "project") {
		pi.registerTool({
			name,
			label,
			description: desc,
			parameters: Type.Object({}),
			async execute(_id, _params, _signal, _onUpdate, ctx) {
				const refusal = await approveMutation(ctx, label, `Rebuild the ${scope} image and relaunch the sandbox?`);
				if (refusal) return refusal;
				try {
					await rebuildAndRelaunch(ctx, scope);
				} catch (e) {
					const msg = e instanceof Error ? e.message : String(e);
					return { content: [{ type: "text", text: `Rebuild failed: ${msg}` }], isError: true };
				}
				return { content: [{ type: "text", text: `Rebuilt the ${scope} image and relaunched the sandbox.` }], details: undefined };
			},
		});
	}

	registerRebuildTool(
		"rebuild_base",
		"rebuild base image",
		"Force-rebuild the base sandbox image (pi-sandbox-base:latest) and relaunch the container. Requires user approval.",
		"base",
	);
	registerRebuildTool(
		"rebuild_project",
		"rebuild project image",
		"Force-rebuild the per-project sandbox image and relaunch the container. Requires user approval.",
		"project",
	);

	// --- Prompt metadata so the model knows these tools exist ---
	// registerTool merges prompt metadata; add a lightweight informational tool
	// carrying the promptGuidelines. Instead, attach guidelines to an existing
	// read tool that is always available.
	pi.registerTool({
		name: "sandbox_info",
		label: "sandbox info",
		description: "Show a summary of the current Docker sandbox (image, mounts, env, trust).",
		promptSnippet: "Inspect and evolve the Docker sandbox (read/edit Dockerfiles and sandbox.yaml, rebuild images)",
		promptGuidelines: [
			"All bash/read/write/edit run inside a Docker sandbox container; only mounted host paths are visible.",
			"Use sandbox_read_* tools to inspect the global/project Dockerfile.sandbox and sandbox.yaml (no approval needed).",
			"Use sandbox_edit_* tools to change them: editing a Dockerfile rebuilds+relaunches; editing sandbox.yaml relaunches only. Use rebuild_base/rebuild_project to force a rebuild.",
			"Project Dockerfile.sandbox must `FROM pi-sandbox-base`.",
			"sandbox_edit_* and rebuild_* tools require interactive user approval and are declined in headless (print/JSON) sessions.",
		],
		parameters: Type.Object({}),
		async execute(_id, _params, _signal, _onUpdate, ctx) {
			if (!ready() || !state) {
				const err = await dockerAvailable();
				return {
					content: [{ type: "text", text: err ? `Sandbox inactive: ${err}` : "Sandbox not yet started." }],
					details: undefined,
				};
			}
			const lines = [
				`Container: ${state.container}`,
				`Image: ${state.image}`,
				`User: ${state.user ?? "(image default)"}`,
				`Project trusted: ${state.projectTrusted}`,
				`Mounts:`,
				...state.config.mounts.map((m) => `  ${m.host} -> ${m.container} (${m.mode})`),
				`Env (names): ${state.config.env.map((e) => e.slice(0, e.indexOf("="))).join(", ") || "(none)"}`,
			];
			return { content: [{ type: "text", text: lines.join("\n") }], details: undefined };
		},
	});
}
