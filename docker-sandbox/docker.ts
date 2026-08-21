/**
 * Docker CLI helpers — thin wrappers around the `docker` binary.
 *
 * All Docker interaction shells out to the `docker` CLI (build/run/exec/rm),
 * mirroring the approach in the SSH example which shells out to `ssh`.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

export interface Mount {
	/** Absolute host path. */
	host: string;
	/** Absolute container path. */
	container: string;
	/** Access mode. */
	mode: "ro" | "rw";
}

/** A named Docker build context: `docker build --build-context <name>=<path>`. */
export interface BuildContext {
	/** Context name, referenced in a Dockerfile as `COPY --from=<name> ...`. */
	name: string;
	/** Absolute host directory path. */
	path: string;
}

/**
 * A secret-path mask: an additional mount layered after the base project
 * mount so it shadows that exact container path. `kind: "dir"` masks with an
 * empty read-only tmpfs; `kind: "file"` masks with a shared empty read-only
 * host file. See the `docker-sandbox-secret-masking` capability.
 */
export interface SecretMask {
	/** Absolute container path to shadow (same as host path, per the same-path project mount). */
	container: string;
	kind: "file" | "dir";
}

export interface ExecOptions {
	onData?: (chunk: Buffer) => void;
	signal?: AbortSignal;
	/** Timeout in seconds. */
	timeout?: number;
	cwd?: string;
	/** Optional `uid:gid` to run the exec as (docker `--user`). */
	user?: string;
}

export interface ExecResult {
	exitCode: number | null;
}

/** Run a docker subcommand collecting stdout, rejecting on non-zero exit. */
function dockerCapture(args: string[]): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		child.stdout.on("data", (d) => out.push(d));
		child.stderr.on("data", (d) => err.push(d));
		child.on("error", reject);
		child.on("close", (code) => {
			if (code !== 0) {
				reject(new Error(`docker ${args[0]} failed (${code}): ${Buffer.concat(err).toString().trim()}`));
			} else {
				resolve(Buffer.concat(out));
			}
		});
	});
}

/**
 * Verify the docker CLI is installed and the daemon is reachable.
 * Returns null if available, otherwise a human-readable error message.
 */
export async function dockerAvailable(): Promise<string | null> {
	try {
		await dockerCapture(["version", "--format", "{{.Server.Version}}"]);
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		if (/ENOENT/.test(msg)) {
			return "Docker CLI not found. Install Docker and ensure `docker` is on your PATH.";
		}
		// `docker version` fails when the daemon is unreachable.
		return `Docker daemon is not reachable. Start Docker and try again. (${msg})`;
	}
	return null;
}

/**
 * Build an image from a Dockerfile. Streams build output via onData.
 * `contexts` adds one `--build-context <name>=<path>` flag per entry, before
 * the positional context directory; an empty (default) list adds no flags,
 * so the invocation is unchanged when no named build contexts are declared.
 */
export function buildImage(
	dockerfilePath: string,
	tag: string,
	contextDir: string,
	contexts: BuildContext[] = [],
	onData?: (chunk: Buffer) => void,
): Promise<void> {
	return new Promise((resolve, reject) => {
		const args = ["build", "-f", dockerfilePath, "-t", tag];
		for (const c of contexts) args.push("--build-context", `${c.name}=${c.path}`);
		args.push(contextDir);
		const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
		const err: Buffer[] = [];
		child.stdout.on("data", (d) => onData?.(d));
		child.stderr.on("data", (d) => {
			err.push(d);
			onData?.(d);
		});
		child.on("error", reject);
		child.on("close", (code) => {
			if (code !== 0) {
				reject(new Error(`docker build failed (${code}): ${Buffer.concat(err).toString().trim()}`));
			} else {
				resolve();
			}
		});
	});
}

/** Whether an image with the given tag exists locally. */
export async function imageExists(tag: string): Promise<boolean> {
	try {
		await dockerCapture(["image", "inspect", tag]);
		return true;
	} catch {
		return false;
	}
}

/**
 * Launch a detached long-lived container. Returns the container name.
 *
 * `masks` is appended after `mounts` so each mask's target shadows the
 * corresponding sub-path of the base project mount. Docker (the moby daemon)
 * sorts all mounts by destination depth before applying them regardless of
 * flag order, so a mask targeting a sub-path of `mounts` always wins — but
 * it's still appended last here for readability. `emptyMaskFile` is the
 * shared, extension-managed empty host file bind-mounted read-only for every
 * `kind: "file"` mask; unused (and may be an empty string) when `masks` has
 * no file-kind entries.
 */
