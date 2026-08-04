## 1. index.ts: sequential execution mode

- [ ] 1.1 Add `executionMode: "sequential"` to the `sandbox_edit` tool registration in `docker-sandbox/index.ts`
- [ ] 1.2 Add `executionMode: "sequential"` to the `sandbox_reload` tool registration in `docker-sandbox/index.ts`
- [ ] 1.3 Confirm `sandbox_view`'s registration is left unchanged (no `executionMode`)

## 2. Docs

- [ ] 2.1 Mention in `docker-sandbox/README.md` (approval section, if present) that `sandbox_edit`/`sandbox_reload` run sequentially within a batch so concurrent approval-gated calls don't race each other's confirm dialogs

## 3. Verification

- [ ] 3.1 Type-check / smoke-test that the extension still registers all tools and runs end-to-end (no regression in registration or execution)
- [ ] 3.2 Manually or via reasoning confirm: a turn with two `sandbox_edit` calls no longer leaves a second confirm dialog un-rendered — the model's batch is scheduled one call at a time
- [ ] 3.3 Confirm `sandbox_view` batched with unrelated tools is unaffected (still eligible for concurrent execution when no `sandbox_edit`/`sandbox_reload` call is present in that batch)
