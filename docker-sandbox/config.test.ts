import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { parse as parseYaml } from "yaml";
import {
	ensureDefaultDockerfile,
	ensureProjectConfigDir,
	globalPaths,
	isUnderProtectedConfigDir,
	mergeConfig,
	patchProjectSandboxYaml,
	projectPaths,
	type SandboxYaml,
	validateScanBudgetKeys,
} from "./config.ts";

describe("validateScanBudgetKeys (task 2.2)", () => {
	test("accepts a fully valid scope", () => {
		assert.doesNotThrow(() =>
			validateScanBudgetKeys({ disabled: true, skip_secret_scan: false, secret_scan_timeout_ms: 10_000 }, "project"),
		);
	});

	test("accepts an empty scope (nothing set)", () => {
		assert.doesNotThrow(() => validateScanBudgetKeys({}, "global"));
	});

	for (const scope of ["global", "project"] as const) {
		test(`rejects a non-boolean disabled (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ disabled: "yes" as unknown as boolean }, scope),
				new RegExp(`Invalid ${scope} disabled value`),
			);
		});

		test(`rejects a non-boolean skip_secret_scan (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ skip_secret_scan: 1 as unknown as boolean }, scope),
				new RegExp(`Invalid ${scope} skip_secret_scan value`),
			);
		});

		test(`rejects a non-numeric secret_scan_timeout_ms (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ secret_scan_timeout_ms: "5000" as unknown as number }, scope),
				new RegExp(`Invalid ${scope} secret_scan_timeout_ms value`),
			);
		});

		test(`rejects a zero secret_scan_timeout_ms (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ secret_scan_timeout_ms: 0 }, scope),
				new RegExp(`Invalid ${scope} secret_scan_timeout_ms value`),
			);
		});

		test(`rejects a negative secret_scan_timeout_ms (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ secret_scan_timeout_ms: -100 }, scope),
				new RegExp(`Invalid ${scope} secret_scan_timeout_ms value`),
			);
		});

		test(`rejects a non-integer secret_scan_timeout_ms (${scope})`, () => {
			assert.throws(
				() => validateScanBudgetKeys({ secret_scan_timeout_ms: 100.5 }, scope),
				new RegExp(`Invalid ${scope} secret_scan_timeout_ms value`),
			);
		});
	}

	test("mergeConfig surfaces a global-scope validation error", () => {
		assert.throws(() => mergeConfig({ disabled: "nope" as unknown as boolean }, {}), /Invalid global disabled value/);
	});

	test("mergeConfig surfaces a project-scope validation error", () => {
		assert.throws(
			() => mergeConfig({}, { secret_scan_timeout_ms: -1 }),
			/Invalid project secret_scan_timeout_ms value/,
		);
	});
});

describe("mergeConfig scalar precedence for disabled/skip_secret_scan/secret_scan_timeout_ms (task 2.3)", () => {
	test("defaults apply when neither scope sets any of the three keys", () => {
		const merged = mergeConfig({}, {});
		assert.equal(merged.disabled, false);
		assert.equal(merged.skipSecretScan, false);
		assert.equal(merged.secretScanTimeoutMs, 5000);
	});

	const cases: Array<{
		name: string;
		global: SandboxYaml;
		project: SandboxYaml;
		expected: Pick<SandboxYaml, "disabled" | "skip_secret_scan" | "secret_scan_timeout_ms">;
	}> = [
		{
			name: "global-only disabled",
			global: { disabled: true },
			project: {},
			expected: { disabled: true },
		},
		{
			name: "project-only disabled",
			global: {},
			project: { disabled: true },
			expected: { disabled: true },
		},
		{
			name: "both set, project wins (disabled)",
			global: { disabled: true },
			project: { disabled: false },
			expected: { disabled: false },
		},
		{
			name: "global-only skip_secret_scan",
			global: { skip_secret_scan: true },
			project: {},
			expected: { skip_secret_scan: true },
		},
		{
			name: "project-only skip_secret_scan",
			global: {},
			project: { skip_secret_scan: true },
			expected: { skip_secret_scan: true },
		},
		{
			name: "both set, project wins (skip_secret_scan)",
			global: { skip_secret_scan: true },
			project: { skip_secret_scan: false },
			expected: { skip_secret_scan: false },
		},
		{
			name: "global-only secret_scan_timeout_ms",
			global: { secret_scan_timeout_ms: 20_000 },
			project: {},
			expected: { secret_scan_timeout_ms: 20_000 },
		},
		{
			name: "project-only secret_scan_timeout_ms",
			global: {},
			project: { secret_scan_timeout_ms: 30_000 },
			expected: { secret_scan_timeout_ms: 30_000 },
		},
		{
			name: "both set, project wins (secret_scan_timeout_ms)",
			global: { secret_scan_timeout_ms: 5000 },
			project: { secret_scan_timeout_ms: 30_000 },
			expected: { secret_scan_timeout_ms: 30_000 },
		},
	];

	for (const c of cases) {
		test(c.name, () => {
			const merged = mergeConfig(c.global, c.project);
			if (c.expected.disabled !== undefined) assert.equal(merged.disabled, c.expected.disabled);
			if (c.expected.skip_secret_scan !== undefined) assert.equal(merged.skipSecretScan, c.expected.skip_secret_scan);
			if (c.expected.secret_scan_timeout_ms !== undefined) {
				assert.equal(merged.secretScanTimeoutMs, c.expected.secret_scan_timeout_ms);
			}
		});
	}
});

describe("patchProjectSandboxYaml (task 2.5)", () => {
	function withTempCwd<T>(fn: (cwd: string) => T): T {
		const cwd = mkdtempSync(join(tmpdir(), "sandbox-patch-cwd-"));
		try {
			return fn(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("creates the project config dir and file when neither exists", () => {
		withTempCwd((cwd) => {
			patchProjectSandboxYaml(cwd, "disabled", true);
			const { yaml } = projectPaths(cwd);
			const written = parseYaml(readFileSync(yaml, "utf-8")) as SandboxYaml;
			assert.equal(written.disabled, true);
		});
	});

	test("preserves every other existing key untouched", () => {
		withTempCwd((cwd) => {
			const { dir, yaml } = projectPaths(cwd);
			mkdirSync(dir, { recursive: true });
			writeFileSync(
				yaml,
				"mounts:\n  - /a:/a:rw\nenv:\n  - FOO=bar\nsecret_paths:\n  - \"*.token\"\n",
				"utf-8",
			);

			patchProjectSandboxYaml(cwd, "skip_secret_scan", true);

			const written = parseYaml(readFileSync(yaml, "utf-8")) as SandboxYaml;
			assert.equal(written.skip_secret_scan, true);
			assert.deepEqual(written.mounts, ["/a:/a:rw"]);
			assert.deepEqual(written.env, ["FOO=bar"]);
			assert.deepEqual(written.secret_paths, ["*.token"]);
		});
	});

	test("only writes to the project scope, never global", () => {
		withTempCwd((cwd) => {
			patchProjectSandboxYaml(cwd, "disabled", true);
			const { dir } = projectPaths(cwd);
			// The project config dir is under cwd's .pi/docker-sandbox, not any
			// global agent directory.
			assert.ok(dir.startsWith(cwd));
		});
	});
});

// Isolate every test below from the real ~/.pi/agent/extensions/docker-sandbox
// by pointing PI_CODING_AGENT_DIR at a scratch directory for the duration of
// this file's run, matching how getAgentDir() itself resolves overrides.
const scratchAgentDir = mkdtempSync(join(tmpdir(), "sandbox-agent-dir-"));
const previousAgentDirEnv = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = scratchAgentDir;
after(() => {
	if (previousAgentDirEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = previousAgentDirEnv;
	rmSync(scratchAgentDir, { recursive: true, force: true });
});

describe("isUnderProtectedConfigDir (task 1.1/1.4)", () => {
	function withTempCwd<T>(fn: (cwd: string) => T): T {
		const cwd = mkdtempSync(join(tmpdir(), "sandbox-protected-cwd-"));
		try {
			return fn(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("matches the project config dir itself", () => {
		withTempCwd((cwd) => {
			assert.equal(isUnderProtectedConfigDir(projectPaths(cwd).dir, cwd), true);
		});
	});

	test("matches a path nested under the project config dir", () => {
		withTempCwd((cwd) => {
			assert.equal(isUnderProtectedConfigDir(projectPaths(cwd).yaml, cwd), true);
			assert.equal(isUnderProtectedConfigDir(join(projectPaths(cwd).dir, "sub/dir"), cwd), true);
		});
	});

	test("matches the global config dir and paths nested under it", () => {
		withTempCwd((cwd) => {
			assert.equal(isUnderProtectedConfigDir(globalPaths().dir, cwd), true);
			assert.equal(isUnderProtectedConfigDir(globalPaths().yaml, cwd), true);
		});
	});

	test("does not match an unrelated path, including a sibling with a shared prefix", () => {
		withTempCwd((cwd) => {
			assert.equal(isUnderProtectedConfigDir(cwd, cwd), false);
			assert.equal(isUnderProtectedConfigDir(join(cwd, ".ssh"), cwd), false);
			// Same string prefix as the protected dir but not actually nested under
			// it (no path separator boundary) - must not false-positive.
			assert.equal(isUnderProtectedConfigDir(`${projectPaths(cwd).dir}-not-nested`, cwd), false);
		});
	});

	test("filters one dropped and one kept mount from the same list, like resolveConfig does", () => {
		withTempCwd((cwd) => {
			const mounts = [
				{ host: "/tmp/a", container: projectPaths(cwd).dir, mode: "rw" as const },
				{ host: "/tmp/b", container: join(cwd, "src"), mode: "rw" as const },
			];
			const kept = mounts.filter((m) => !isUnderProtectedConfigDir(m.container, cwd));
			assert.deepEqual(kept.map((m) => m.container), [join(cwd, "src")]);
		});
	});
});

describe("ensureProjectConfigDir (task 1.3)", () => {
	function withTempCwd<T>(fn: (cwd: string) => T): T {
		const cwd = mkdtempSync(join(tmpdir(), "sandbox-ensure-cwd-"));
		try {
			return fn(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("creates the project config dir when missing", () => {
		withTempCwd((cwd) => {
			const { dir } = projectPaths(cwd);
			assert.equal(existsSync(dir), false);
			ensureProjectConfigDir(cwd);
			assert.equal(existsSync(dir), true);
		});
	});

	test("is a no-op when the directory already exists, including with content", () => {
		withTempCwd((cwd) => {
			const { dir, yaml } = projectPaths(cwd);
			mkdirSync(dir, { recursive: true });
			writeFileSync(yaml, "disabled: true\n", "utf-8");
			ensureProjectConfigDir(cwd);
			assert.equal(readFileSync(yaml, "utf-8"), "disabled: true\n");
		});
	});
});

describe("global config dir is ready before resolveConfig runs (task 2.3)", () => {
	test("ensureDefaultDockerfile creates the global config dir", () => {
		const { dir } = globalPaths();
		// Freshly pointed at scratchAgentDir above; nothing has created it yet.
		assert.equal(existsSync(dir), false);
		ensureDefaultDockerfile();
		assert.equal(existsSync(dir), true);
	});
});

describe("env $(command) entries", () => {
	test("value is the command's stdout with trailing newlines stripped", () => {
		const merged = mergeConfig({ env: ["FOO=$(printf 'abc\n\n')"] }, {});
		assert.ok(merged.env.includes("FOO=abc"));
	});

	test("literal values containing '=' and no $() wrapper stay verbatim", () => {
		const merged = mergeConfig({ env: ["FOO=a=b", "BAR=$HOME", "BAZ=x$(echo y)"] }, {});
		assert.ok(merged.env.includes("FOO=a=b"));
		assert.ok(merged.env.includes("BAR=$HOME"));
		assert.ok(merged.env.includes("BAZ=x$(echo y)"));
	});

	test("project command entry overrides global by name", () => {
		const merged = mergeConfig({ env: ["T=old"] }, { env: ["T=$(echo new)"] });
		assert.ok(merged.env.includes("T=new"));
		assert.ok(!merged.env.includes("T=old"));
	});

	test("failing command throws naming the variable", () => {
		assert.throws(() => mergeConfig({ env: ["T=$(echo boom >&2; exit 3)"] }, {}), /env T: command .* failed: boom/);
	});
});
