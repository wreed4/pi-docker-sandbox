/**
 * Secret-path pattern matching and project-tree scanning for sandbox mount
 * masking. See the `docker-sandbox-secret-masking` capability spec.
 *
 * Patterns are gitignore-lite, not full gitignore syntax:
 *   - A trailing "/" restricts the match to directories (e.g. ".ssh/").
 *   - "*" is a single-path-segment wildcard (no "**", no character classes).
 *   - A pattern with no "/" matches by basename alone, at any depth.
 *   - A pattern with one or more "/" matches that path suffix at any depth
 *     (e.g. ".docker/config.json" matches both "<root>/.docker/config.json"
 *     and "<root>/nested/.docker/config.json").
 */

import { type Dirent, readdirSync } from "node:fs";
import { join } from "node:path";
import type { SecretMask } from "./docker.ts";

/**
 * Directories never descended into during the secret-path scan. This is a
 * performance/noise bound (skip vendor and build output, not the user's own
 * files), not a security boundary — matches are simply never looked for
 * inside these, in either direction.
 */
export const SCAN_SKIP_DIRS: ReadonlySet<string> = new Set([
	".git",
	"node_modules",
	".venv",
	"vendor",
	"dist",
	"build",
	"target",
	".next",
]);

/**
 * Default secret-like path patterns, masked in every sandbox with no
 * `sandbox.yaml` configuration required. Curated, not exhaustive — extend
 * with `secret_paths`, exempt with `allow_secret_paths` (see the
 * `docker-sandbox-config` capability).
 */
export const DEFAULT_SECRET_PATTERNS: readonly string[] = [
	".env",
	".env.*",
	".ssh/",
	".secrets/",
	"id_rsa*",
	"id_ed25519*",
	"id_ecdsa*",
	"*.pem",
	"*.key",
	".aws/",
	".gcp/",
	".npmrc",
	".netrc",
	".pypirc",
	".docker/config.json",
	"*.p12",
	"*.pfx",
	"credentials.json",
	"secrets.yml",
	"secrets.yaml",
];

/**
 * Basename suffixes that make a `.env.*`-matching file a safe, checked-in
 * template rather than a real secret. This exception applies ONLY to the
 * built-in default pattern `.env.*` — an explicit `secret_paths` entry of
 * `.env.*` (or anything else) is never subject to it.
 */
const ENV_TEMPLATE_SUFFIXES = [".example", ".sample", ".template", ".dist"];

function isDefaultEnvTemplateException(pattern: string, basename: string): boolean {
	return pattern === ".env.*" && ENV_TEMPLATE_SUFFIXES.some((suffix) => basename.endsWith(suffix));
}

interface ParsedPattern {
	/** Path segments to match against the tail of the candidate's relative path. */
	segments: string[];
	/** Whether the pattern only matches directories (trailing "/" in the source). */
	dirOnly: boolean;
	/** Original pattern string, needed for the env-template exception check. */
	raw: string;
}

function parsePattern(pattern: string): ParsedPattern {
	const dirOnly = pattern.endsWith("/");
	const body = dirOnly ? pattern.slice(0, -1) : pattern;
	const segments = body.split("/").filter((s) => s.length > 0);
	return { segments, dirOnly, raw: pattern };
}

/** Turn one glob segment ("*" wildcard only) into an anchored RegExp. */
function globSegmentToRegExp(segment: string): RegExp {
	const escaped = segment.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
	return new RegExp(`^${escaped}$`);
}

/**
 * Whether `relSegments` (path segments relative to the scan root) matches
 * `pattern`, given whether the candidate is a directory.
 */
export function matchesPattern(relSegments: string[], isDir: boolean, pattern: string): boolean {
	const parsed = parsePattern(pattern);
	if (parsed.dirOnly && !isDir) return false;
	if (relSegments.length < parsed.segments.length) return false;
	const basename = relSegments[relSegments.length - 1];
	if (isDefaultEnvTemplateException(parsed.raw, basename)) return false;
	const tail = relSegments.slice(relSegments.length - parsed.segments.length);
	return tail.every((seg, i) => globSegmentToRegExp(parsed.segments[i]).test(seg));
}

/** Whether any pattern in `patterns` matches this candidate. */
export function matchesAnyPattern(relSegments: string[], isDir: boolean, patterns: readonly string[]): boolean {
	return patterns.some((p) => matchesPattern(relSegments, isDir, p));
}

