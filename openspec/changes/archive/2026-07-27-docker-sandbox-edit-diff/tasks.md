## 1. Diff support in sandbox_edit

- [x] 1.1 Add a self-contained line-level (LCS) unified-diff helper in `docker-sandbox/index.ts`
- [x] 1.2 In `sandbox_edit`, capture previous file contents (empty if missing) before writing and compute the diff
- [x] 1.3 Include the diff in the success result text
- [x] 1.4 Include the diff in the write-succeeded-but-relaunch-failed error result text

## 2. Stop leaking host paths / filenames

- [x] 2.1 Change `sandbox_view` section headers to conceptual labels (scope + kind) instead of absolute paths
- [x] 2.2 Change `sandbox_edit` result/approval messages to conceptual wording ("Updated the <scope> <file>…") instead of absolute paths
- [x] 2.3 Remove literal filenames (`Dockerfile.sandbox`, `sandbox.yaml`) from tool descriptions, prompt guidelines, and parameter descriptions across `sandbox_view`, `sandbox_edit`, and `sandbox_reload`

## 3. Verification

- [x] 3.1 Confirm `target` and helpers are still referenced and the module parses
