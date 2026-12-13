# SprintHub

## Release checklist

Every `feat` or `fix` change updates, in the same commit:

1. `frontend/src/content/releases.js`: a new entry at the top of `RELEASES` (next version, today's date, items typed `new`, `improved` or `fixed`). The Help page shows it, and the "New" badge appears until users open it.
2. `frontend/src/content/guide.js`: the section of each menu or feature that changed (steps, tips, roles).
3. `backend/test_scenarios.py`: new or changed rows in the matching module, positive and negative. Help serves this workbook as a download.

`deploy.sh` refuses to deploy `feat`/`fix` commits made after the last change to `releases.js` (override: `SKIP_RELEASE_CHECK=1`).

Language: release notes, guide and test scenarios are in Bahasa Indonesia, with menu and button names as the UI shows them. Code, comments, commit messages and other docs are in English. Facts in the guide (roles, limits, times) must match the code.
