# Repository Instructions

Read this file before making any code or docs change.

## Mandatory issue workflow

Work on **one GitHub issue at a time**. The rules below apply to every issue implementation, fix, or feature task.

1. Start from an up-to-date default branch:
   ```bash
   git checkout main
   git pull --ff-only
   ```
   Use `master` instead only if `main` does not exist.
2. Create exactly one branch per issue:
   ```bash
   git checkout -b DST-<issue-no>
   ```
   Example: issue `1` -> branch `DST-1`.
3. **Never commit or push directly to `main` / `master` for issue work.**
4. Make all commits and pushes only on the current `DST-<issue-no>` branch:
   ```bash
   git push -u origin DST-<issue-no>
   ```
5. Commit subject format is mandatory:
   ```text
   ID: DST-<issue-no>; DONE: <percent>%; HOURSE: <hours>; <one-line summary>
   ```
   Example:
   ```text
   ID: DST-1; DONE: 100%; HOURSE: 1.5; Fix API response state regressions
   ```
   - `DONE` must be a numeric percent followed by `%`.
   - `HOURSE` is intentional; keep that exact key.
   - `<one-line summary>` must be short and specific.
6. Add a blank line after the subject, then a proper commit paragraph explaining what changed and why. Example:
   ```text
   ID: DST-1; DONE: 100%; HOURSE: 1.5; Fix API response state regressions

   Declare and update the response state used by tests and filtering, add the missing
   byte-formatting helper, and wire the side-panel toggle so the latest API controls
   no longer throw runtime errors during normal use.
   ```
7. Update continuity docs on the same branch when work changes behavior:
   - `docs/FEATURES.md`
   - `docs/DECISIONS.md`
   - `docs/WORKLOG.md`
   - `docs/ROADMAP.md`
8. After the branch is pushed and verified, open a pull request back to `main`.

## Checklist before every issue commit

- [ ] Current branch is `DST-<issue-no>` and matches the issue being worked on.
- [ ] Commit subject starts with `ID: DST-<issue-no>; DONE: ...; HOURSE: ...;`.
- [ ] Commit body has a proper explanatory paragraph.
- [ ] No direct commits/pushes to `main` or `master`.
