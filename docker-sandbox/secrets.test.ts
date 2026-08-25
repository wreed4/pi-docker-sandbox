import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import {
	DEFAULT_SECRET_PATTERNS,
	effectiveSecretPatterns,
	matchesPattern,
	scanSecretPaths,
} from "./secrets.ts";

describe("matchesPattern", () => {
	// Task 1.3: every default pattern gets at least one matching and one
	// non-matching example.
	const cases: Array<{ pattern: string; match: [string[], boolean]; noMatch: [string[], boolean] }> = [
		{ pattern: ".env", match: [[".env"], false], noMatch: [[".env.local"], false] },
		{ pattern: ".env.*", match: [[".env.local"], false], noMatch: [[".env"], false] },
		{ pattern: ".ssh/", match: [[".ssh"], true], noMatch: [[".ssh"], false] },
		{ pattern: ".secrets/", match: [[".secrets"], true], noMatch: [[".secrets"], false] },
		{ pattern: "id_rsa*", match: [["id_rsa"], false], noMatch: [["id_ecdsa"], false] },
		{ pattern: "id_ed25519*", match: [["id_ed25519.pub"], false], noMatch: [["id_rsa"], false] },
		{ pattern: "id_ecdsa*", match: [["id_ecdsa"], false], noMatch: [["id_rsa"], false] },
		{ pattern: "*.pem", match: [["server.pem"], false], noMatch: [["server.crt"], false] },
		{ pattern: "*.key", match: [["private.key"], false], noMatch: [["public.pub"], false] },
		{ pattern: ".aws/", match: [[".aws"], true], noMatch: [[".aws"], false] },
		{ pattern: ".gcp/", match: [[".gcp"], true], noMatch: [[".gcp"], false] },
		{ pattern: ".npmrc", match: [[".npmrc"], false], noMatch: [[".yarnrc"], false] },
		{ pattern: ".netrc", match: [[".netrc"], false], noMatch: [[".npmrc"], false] },
		{ pattern: ".pypirc", match: [[".pypirc"], false], noMatch: [[".npmrc"], false] },
		{
			pattern: ".docker/config.json",
			match: [[".docker", "config.json"], false],
			noMatch: [[".docker", "daemon.json"], false],
		},
		{ pattern: "*.p12", match: [["cert.p12"], false], noMatch: [["cert.pfx"], false] },
		{ pattern: "*.pfx", match: [["cert.pfx"], false], noMatch: [["cert.p12"], false] },
		{ pattern: "credentials.json", match: [["credentials.json"], false], noMatch: [["credentials.yaml"], false] },
		{ pattern: "secrets.yml", match: [["secrets.yml"], false], noMatch: [["secrets.yaml"], false] },
		{ pattern: "secrets.yaml", match: [["secrets.yaml"], false], noMatch: [["secrets.yml"], false] },
	];

	for (const { pattern, match, noMatch } of cases) {
		test(`"${pattern}" matches its example`, () => {
			assert.equal(matchesPattern(match[0], match[1], pattern), true);
		});
		test(`"${pattern}" does not match its counter-example`, () => {
			assert.equal(matchesPattern(noMatch[0], noMatch[1], pattern), false);
		});
	}

	test("every DEFAULT_SECRET_PATTERNS entry is covered by a case above", () => {
		const covered = new Set(cases.map((c) => c.pattern));
		for (const p of DEFAULT_SECRET_PATTERNS) assert.ok(covered.has(p), `missing coverage for default pattern ${p}`);
	});

	// .env.* template exception: applies only to the built-in default pattern,
	// not to an identical explicit secret_paths entry.
	for (const safe of [".env.example", ".env.sample", ".env.template", ".env.dist"]) {
		test(`".env.*" default does not match template file ${safe}`, () => {
			assert.equal(matchesPattern([safe], false, ".env.*"), false);
		});
	}
	test('".env.*" still matches a real, non-template env file', () => {
		assert.equal(matchesPattern([".env.production"], false, ".env.*"), true);
	});
	test("recursive match: pattern with no slash matches at any depth", () => {
		assert.equal(matchesPattern(["packages", "api", ".env"], false, ".env"), true);
	});
	test("dir-only pattern never matches a file", () => {
		assert.equal(matchesPattern([".ssh"], false, ".ssh/"), false);
	});
});

describe("effectiveSecretPatterns", () => {
	test("adds secret_paths on top of the defaults", () => {
		const result = effectiveSecretPatterns(["*.token"], []);
		assert.ok(result.includes("*.token"));
		assert.ok(result.includes(".env"));
	});

	test("allow_secret_paths removes a pattern, including a built-in default", () => {
		const result = effectiveSecretPatterns([], [".env"]);
		assert.ok(!result.includes(".env"));
		assert.ok(result.includes(".env.*")); // only the allowed pattern is removed
	});

	test("deduplicates across the combined set", () => {
		const result = effectiveSecretPatterns([".env"], []);
		assert.equal(result.filter((p) => p === ".env").length, 1);
	});
});

