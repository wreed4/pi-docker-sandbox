## 1. Implementation

- [ ] 1.1 Add `.secrets/` to `DEFAULT_SECRET_PATTERNS` in `docker-sandbox/secrets.ts`, next to `.ssh/`.
- [ ] 1.2 Update `docker-sandbox/README.md`'s documented default pattern list to include `.secrets/`.

## 2. Tests

- [ ] 2.1 In `docker-sandbox/secrets.test.ts`, add a `matchesPattern` case for `.secrets/` (matches `[".secrets"]` as a dir, not as a file), alongside the existing `.ssh/` case.
- [ ] 2.2 In the `scanSecretPaths` fixture, add a `.secrets/` directory with a file inside it, and assert it is masked as `"dir"` and its contents are not separately listed — mirroring the existing `.ssh/` assertions.

## 3. Verification

- [ ] 3.1 Run the `docker-sandbox` test suite and confirm it passes, including the new `.secrets/` cases.
