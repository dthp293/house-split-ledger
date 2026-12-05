# Security

## Reporting a problem

Please report security problems privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**.
Don't open a public issue for a security problem.

## How the app protects data

- **Data stays in your own Google Sheet.** This repository and the deployed web app contain no spending data, spreadsheet IDs, URLs or credentials.
- **Access follows the sheet's sharing.** The web app runs as the person using it (`executeAs: USER_ACCESSING`), so only people who can edit the spreadsheet can read or change the data. Anyone else who opens the URL gets an error.
- **Narrow permission.** `@OnlyCurrentDoc` limits the script to the spreadsheet it is attached to.
- **Server-side checks.** Every write is validated on the server: amounts must be positive whole yen, names and item text have length limits, and the rounding step must be 1, 10 or 100.
- **No formula injection.** All text is written to the sheet as plain text, so input such as `=IMPORTXML(...)` is never run as a formula.
- **No HTML injection.** The page escapes every value that comes from the sheet before showing it.
- **Safe concurrent use.** Writes take a script lock, and settling is refused if anyone changed the data after the page last loaded.

## Known limits

- Everyone with edit access is trusted equally: any of them can delete a purchase or change settings. Google Sheets' version history (File → Version history) shows who changed what.
- Settling changes several cells. Before changing anything it writes the whole plan into one cell of the "Cài đặt" sheet; if Google stops the script in the middle, the next time anyone opens or uses the app the remaining steps are finished, so purchases are never counted twice or lost.
- If a sheet named "Khoản mua", "Cài đặt" or "Lịch sử chốt" already exists with a different layout, the app stops with an error instead of reading it.

## Supply chain

- The deployed app has no third-party code. npm packages are used only for linting and tests in CI.
- Dev dependencies are pinned to exact versions, GitHub Actions are pinned to commit SHAs, and Dependabot proposes updates monthly.
- CodeQL scans the code on every push, every pull request and once a week.