describe("scanSecretPaths", () => {
	const root = mkdtempSync(join(tmpdir(), "secret-mask-scan-"));
	after(() => rmSync(root, { recursive: true, force: true }));

	// Root-level secret and template files.
	writeFileSync(join(root, ".env"), "SECRET=1");
	writeFileSync(join(root, ".env.example"), "SECRET=changeme");
	// Nested secret (task 3.3: "nested match under an allowed subdirectory" —
	// a match found below the scan root, not just at top level).
	mkdirSync(join(root, "packages", "api"), { recursive: true });
	writeFileSync(join(root, "packages", "api", ".env"), "SECRET=2");
	// A masked directory.
	mkdirSync(join(root, ".ssh"), { recursive: true });
	writeFileSync(join(root, ".ssh", "id_rsa"), "not-a-real-key");
	// A second masked directory, matched by a different default pattern.
	mkdirSync(join(root, ".secrets"), { recursive: true });
	writeFileSync(join(root, ".secrets", "token"), "not-a-real-token");
	// A vendor dir that must never be descended into, even though it contains
	// a filename that would otherwise match.
	mkdirSync(join(root, "node_modules", "some-pkg"), { recursive: true });
	writeFileSync(join(root, "node_modules", "some-pkg", ".env"), "SECRET=vendor");
	// A two-segment pattern match alongside a sibling that must stay visible.
	mkdirSync(join(root, ".docker"), { recursive: true });
	writeFileSync(join(root, ".docker", "config.json"), "{}");
	writeFileSync(join(root, ".docker", "daemon.json"), "{}");
	// A symlink named like a secret, pointing outside the scan root.
	symlinkSync("/etc/hostname", join(root, "id_ed25519"));

	const patterns = effectiveSecretPatterns([], []);
	const { masks, truncated } = scanSecretPaths(root, patterns);
	const byPath = new Map(masks.map((m) => [m.container, m.kind]));

	test("an unbounded scan is never truncated", () => {
		assert.equal(truncated, false);
	});

	test("masks the root .env file", () => {
		assert.equal(byPath.get(join(root, ".env")), "file");
	});

	test("does not mask the .env.example template", () => {
		assert.ok(!byPath.has(join(root, ".env.example")));
	});

	test("masks a nested .env file at any depth", () => {
		assert.equal(byPath.get(join(root, "packages", "api", ".env")), "file");
	});

	test("masks .ssh/ as a directory, once, without descending into it", () => {
		assert.equal(byPath.get(join(root, ".ssh")), "dir");
		assert.ok(!byPath.has(join(root, ".ssh", "id_rsa")), "must not separately mask contents of a masked directory");
	});

	test("masks .secrets/ as a directory, once, without descending into it", () => {
		assert.equal(byPath.get(join(root, ".secrets")), "dir");
		assert.ok(
			!byPath.has(join(root, ".secrets", "token")),
			"must not separately mask contents of a masked directory",
		);
	});

	test("never descends into node_modules, so its .env is not found", () => {
		assert.ok(!byPath.has(join(root, "node_modules", "some-pkg", ".env")));
	});

	test("masks only the matched file inside .docker/, not its sibling", () => {
		assert.equal(byPath.get(join(root, ".docker", "config.json")), "file");
		assert.ok(!byPath.has(join(root, ".docker", "daemon.json")));
	});

	test("masks a symlink by its own name, as a file, without following it", () => {
		assert.equal(byPath.get(join(root, "id_ed25519")), "file");
	});

	test("returns no masks when the pattern set is empty", () => {
		assert.deepEqual(scanSecretPaths(root, []), { masks: [], truncated: false });
	});
});

