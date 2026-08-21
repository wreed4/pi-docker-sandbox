## Why

`secrets.yml`/`secrets.yaml` are in the default secret-path pattern set, but a `.secrets/` directory — a common convention for stashing local credential files — is not, so it is fully readable inside the sandbox by default with no config required to close the gap.

## What Changes

- Add `.secrets/` to `DEFAULT_SECRET_PATTERNS` (`docker-sandbox/secrets.ts`), masked as a directory (empty read-only `tmpfs`) the same way `.ssh/` already is.
- Update the pattern-matching test coverage (`docker-sandbox/secrets.test.ts`) and the scan fixture to cover a `.secrets/` directory.
- Update `docker-sandbox/README.md`'s documented default pattern list.

## Capabilities

### Modified Capabilities
- `docker-sandbox-secret-masking`: the default secret-path pattern list requirement gains `.secrets/` as a built-in default, masked as a directory.

## Impact

- `docker-sandbox/secrets.ts`: one new entry in `DEFAULT_SECRET_PATTERNS`.
- `docker-sandbox/secrets.test.ts`: new match/no-match case for `.secrets/`, plus a `scanSecretPaths` fixture asserting it's masked as a directory without descending into it.
- `docker-sandbox/README.md`: documented default pattern list updated.
- No changes to `docker-sandbox/config.ts`, `docker-sandbox/docker.ts`, or `docker-sandbox/index.ts` — the existing directory-masking mechanism already handles any pattern ending in `/`.
