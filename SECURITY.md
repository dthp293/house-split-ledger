# Security

## Reporting a problem

Please report security problems privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**.
Don't open a public issue for a security problem.

## How the app protects data

- **Data stays in your own Google Sheet.** This repository and the deployed web app contain no spending data, spreadsheet IDs, URLs or credentials.
- **Access follows the sheet's sharing.** The web app runs as the person using it (`executeAs: USER_ACCESSING`), so only people the spreadsheet is shared with can use it: editors can read and change the data, and viewers can read it but every change fails. Anyone else who opens the URL gets an error. This depends on the deployment's **Execute as** setting being "User accessing the web app": with "Me", anyone with the URL and a Google account acts with the owner's permissions. The README describes how to check it.
- **Narrow permission.** `@OnlyCurrentDoc` limits the script to the spreadsheet it is attached to.
- **Server-side checks.** Every write is validated on the server: amounts must be positive whole yen, tax rates whole percentages from 0 to 100, a receipt's printed tax must be close to the computed one, names and item text have length limits, the rounding step must be 1, 10 or 100, and a recorded transfer must be between two different people. A transfer row whose ID doesn't match its cells, or a duplicated ID, is treated as an error and blocks settling.
- **Sheets protected against accidental edits.** Each sheet of the app gets a warning-only protection, so a hand edit asks for confirmation first. A full lock isn't possible, because the app runs as the person using it and needs their edit access.
- **No formula injection.** All text is written to the sheet as plain text, so input such as `=IMPORTXML(...)` is never run as a formula. This includes values the app reads back from the sheet and writes again, such as the use columns of empty rows when old "không dùng" columns are converted.
- **The pending-settlement cell is checked in full.** Before finishing a stopped settle, the app checks every field of the plan in "Cài đặt" B10 (IDs are text, remainders are three whole numbers below 600 that add up to 0, counts, totals and the version are whole numbers, each stored amount has a valid payer, amount and use flags). A plan edited by hand is reported as broken and nothing is written or deleted, so an editor can't paste a plan that makes the next person write formulas or delete rows under their own name.
- **Item IDs are plain keys.** Errors are keyed by item ID in an object without a prototype, and the page looks them up only as own keys, so an ID such as `__proto__`, `constructor` or `toString` can't hide an error or make a valid row look broken.
- **Hand-typed names are checked.** A name typed into "Cài đặt" B1–B3 longer than 30 characters stops the app with a clear error, instead of a spending sheet that can never be created. A tab named like a spending sheet that the app didn't make (it has content and A1 lacks the app's mark) is never cleared or overwritten; the page shows a warning naming it.
- **No HTML injection.** The page escapes every value that comes from the sheet before showing it.
- **Safe concurrent use.** Writes take a script lock, and settling is refused if anyone changed the data through the app after the page last loaded. Edits made directly in the sheet (such as the rounding step in B4) don't change the data version, so settling also requires the rounding step, transfers and remainders shown in the confirm box, compares them with a fresh calculation and refuses if they are missing or differ. Recording a transfer (**Đã chuyển**) makes the same checks against the numbers shown when its form opened.

## Known limits

- Numbers in the "Lịch sử chốt" sheet that were edited by hand and aren't whole numbers (or a remainder that doesn't add up to zero) are shown as **?** on the page.
- Everyone with edit access is trusted equally: any of them can delete a purchase or change settings. Google Sheets' version history (File → Version history) shows who changed what.
- Settling changes several cells. Before changing anything it writes the whole plan into one cell of the "Cài đặt" sheet; if Google stops the script in the middle, the next time anyone opens or uses the app the remaining steps are finished, so purchases are never counted twice or lost.
- If a sheet named "Khoản mua", "Cài đặt" or "Lịch sử chốt" already exists with a different layout, or columns F–H of "Khoản mua" have shifted, the app stops with an error instead of reading it.
- Deleting a row checks its ID right before the delete, and refuses if the ID is on more than one row at that moment (a copy pasted meanwhile), but Apps Script can't make the check and the delete one step. If someone inserts a row in "Khoản mua" in the same few milliseconds, the wrong row could be deleted; Google Sheets' version history can restore it.

## Supply chain

- The deployed app has no third-party code, and the page loads nothing from other sites: it uses the device's own fonts, so no font service sees who opens it. npm packages are used only for linting and tests in CI.
- Dev dependencies are pinned to exact versions, GitHub Actions are pinned to commit SHAs, and Dependabot proposes updates monthly.
- CodeQL scans the code on every pull request, every push to `main` and once a week.
- **Deployment is manual on purpose.** The code is pasted into the Apps Script editor by hand after reviewing the diff. No Google token or clasp credential is stored in GitHub, and no workflow connects to Google. Don't add automated deployment: a leaked token could change the script and read or delete everyone's data.