/**
 * Compute the effective secret-path pattern set: built-in defaults plus
 * `secret_paths` (already unioned across global+project scope by the
 * caller), minus anything in `allowSecretPaths` (likewise pre-unioned).
 * Deduplicated; order is not significant to matching.
 */
export function effectiveSecretPatterns(secretPaths: string[], allowSecretPaths: string[]): string[] {
	const allowed = new Set(allowSecretPaths);
	const combined = new Set<string>([...DEFAULT_SECRET_PATTERNS, ...secretPaths]);
	return [...combined].filter((p) => !allowed.has(p));
}

export interface ScanSecretPathsOptions {
	/**
	 * Wall-clock budget for the whole scan, in milliseconds. `0` or `undefined`
	 * means unbounded (today's behavior). See the `docker-sandbox-scan-budget`
	 * capability.
	 */
	timeoutMs?: number;
	/** Clock used to check the deadline. Defaults to `Date.now`; overridable in tests. */
	now?: () => number;
}

export interface ScanSecretPathsResult {
	masks: SecretMask[];
	/**
	 * `true` when the wall-clock timeout elapsed before the walk finished. A
	 * truncated result's `masks` is always `[]` — the matches found before the
	 * timeout are never a safe substitute for a complete scan, so the caller
	 * can never mistake a partial list for a complete one.
	 */
	truncated: boolean;
}

/** How often (in scanned entries) the deadline is re-checked inside one directory's loop. */
const DEADLINE_CHECK_INTERVAL = 256;

/**
 * Walk `root` recursively and return every path matching `patterns`, tagged
 * by kind (`"dir"` for directories, `"file"` for anything else, including
 * symlinks). Directories in `SCAN_SKIP_DIRS`, and the contents of any
 * already-matched (about to be fully masked) directory, are never descended
 * into. Symlinks are matched by their own directory-entry type — `readdirSync`
 * with `withFileTypes` reports the entry itself, never following it — so a
 * symlink named `.env` is masked at that path regardless of its target.
 *
 * Bounded by `opts.timeoutMs` (wall-clock, `0`/`undefined` = unbounded). The
 * deadline is checked at the top of every recursive `walk()` call — bounding
 * deep recursion — and every `DEADLINE_CHECK_INTERVAL` entries inside a
 * single directory's loop — bounding one very large flat directory that
 * never recurses. Once tripped, every subsequent `walk()` call short-circuits
 * immediately without another `readdirSync`, and the result is truncated:
 * `{ masks: [], truncated: true }`, never the partial matches found so far.
 */
export function scanSecretPaths(
	root: string,
	patterns: readonly string[],
	opts?: ScanSecretPathsOptions,
): ScanSecretPathsResult {
	if (patterns.length === 0) return { masks: [], truncated: false };
	const now = opts?.now ?? Date.now;
	const timeoutMs = opts?.timeoutMs ?? 0;
	const deadline = timeoutMs > 0 ? now() + timeoutMs : Number.POSITIVE_INFINITY;
	const masks: SecretMask[] = [];
	let truncated = false;

	function walk(dir: string, relSegments: string[]): void {
		if (truncated) return;
		if (now() >= deadline) {
			truncated = true;
			return;
		}
		let entries: Dirent[];
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return; // unreadable directory: skip rather than fail the whole scan
		}
		for (let i = 0; i < entries.length; i++) {
			if (i % DEADLINE_CHECK_INTERVAL === 0 && now() >= deadline) {
				truncated = true;
				return;
			}
			const entry = entries[i];
			const isDir = entry.isDirectory();
			const childRel = [...relSegments, entry.name];
			if (isDir && SCAN_SKIP_DIRS.has(entry.name)) continue; // never descend into vendor dirs
			if (matchesAnyPattern(childRel, isDir, patterns)) {
				masks.push({ container: join(root, ...childRel), kind: isDir ? "dir" : "file" });
				continue; // a masked directory fully shadows its contents; no need to scan inside it
			}
			if (isDir) {
				walk(join(dir, entry.name), childRel);
				if (truncated) return;
			}
		}
	}

	walk(root, []);
	return truncated ? { masks: [], truncated: true } : { masks, truncated: false };
}
