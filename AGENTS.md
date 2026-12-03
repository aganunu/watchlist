# Watchlist project instructions

## Project
- Personal movie/series web app.
- Current development version: `v6-beta15.html`.
- Preserve existing user data and backward compatibility.

## Local development
- Use the existing local server: `http://127.0.0.1:8765/`
- Keep port `8765` stable.
- Do not use `file://` for testing.
- Do not clear or reset localStorage unless explicitly requested.
- Main storage key: `watchlist_v3`.
- TMDB token key: `watchlist_tmdb_key`.

## Git workflow
- Before editing, check the current branch and `git status`.
- Work on the current task branch unless explicitly told otherwise.
- Do not commit, push, create PRs, merge, switch branches, or modify `main` unless explicitly requested.
- Never include user backups, tokens, browser data, or temporary test files in Git.

## Development rules
- Prefer small changes over broad refactors.
- Plan architectural or multi-file changes first and do not implement them until the plan is approved; small local fixes may be implemented immediately without a separate plan.
- Reuse existing functions instead of duplicating logic.
- Preserve mobile, desktop, and TV/large-screen behavior; all three are required target platforms.
- UI navigation must be mouse-, touch-, keyboard-, and TV/remote-friendly, with visible focus and no hover-only actions.
- Keep search scenarios distinct: "Мой список" searches only the user's library; in the target architecture, "Поиск" is the global film/series catalog outside the list. Do not duplicate these flows.
- Do not change unrelated features.
- Do not remove user data or existing functionality without explicit approval.

## Validation
For code changes:
- Check JavaScript syntax.
- Run `git diff --check`.
- Check browser console for errors.

For UI changes:
- Test desktop, mobile, and TV/large-screen layouts.
- Test keyboard/remote navigation, visible focus, and verify that no action is available only on hover.
- Check for horizontal overflow.
- Test the changed user scenario.

## Response style
- Do the task instead of describing a long plan first.
- Keep the final report concise: changed files, what changed, tests, and any problem found.
- Do not repeat project history or these instructions in the final report.

## Beta 34 integration

Beta 34 development uses the canonical `index.html`. Preserve the separate OpenCode worktrees. See `docs/BETA34-NATIVE-CONTROL.md` before changing the Android remote bridge or its staging rollout.


## Beta 35 integration

Work on the Beta 35 task branch. Preserve OpenCode and Harness worktrees. See `docs/BETA35-MEDIA-EXPERIENCE.md` for current validation commands and staging boundaries.
