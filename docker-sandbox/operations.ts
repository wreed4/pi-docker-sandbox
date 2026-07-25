/**
 * Container-backed pi tool operations, implemented over `docker exec`.
 *
 * These mirror the SSH example's remote operations but target a running
 * Docker container. The project cwd is bind-mounted at the same absolute
 * path, so no path translation is needed.
 */

import type {
	BashOperations,
	EditOperations,
	ReadOperations,
	WriteOperations,
} from "@earendil-works/pi-coding-agent";
import { execCapture, execInContainer } from "./docker.ts";

const IMAGE_MIMES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

export function createContainerReadOps(container: string, user?: string): ReadOperations {
	return {
		readFile: (p) => execCapture(container, `cat ${JSON.stringify(p)}`, undefined, user),
		access: (p) => execCapture(container, `test -r ${JSON.stringify(p)}`, undefined, user).then(() => {}),
		detectImageMimeType: async (p) => {
			try {
				const r = await execCapture(container, `file --mime-type -b ${JSON.stringify(p)}`, undefined, user);
				const m = r.toString().trim();
				return IMAGE_MIMES.includes(m) ? m : null;
			} catch {
				return null;
			}
		},
	};
}

export function createContainerWriteOps(container: string, user?: string): WriteOperations {
	return {
		writeFile: async (p, content) => {
			const b64 = Buffer.from(content).toString("base64");
			await execCapture(
				container,
				`echo ${JSON.stringify(b64)} | base64 -d | tee ${JSON.stringify(p)} > /dev/null`,
				undefined,
				user,
			);
		},
		mkdir: (dir) => execCapture(container, `mkdir -p ${JSON.stringify(dir)}`, undefined, user).then(() => {}),
	};
}

export function createContainerEditOps(container: string, user?: string): EditOperations {
	const r = createContainerReadOps(container, user);
	const w = createContainerWriteOps(container, user);
	return { readFile: r.readFile, access: r.access, writeFile: w.writeFile };
}

export function createContainerBashOps(container: string, user?: string): BashOperations {
	return {
		exec: (command, cwd, { onData, signal, timeout }) =>
			execInContainer(container, command, { onData, signal, timeout, cwd, user }),
	};
}
