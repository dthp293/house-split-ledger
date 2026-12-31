# Contributing conventions

These rules cover commit messages, branch names, pull request titles and pull request descriptions. Write all of them in **English**, even though the app's interface is in Vietnamese. The one exception is the collapsed manual test steps in a PR description (section 4), which are in Vietnamese.

The README exists in two languages: `README.md` (English, shown on GitHub) and `README.vi.md` (Vietnamese). When one changes, update the other in the same PR.

Never put spending data, spreadsheet IDs, web app URLs or personal or work email addresses in a commit, a PR or an issue. This repository is public. CI refuses commits whose author, committer or co-author email isn't a GitHub noreply address (or Anthropic's), but it runs after the push, when the address is already public. To stop it earlier, turn on **Keep my email addresses private** and **Block command line pushes that expose my email** in GitHub → Settings → Emails; the first one also covers merge commits made on the web.

## 1. Commit messages

Format, based on [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <summary>

<body: optional, explains why>

<footer: optional>
```

### Type

| Type       | Use for                                                                           |
| ---------- | --------------------------------------------------------------------------------- |
| `feat`     | New behavior in the app (`src/Code.js`, `src/index.html`)                         |
| `fix`      | Bug fix in the app                                                                |
| `test`     | Tests under `tests/`                                                              |
| `ci`       | GitHub Actions workflows, CodeQL, Dependabot                                      |
| `chore`    | Repo config, lint and format settings, dependencies, templates                    |
| `docs`     | README (`README.md` + `README.vi.md`), CONTRIBUTING, SECURITY, code comments only |
| `refactor` | Code change with no behavior change                                               |
| `style`    | CSS or formatting only, no behavior change                                        |

### Scope

Optional but recommended. Use the area that changed:

- **App:** `split` (rounding, carry, transfers), `items`, `settle`, `history`, `settings`, `sheet` (sheet layout and storage), `ui`
- **Other:** `ci`, `deps`, `repo`, `security`

### Summary

- Imperative mood: "add", "fix", "use", not "added" / "fixes".
- Lowercase first word, no trailing period, at most 72 characters including the prefix.
- Say what changes for the housemates, not which file was edited.

### Body and footer

- **Body:** explain _why_ when it isn't obvious, for example the cause of a wrong split. Wrap at 72 characters.
- **Breaking changes:** a change that existing sheets can't read any more (columns, the "Cài đặt" layout, the history JSON) needs a footer `BREAKING CHANGE: <what happens to existing data and how to migrate>`.
- **AI-assisted commits** end with a `Co-Authored-By:` line.

### One commit per role

Do not put everything in one commit. Split a change by role, in this order:

1. Server code (`src/Code.js`): `feat` / `fix`
2. Page (`src/index.html`): `feat` / `fix`
3. Tests (`test`)
4. CI and repo config (`ci` / `chore`)
5. Docs (`docs`)

Splitting by role means that a commit may need the test commit after it to pass. `npm run check` must pass on the last commit of the branch, and `main` gets only whole branches (merge commits), so when you bisect, use `git bisect start --first-parent`.

### Examples

```
feat(split): keep remainders in sixths of a yen
fix(settle): refuse to settle when the data changed after loading
feat(ui): show the carried remainder under each transfer
test(split): compare 300 settlements with an exact fraction ledger
ci: add CodeQL with the security-extended queries
chore(deps): bump eslint to 10.16.0
docs: describe the unverified-app warning in both READMEs
```

To get this template in your editor when running `git commit`, run once:

```bash
git config commit.template .gitmessage
```

## 2. Branch names

`<kind>/<short-kebab-description>`, where kind is one of `feature`, `fix`, `refactor`, `test`, `ci`, `chore`, `docs`.

Examples: `feature/settle-history`, `fix/carry-sign`, `chore/conventions`.

Never commit directly to `main`. Every change goes through a pull request, merged with a merge commit.

## 3. Pull request titles

Same format as a commit message, so the PR list can be sorted by area at a glance:

```
<type>(<scope>): <summary>
```

- **Type and scope:** use the same lists as for commits (section 1). Pick the type of the PR's main change, using this priority: `feat` > `fix` > `refactor` > `test` > `ci` > `chore` > `docs` > `style`. The scope names the area most affected.
- **Summary:** English, imperative, lowercase first word, no trailing period. The whole title is at most 72 characters.
- **Two independent changes:** join them with `;` rather than "and".

Examples:

- `feat(split): keep remainders exact; round transfers to ¥1, ¥10 or ¥100`
- `fix(settle): keep the history row when the script stops midway`
- `chore(repo): add contribution conventions`
- `chore(deps): bump github/codeql-action to 4.39.5`

## 4. Pull request descriptions

Use the template in `.github/pull_request_template.md`; GitHub fills it in automatically. Sections:

1. **Summary:** 1–3 sentences on what changes for the housemates and why.
2. **Changes:** grouped by area (Server, Page, Tests, CI, Docs). Name the concrete behavior, not every file.
3. **Test plan:** `npm run check` plus a checklist of what was actually run, with results. Anything not verified stays unchecked with a short reason. Never check a box for something that wasn't run. End the section with the manual test steps: how to try the change in a real Apps Script web app, written in **Vietnamese** inside a collapsed `<details>` block titled "Cách test thực tế trên Apps Script".
   - Use a new test sheet, never the real book.
   - Give made-up inputs and the exact result to expect at each step, and cover what this PR changes.
   - If the app doesn't change (docs, CI or tests only), write "Không cần: <lý do>" in the block instead.
4. **Notes:** follow-ups, migration steps for existing sheets, or anything the reviewer should know. Optional.

AI-generated descriptions end with the line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## 5. Checks (CI)

Every pull request and every push to `main` runs `.github/workflows/ci.yml`. Run the same locally before opening a PR:

```bash
npm ci
npm run check
```

- `npm run lint`: ESLint on `src/Code.js`, the script inside `src/index.html`, and `tests/`.
- `npm run format:check`: Prettier. Run `npm run format` to fix.
- `npm test`: runs `tests/*.test.js`:
  - `code.test.js` runs `src/Code.js` against an in-memory stand-in for Google Sheets: splits, exclusions, input checks, formula text (the stand-in rejects any text Sheets would run as a formula or turn into a number, date or checkbox), delete, settle and history, settling without the numbers shown, a settle stopped midway, a pending-settlement plan edited by hand (formulas or bad values in any field, or a well-formed plan that doesn't match the version or its history row, or with an empty ID, refused without writing anything, so rows typed by hand without an ID are never deleted; a row deleted by hand between two stops doesn't block the settle) and one written by older code, version conflicts, lock failure, settings, rows without an ID, sheets with another layout, a grid that runs out of rows after many deletes (the stand-in refuses to delete the last row, like Sheets), use columns named after the people and the conversion of old "không dùng" columns (including one stopped midway, names that match the old headers and text in empty rows), recorded transfers (`pay:` rows: the shown amount at each rounding step, a different amount, the wrong person, undo, stale or changed numbers, rows edited by hand or copied, settling refused while transfers remain, and old code reading them as purchases), copied rows that the app refuses to delete (also when the copy is pasted during the delete), item IDs such as `__proto__`, `constructor` or `toString`, names typed by hand that are too long, someone without access to the sheet never taking the write lock, rows inserted in the sheet during a settle, loose number formats and empty people in input, cells and remainders edited by hand, a page loaded during a settle, undo after a settle, shifted use columns, renamed sheets, blank remainders, history amounts after a row is edited during a stopped settle, a history row that is no longer last, duplicate names, deleting with a blank ID, exact half-step ties at the ¥10 and ¥100 steps, a settle stopped just before its plan is cleared, the per-person spending sheets (blocks per settle, shares in sixths, rebuilt from history, renames and swaps, a tab of the same name made by hand (also with an empty A1, which is never cleared and gets a warning; a rename onto one leaves no temporary tab, and a hand-made tab under the old name is never renamed), a settle stopped before they are written, one row group per settle with only the newest open, a settle adding only its own block and keeping groups the user opened, a block insert stopped before its ID is written, a sheet left empty by a stopped rebuild), the page getting only the three latest settles (blank history rows not counted, numbers edited by hand sent as empty), tax on a single purchase and on whole receipts (written in one step, so a failure saves no line; a full grid gets more rows; printed tax keyed only by the plain rate; one rounding per rate, split so the items add up, a printed tax that replaces it (within ¥1 per line), bad lines and rates, 200 random receipts), discounts (rounded down, a printed amount that replaces it, taken off before tax on single purchases and receipts, bad percentages and amounts), reading receipt photos (a stand-in for Gemini: the key in a header, nothing written to the sheet, bad lines left out with a warning (a 100% discount too), long receipts, missing keys, bad photos and model names, Gemini errors, retries when Gemini is overloaded, answers with text around the JSON, asking once more when an answer can't be used and the reason logged for it (blocked, cut off or the wrong shape), the per-person photo limit (not used up while no key is set), and that Gemini isn't asked for tax, and people without access to the sheet), warning-only protection of every sheet (set as soon as a sheet is made, also a main sheet made again or a call that then fails, and restored when the settings are saved, not on every write), every call checking the layout again (also a column inserted while a write runs, caught before anything is written), saving the same names keeping the spending sheets, saving again after an error that hid a save, a renamed main sheet, use columns or names that traded places, a purchase from a page that shows old names, a first run or a rename stopped at every write (also onto the tab of a removed person), how the photo limits slide with the clock, the warning when a quota error isn't a free-tier one, the Gemini key never leaving the request header, and a 300-settlement run against an exact fraction ledger.
  - `client.test.js` checks that the page script parses, that fractions of a yen are shown correctly, that names, item text, dates and history text go through `esc()`, which functions people with the URL can call, that settling sends the version seen when the confirm box opened, that the add form ticks everyone by default, that names being typed in settings survive a reload, that row errors are looked up only as own keys (`Object.hasOwn`), that the page loads nothing from other sites, that the manifest pins the permissions and allows calls only to Gemini, that a failed delete or undo reloads the data, that a successful write clears old messages, that each person's detail list strikes through what they don't use, that required fields are marked and checked, how tax rates are read and sent, that the discount amount is filled in from the percentage and kept once edited by hand, that the receipt's tax rate applies to every line except those changed by hand, and that a receipt photo is shrunk, read without changing the data and shown only as plain text.
  - `money.test.js` checks tax and the split against its own calculation in BigInt, with random inputs from a fixed seed: thousands of single purchases and receipts of up to 30 lines (several tax rates, discounts, printed taxes within or beyond ¥1 per line, receipts over the limit) and six runs of 400 periods (rounding step changes, amounts up to ¥1,000,000,000, transfers of a different amount). Every item's tax, each person's share to a sixth of a yen, the rounded transfers and the carry must match exactly. The split on its own is also checked for 1 to 6 people, with purchases and transfers over 600 periods each.
  - `people.test.js` checks books of 2, 4, 5 and 6 people through the sheet: the layout, purchases, receipts, transfers, settling, renames and 40 random periods each against an exact ledger; changing the number back and forth (3 people gives the original layout again); the change refused when the book has data, the page is out of date or notes are in the way; a change or a settle stopped midway; and cells or columns edited by hand.
  - `calls.test.js` counts the Google Sheets calls each action makes on a book with 20 settles and 25 open purchases (each call is a round trip, so this is most of the time a write takes) and fails if loading, adding, deleting, recording a transfer, settling or saving the same names starts making many more; settling must delete the whole book with one `deleteRows`. It also counts the reads: each call reads each main sheet once (again only after it writes), so loading reads 7 times and adding 12 times. Reads have a fixed width, and only settling and rebuilding the spending sheets read the history's item lists (column G). Every value the app uses must be read after its last write (`dirty_()` after each write), and every answer must match a fresh load, also after a stopped settle, old use columns or a deleted spending sheet.
  - `page.test.js` opens `src/index.html` in [jsdom](https://github.com/jsdom/jsdom) against the real `src/Code.js` (on the same stand-in, from `fake-sheets.js`) and uses the receipt form like a person would: it starts fresh each time (tax back to 8%, no old message), a line's own tax rate is kept, a photo read that comes back after the form was reopened is ignored, a tax amount typed by hand is kept only while its rate's total stays the same, at most 30 lines, a saved receipt reaches the sheet as one row per line; history numbers the server couldn't read show as ?; the people cards, ticks and name fields follow the number of people the server sends; the number of people is chosen while the book is empty, then locked; hostile text in every cell is shown as text; an error after a save doesn't lead to a second row; what is typed during a save is kept; a discount in yen, ticks, names, focus and the default date are kept or updated as they should; the payer and ticks stay with their person when names trade places; and the photo part shows the limits, the reads left and the billing reminder.

`.github/workflows/codeql.yml` scans the code on every pull request, every push to `main` and once a week. Dependabot proposes dependency and action updates monthly.

## 6. Release checklist (in the PR)

- **Sheet layout changed:** add a `BREAKING CHANGE` footer and describe in Notes how to migrate an existing sheet.
- **Server or page changed:** after merging, paste the new `src/Code.js` / `src/index.html` into the Apps Script editor and deploy a **new version** of the existing deployment, so the URL stays the same.
- **Money logic changed:** add or update a test in `tests/code.test.js` that pins the new result, and keep `tests/money.test.js` passing (change its own calculation only if the rule itself changed).