export async function runContainer(
	name: string,
	image: string,
	mounts: Mount[],
	env: string[],
	workdir: string,
	user: string | undefined,
	masks: SecretMask[],
	emptyMaskFile: string,
): Promise<void> {
	const args = ["run", "-d", "--name", name, "-w", workdir];
	if (user) args.push("--user", user);
	for (const m of mounts) {
		args.push("-v", `${m.host}:${m.container}:${m.mode}`);
	}
	for (const e of env) {
		// e is "NAME=value"
		args.push("-e", e);
	}
	for (const mask of masks) {
		if (mask.kind === "dir") {
			args.push("--mount", `type=tmpfs,destination=${mask.container},readonly`);
		} else {
			args.push("-v", `${emptyMaskFile}:${mask.container}:ro`);
		}
	}
	// Keep the container alive; a tail on nothing blocks forever without a shell dependency.
	args.push(image, "tail", "-f", "/dev/null");
	await dockerCapture(args);
}

/** Execute a command inside the running container via `docker exec`. */
export function execInContainer(name: string, command: string, opts: ExecOptions = {}): Promise<ExecResult> {
	const { onData, signal, timeout, cwd, user } = opts;
	return new Promise((resolve, reject) => {
		const shellCmd = cwd ? `cd ${JSON.stringify(cwd)} && ${command}` : command;
		const execArgs = ["exec", ...(user ? ["--user", user] : []), name, "sh", "-c", shellCmd];
		const child = spawn("docker", execArgs, {
			stdio: ["ignore", "pipe", "pipe"],
		});
		let timedOut = false;
		const timer =
			timeout && timeout > 0
				? setTimeout(() => {
						timedOut = true;
						child.kill("SIGKILL");
					}, timeout * 1000)
				: undefined;
		child.stdout.on("data", (d) => onData?.(d));
		child.stderr.on("data", (d) => onData?.(d));
		child.on("error", (e) => {
			if (timer) clearTimeout(timer);
			reject(e);
		});
		const onAbort = () => child.kill("SIGKILL");
		signal?.addEventListener("abort", onAbort, { once: true });
		child.on("close", (code) => {
			if (timer) clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			if (signal?.aborted) reject(new Error("aborted"));
			else if (timedOut) reject(new Error(`timeout:${timeout}`));
			else resolve({ exitCode: code });
		});
	});
}

/** Execute a command and capture stdout as a Buffer, rejecting on non-zero exit. */
export function execCapture(name: string, command: string, cwd?: string, user?: string): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const shellCmd = cwd ? `cd ${JSON.stringify(cwd)} && ${command}` : command;
		const execArgs = ["exec", ...(user ? ["--user", user] : []), name, "sh", "-c", shellCmd];
		const child = spawn("docker", execArgs, {
			stdio: ["ignore", "pipe", "pipe"],
		});
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		child.stdout.on("data", (d) => out.push(d));
		child.stderr.on("data", (d) => err.push(d));
		child.on("error", reject);
		child.on("close", (code) => {
			if (code !== 0) {
				reject(new Error(`exec failed (${code}): ${Buffer.concat(err).toString().trim()}`));
			} else {
				resolve(Buffer.concat(out));
			}
		});
	});
}

/** Force-remove a container (stop + rm). Never throws. */
export async function removeContainer(name: string): Promise<void> {
	try {
		await dockerCapture(["rm", "-f", name]);
	} catch {
		// Ignore: container may already be gone.
	}
}

/**
 * Build a filesystem-safe, readable slug from an absolute path.
 * e.g. /home/user/My Project -> home-user-my-project
 */
export function slugify(cwd: string): string {
	const slug = cwd
		.toLowerCase()
		.replace(/^[a-z]:/, "") // strip windows drive letter if ever present
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	// Cap slug length so image names stay readable.
	return slug.slice(-40).replace(/^-+/, "") || "root";
}

/** Short deterministic hash of a string (8 hex chars). */
export function shortHash(input: string): string {
	return createHash("sha256").update(input).digest("hex").slice(0, 8);
}

export const BASE_IMAGE_TAG = "pi-sandbox-base:latest";

/** Per-project image tag: pi-sandbox-<slug>-<shorthash>:latest */
export function projectImageTag(cwd: string): string {
	return `pi-sandbox-${slugify(cwd)}-${shortHash(cwd)}:latest`;
}

/** Container name: pi-sandbox-<slug>-<shorthash>-<sessionshort> */
export function containerName(cwd: string, sessionId: string): string {
	const sessionShort = shortHash(sessionId).slice(0, 6);
	return `pi-sandbox-${slugify(cwd)}-${shortHash(cwd)}-${sessionShort}`;
}