describe("scanSecretPaths timeout and truncation (task 1.3/1.4, docker-sandbox-scan-budget)", () => {
	// Its own small fixture, independent of the "scanSecretPaths" describe
	// block above (whose `root`/`patterns` are local to that callback).
	const root = mkdtempSync(join(tmpdir(), "secret-mask-budget-"));
	after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, ".env"), "SECRET=1");
	const patterns = effectiveSecretPatterns([], []);

	// A separate, slightly larger (but still small) real-clock fixture: many
	// subdirectories force many real readdirSync syscalls, so the walk
	// reliably takes a fraction of a millisecond to a few milliseconds of
	// *real* wall-clock time — long enough that a 1ms real-clock timeout
	// (task 5.2, no fake `now`) trips deterministically, without needing a
	// huge fixture or any real sleeping.
	const slowerRoot = mkdtempSync(join(tmpdir(), "secret-mask-budget-real-"));
	after(() => rmSync(slowerRoot, { recursive: true, force: true }));
	for (let i = 0; i < 300; i++) {
		const dir = join(slowerRoot, `d${i}`);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "f.txt"), "");
	}
	writeFileSync(join(slowerRoot, ".env"), "SECRET=1");

	// Fake-clock tests: no real sleeping, no huge fixture. `now` is a stepping
	// function so every deadline check advances the clock deterministically.
	function steppingClock(stepMs: number): () => number {
		let t = 0;
		return () => {
			const current = t;
			t += stepMs;
			return current;
		};
	}

	test("trips on deep recursion (deadline checked at the top of walk())", () => {
		const root = mkdtempSync(join(tmpdir(), "secret-mask-deep-"));
		try {
			// A chain of nested single-child directories, deep enough that the
			// fake clock (advancing 1ms per walk()-entry) exceeds a 5ms budget
			// long before the bottom is reached.
			let dir = root;
			for (let i = 0; i < 50; i++) {
				dir = join(dir, `d${i}`);
				mkdirSync(dir, { recursive: true });
			}
			writeFileSync(join(dir, ".env"), "SECRET=1");

			const result = scanSecretPaths(root, effectiveSecretPatterns([], []), {
				timeoutMs: 5,
				now: steppingClock(1),
			});
			assert.deepEqual(result, { masks: [], truncated: true });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("trips inside one large flat directory (every ~256 entries, not just once per directory)", () => {
		const root = mkdtempSync(join(tmpdir(), "secret-mask-flat-"));
		try {
			// A single flat directory with more than DEADLINE_CHECK_INTERVAL (256)
			// entries. The fake clock only advances a meaningful amount every 256th
			// check, so tripping here proves the mid-loop check fires, not just the
			// top-of-walk() check (which only runs once for this directory).
			for (let i = 0; i < 1000; i++) {
				writeFileSync(join(root, `file-${i}.txt`), "");
			}
			let calls = 0;
			const now = () => {
				calls++;
				// Only cross the deadline once the mid-loop check has fired at least
				// once (i.e. after more than 256 entries have been scanned).
				return calls > 2 ? 100 : 0;
			};
			const result = scanSecretPaths(root, effectiveSecretPatterns([], []), { timeoutMs: 10, now });
			assert.deepEqual(result, { masks: [], truncated: true });
			// The loop must not have scanned all 1000 entries before tripping.
			assert.ok(calls < 1000, `expected the mid-loop check to trip before scanning all entries, checked ${calls} times`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("a near-zero real-clock timeout truncates a real (small) fixture", () => {
		// Real-clock smoke test (task 5.2): no fake clock, no fake fixture size —
		// just a genuinely tiny (1ms) budget against `slowerRoot`.
		const result = scanSecretPaths(slowerRoot, patterns, { timeoutMs: 1 });
		assert.equal(result.truncated, true);
		assert.deepEqual(result.masks, []);
	});

	test("timeoutMs: 0 is unbounded and behaves exactly as today", () => {
		const result = scanSecretPaths(root, patterns, { timeoutMs: 0 });
		assert.equal(result.truncated, false);
		assert.equal(result.masks.length, 1);
		assert.equal(result.masks[0].container, join(root, ".env"));
	});

	test("omitting opts entirely is unbounded and behaves exactly as today", () => {
		const result = scanSecretPaths(root, patterns);
		assert.equal(result.truncated, false);
		assert.equal(result.masks.length, 1);
		assert.equal(result.masks[0].container, join(root, ".env"));
	});
});

describe("scanSecretPaths performance (task 3.2 sanity check)", () => {
	// A large, moderately nested vendor tree: if the scanner ever descended into
	// a SCAN_SKIP_DIRS entry, this would cost thousands of extra readdir calls
	// and comparisons. A generous wall-clock bound catches that regression
	// class without being a precise (flaky) benchmark.
	const root = mkdtempSync(join(tmpdir(), "secret-mask-perf-"));
	after(() => rmSync(root, { recursive: true, force: true }));

	for (let pkg = 0; pkg < 5; pkg++) {
		const pkgDir = join(root, "node_modules", `pkg-${pkg}`);
		mkdirSync(pkgDir, { recursive: true });
		for (let i = 0; i < 2000; i++) {
			writeFileSync(join(pkgDir, `file-${i}.js`), "");
		}
	}
	writeFileSync(join(root, ".env"), "SECRET=1");

	test("skips a large vendor tree quickly and still finds the real match", () => {
		const start = Date.now();
		const { masks, truncated } = scanSecretPaths(root, effectiveSecretPatterns([], []));
		const elapsedMs = Date.now() - start;
		assert.ok(elapsedMs < 2000, `expected the scan to skip node_modules quickly, took ${elapsedMs}ms`);
		assert.equal(truncated, false);
		assert.equal(masks.length, 1);
		assert.equal(masks[0].container, join(root, ".env"));
	});
});
