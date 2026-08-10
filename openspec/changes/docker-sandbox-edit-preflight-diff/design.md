## Context

See proposal.md - Why. `sandbox_edit`'s `execute` currently: validates a project Dockerfile if applicable → calls `approveMutation` (which shows `ctx.ui.confirm(title, body)` with a generic body) → on approval, reads the previous contents, computes `unifiedDiff`, writes the file, rebuilds/relaunches, and only then returns the diff in the result text. `approveMutation` and `unifiedDiff` are existing helpers in `docker-sandbox/index.ts`; `ctx.ui.confirm(title: string, body: string)` renders a plain-text body to the user before returning the boolean decision.

## Goals / Non-Goals

**Goals:**
- The user sees the actual diff of the pending change inside the approval prompt, before approving or declining.
- No change to what happens after approval (write → rebuild/relaunch → result text with diff), and no change to headless or validation-failure behavior.

**Non-Goals:**
- Not changing `unifiedDiff`'s algorithm or output format.
- Not adding diff preview to `sandbox_reload` (no file content changes there).
- Not persisting or caching the diff between the confirm call and the write (it's recomputed identically, cheap for these small config files — no need to thread it through).

## Decisions

- **Compute the diff before calling `approveMutation`, using the same `previous`/`unifiedDiff` logic already used post-write, and append it to the confirmation body string.** Alternative considered: pass the diff as a separate argument to a new `ctx.ui.confirm`-like API with structured sections — rejected because `ctx.ui.confirm` only takes a plain string body and there's no need for a new UI primitive to fix an ordering bug.
- **Keep the existing post-write diff in the result text unchanged.** The confirm body is shown only to the interactive user in the moment; the tool result text is what ends up in the transcript/context for the agent and for any later review. Keeping both means the diff is visible at both the decision point and in the durable record.
- **Read the previous file contents once, before approval, and reuse that single read for both the confirm body and the post-write result** rather than reading twice. The file cannot change between the confirm call and the write in this single-threaded flow (no other writer touches these paths mid-call), so a single read is safe and avoids a redundant `readFileSync`.

## Risks / Trade-offs

- [Confirm body grows large for a big rewritten Dockerfile] → Acceptable: these are small, human-curated config files (same justification already accepted for the O(n·m) LCS diff itself in the prior `docker-sandbox-edit-diff` change).
- [Moving the read earlier means the directory-creation `mkdirSync` for a brand-new scope now happens strictly after approval, same as before] → No behavior change: the read uses `existsSync`/`readFileSync` guarded by `existsSync`, which tolerates a missing directory/file (treated as empty previous contents), so no `mkdirSync` needs to move.
