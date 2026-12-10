# AXON Code, D56 part 2 (2026-12-10). Includes everything from part 1.

## Added
- Restore points: save, compare with now, return. Returning saves the present state first. Up to 20 per project.
- A restore point is made before an import replaces files and before written code is accepted.
- Changes panel: added and removed lines.
- Check button: the existing code reader, with tap to jump to the line.
- Write code from the 3 proven templates: written on a copy, tested, shown, then Accept or Reject. Untested code cannot be accepted.
- Fixed: the file list could show a file twice.

## Measured in the builder sandbox (Chromium 158)
- Node: 1,486 tests, 1,479 pass, 7 fail. The same 7 failed before D56.
- New browser proofs: d56-browser 8 of 8 steps, d56-review 8 of 8 steps.
- Not passing, as before D56: round4-browser, round12-workbench-ui, r14-r6-acceptance, cx7-s1-python-frame.

## Limits
- Restore points live in the phone browser storage, next to the project. They are not a backup: export a zip for that.
- Large files are not compared line by line.
- The code reader does not check everything; "no problems" is not proof.
- The templates are the only code writer so far.
- Not checked: phone, Android, small-screen layout.

## Correction to the round 1 list
C3 (symbol row above the keyboard) already existed; it was wrongly listed as missing.
