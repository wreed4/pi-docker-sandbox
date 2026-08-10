## MODIFIED Requirements

### Requirement: Edit reports a diff of the change
When a `sandbox_edit` is invoked, the tool SHALL compute a line-level diff between the previous contents (empty if the file did not exist) and the new contents *before* requesting user approval, and SHALL include that diff in the approval confirmation prompt shown to the user. When the edit is approved and applied, the tool SHALL also include the same diff in its result, so the change is visible both at the approval decision point and in the durable record. The diff SHALL be included on both the success result and any result where the write succeeded but the subsequent relaunch or rebuild failed.

#### Scenario: Diff shown in the approval prompt before the file is written
- **WHEN** a `sandbox_edit` is invoked in interactive mode
- **THEN** the confirm dialog body includes a line-level diff of the pending change, and the target file is not written until the user approves that dialog

#### Scenario: Successful edit shows a diff
- **WHEN** a `sandbox_edit` is approved and the file is written and the relaunch/rebuild succeeds
- **THEN** the tool result includes a line-level diff of the changed contents (added and removed lines)

#### Scenario: Edit of a previously non-existent file shows additions
- **WHEN** a `sandbox_edit` writes a file that did not previously exist
- **THEN** the diff presented in both the approval prompt and the result shows the new contents as added lines

#### Scenario: Relaunch failure still shows the diff
- **WHEN** a `sandbox_edit` writes the file successfully but the subsequent relaunch or rebuild fails
- **THEN** the tool returns an error result that still includes the diff of what was written

#### Scenario: Declined edit never writes the file
- **WHEN** the user is shown the diff in the approval prompt and declines
- **THEN** the tool returns without writing the file, and no diff appears in a result other than the decline message
