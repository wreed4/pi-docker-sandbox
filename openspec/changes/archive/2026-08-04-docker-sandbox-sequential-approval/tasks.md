## 1. index.ts: sequential execution mode

- [x] 1.1 Add `executionMode: "sequential"` to the `sandbox_edit` tool registration in `docker-sandbox/index.ts`
- [x] 1.2 Add `executionMode: "sequential"` to the `sandbox_reload` tool registration in `docker-sandbox/index.ts`
- [x] 1.3 Confirm `sandbox_view`'s registration is left unchanged (no `executionMode`)

## 2. Docs

- [x] 2.1 Mention in `docker-sandbox/README.md` (approval section, if present) that `sandbox_edit`/`sandbox_reload` run sequentially within a batch so concurrent approval-gated calls don't race each other's confirm dialogs

## 3. Verification

- [x] 3.1 Type-check / smoke-test that the extension still registers all tools and runs end-to-end (no regression in registration or execution) — verified by mounting the real `@earendil-works/pi-coding-agent` SDK read-only and running `tsc` against `index.ts`: the change adds zero new type errors (2 pre-existing, unrelated `details`-missing errors are identical on `HEAD`)
- [x] 3.2 Manually or via reasoning confirm: a turn with two `sandbox_edit` calls no longer leaves a second confirm dialog un-rendered — the model's batch is scheduled one call at a time — confirmed by reading `pi-agent-core`'s compiled `agent-loop.js`: `executeToolCalls` sets `hasSequentialToolCall` if any tool call in the batch resolves to a tool with `executionMode === "sequential"`, and routes the whole batch through `executeToolCallsSequential`, which `for`-loops and fully awaits each call's prepare+execute+finalize before starting the next
- [x] 3.3 Confirm `sandbox_view` batched with unrelated tools is unaffected (still eligible for concurrent execution when no `sandbox_edit`/`sandbox_reload` call is present in that batch) — `sandbox_view` has no `executionMode` field, so `hasSequentialToolCall` stays false for batches that don't include `sandbox_edit`/`sandbox_reload`
