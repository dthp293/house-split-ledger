# Notes for Claude

- Follow `CONTRIBUTING.md` for commit messages, branch names, PR titles and PR descriptions. All of them are in English, except the manual test steps every PR description must include: in Vietnamese, inside a collapsed `<details>` block at the end of the test plan. PR titles use the commit format `<type>(<scope>): <summary>`, and the PR body uses `.github/pull_request_template.md`.
- Split commits by role (server → page → tests → ci/config → docs). Never one big commit.
- Run `npm run check` (ESLint + Prettier + tests, same as CI) before committing.
- Only commit or push when the user asks. Branch from `main`; never commit to `main` directly. Merge PRs with a merge commit.
- Commit as `dthp293 <360483981+dthp293@users.noreply.github.com>`. Never put a personal or work email, spending data, spreadsheet IDs or web app URLs in the repo, a commit, a PR or an issue.
- **README:** `README.md` is English and `README.vi.md` is Vietnamese; keep them in sync.
- **Server** is `src/Code.js` (Google Apps Script, V8). Every write from the page goes through `withLock_` (only `setup_`, which creates missing sheets, runs without the lock); text written to the sheet starts with `'` so it is never run as a formula.
- **Money** is integers in sixths of a yen (`unit_` in `src/Code.js`; sixtieths for 4–6 people). Don't introduce floating-point amounts; pin any change to the split with a test in `tests/code.test.js`.
- **Page** is `src/index.html` (Vietnamese UI). Every value from the sheet goes through `esc()` before it is put into HTML.
- **Sheet layout** (columns, the "Cài đặt" rows, the history JSON) is read by existing deployments. A book holds 2–6 people; "Cài đặt" rows 11–17 exist only when it isn't 3, and a 3-person book must stay exactly as it was; a change needs a `BREAKING CHANGE` footer and migration notes.
