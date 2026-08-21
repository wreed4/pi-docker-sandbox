## Context

`DEFAULT_SECRET_PATTERNS` in `docker-sandbox/secrets.ts` is a flat array of gitignore-lite glob patterns consumed by `matchesPattern`/`scanSecretPaths`. A trailing `/` already marks a pattern as directory-only (see `.ssh/`, `.aws/`, `.gcp/`), and `scanSecretPaths` masks a matched directory as a single `tmpfs` mount without descending into it. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- Mask a root-or-nested `.secrets/` directory by default, using the existing directory-pattern mechanism.

**Non-Goals:**
- No change to matching semantics, scan behavior, or the mount-layer masking mechanism — `.secrets/` reuses the same code path as `.ssh/`.

## Decisions

- Add `.secrets/` as a new literal entry in `DEFAULT_SECRET_PATTERNS`, placed next to `.ssh/` since both are dir-only default patterns. No new code path: the trailing slash already routes it through the directory-masking branch of `scanSecretPaths`.
- Alternative considered: a broader glob like `*secrets*/` to also catch variants (`my-secrets/`, `secrets/`). Rejected as over-broad for a default (risk of masking legitimate directories); users needing that can add it via `secret_paths`.

## Risks / Trade-offs

- [A project already has a tracked `.secrets/` directory it expects to read inside the sandbox] → mitigated by `allow_secret_paths: [".secrets/"]`, same escape hatch as every other default pattern.
