import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { parse as parseYaml } from "yaml";
import { mergeConfig, patchProjectSandboxYaml, projectPaths, type SandboxYaml, validateScanBudgetKeys } from "./config.ts";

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
