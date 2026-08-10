## 1. Reorder sandbox_edit around approval

- [ ] 1.1 In `sandbox_edit`'s `execute`, move the `previous`/`readFileSync`/`unifiedDiff` computation to happen immediately after the project-Dockerfile validation check and before the `approveMutation` call (currently it happens after approval)
- [ ] 1.2 Interpolate the computed `diff` into the confirmation body string passed to `approveMutation`, appended after the existing question text (e.g. separated by a blank line), for both the dockerfile and yaml cases
- [ ] 1.3 Remove the now-redundant second computation of `previous`/`diff` after approval; reuse the single pre-approval values for the post-write result text (both the success path and the write-succeeded-but-relaunch-failed path)
- [ ] 1.4 Confirm the `mkdirSync` for a not-yet-existing scope directory still only runs after approval (unchanged), and that reading `previous` before that `mkdirSync` still correctly treats a missing directory/file as empty previous contents

## 2. Verification

- [ ] 2.1 Manually trigger `sandbox_edit` for the global yaml with a small content change and confirm the diff appears in the confirm dialog body before answering
- [ ] 2.2 Decline the confirm dialog and confirm the target file is unchanged on disk and no diff appears anywhere except the decline message
- [ ] 2.3 Approve the confirm dialog and confirm the diff still appears in the final tool result text (transcript), matching what was shown in the prompt
- [ ] 2.4 Trigger `sandbox_edit` against a file that does not yet exist (e.g. first-ever project yaml) and confirm the confirm-dialog diff shows the new contents as all-added lines
- [ ] 2.5 Force a relaunch/rebuild failure after approval (e.g. temporarily invalid Dockerfile content for the project scope, or an unreachable image) and confirm the diff is still present in the resulting error text
- [ ] 2.6 Re-run in headless mode and confirm the hard-decline still happens with no diff computed and no file written
