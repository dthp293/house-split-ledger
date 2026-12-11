# Security

## Reporting a problem

Please report security problems privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**.
Don't open a public issue for a security problem.

## How the app protects data

- **Data stays in your own Google Sheet.** This repository and the deployed web app contain no spending data, spreadsheet IDs, URLs or credentials.
- **Access follows the sheet's sharing.** The web app runs as the person using it (`executeAs: USER_ACCESSING`), so only people the spreadsheet is shared with can use it: editors can read and change the data, and viewers can read it but every change fails. Anyone else who opens the URL gets an error. This depends on the deployment's **Execute as** setting being "User accessing the web app": with "Me", anyone with the URL and a Google account acts with the owner's permissions. The README describes how to check it.
- **Narrow permission.** `@OnlyCurrentDoc` limits the script to the spreadsheet it is attached to. Reading receipt photos adds permission to connect to an external service, used only to call the Gemini API.
- **Receipt photos (optional).** A photo is sent to Google's Gemini API only when someone presses **Đọc ảnh hoá đơn…**, redrawn by the browser so metadata such as location is not sent, and the app doesn't store it. On the free tier Google may use it to improve its products. The API key is kept in Script Properties, never in the code, the repository or the page, and is sent in a request header rather than the URL. Before using it the app reads the sheet, so someone with the URL who can't open the sheet can't use the key. Everyone, the owner and editors as well as viewers, can read at most 6 photos in 10 minutes and 40 in 6 hours (counted in the script cache by Google's temporary per-user key), which limits how much of the free quota any one person or a stuck page can use; the count is best effort, so two reads at the same moment can both pass. Everyone with edit access to the sheet can open the bound script, read the key and change the code: see Known limits. Text printed on a receipt can try to steer Gemini (prompt injection); at worst it changes what is filled in or what Gemini's notes say, which the person checks before saving. Gemini's notes are labelled as such so they aren't mistaken for the app's own messages. What Gemini returns is treated as untrusted: numbers are checked, text is shortened and shown only as plain text, and nothing is saved until a person checks the form and presses save, which runs the same server checks as typing by hand.
- **Server-side checks.** Every write is validated on the server: amounts must be positive whole yen, tax rates whole percentages from 0 to 100, a receipt's printed tax must be close to the computed one, names and item text have length limits, the rounding step must be 1, 10 or 100, and a recorded transfer must be between two different people. A transfer row whose ID doesn't match its cells, or a duplicated ID, is treated as an error and blocks settling.
- **Sheets protected against accidental edits.** Each sheet of the app gets a warning-only protection, so a hand edit asks for confirmation first. A full lock isn't possible, because the app runs as the person using it and needs their edit access.
- **No formula injection.** All text is written to the sheet as plain text, so input such as `=IMPORTXML(...)` is never run as a formula.
- **No HTML injection.** The page escapes every value that comes from the sheet before showing it.
- **Safe concurrent use.** Writes take a script lock, and settling is refused if anyone changed the data through the app after the page last loaded. Edits made directly in the sheet (such as the rounding step in B4) don't change the data version, so settling also compares the rounding step, transfers and remainders shown in the confirm box with a fresh calculation and refuses if they differ. Recording a transfer (**Đã chuyển**) makes the same checks against the numbers shown when its form opened.

## Known limits

- Everyone with edit access is trusted equally: any of them can delete a purchase or change settings. Google Sheets' version history (File → Version history) shows who changed what.
- The script is bound to the sheet, so everyone with edit access can also open it in the Apps Script editor: they can read the Gemini key in Script Properties and change the code that the others run. Only share the sheet with people you trust. With no billing on the key's project, a copied key can only use up the free quota; delete and replace it in AI Studio if you think it was misused.
- Settling changes several cells. Before changing anything it writes the whole plan into one cell of the "Cài đặt" sheet; if Google stops the script in the middle, the next time anyone opens or uses the app the remaining steps are finished, so purchases are never counted twice or lost.
- If a sheet named "Khoản mua", "Cài đặt" or "Lịch sử chốt" already exists with a different layout, or columns F–H of "Khoản mua" have shifted, the app stops with an error instead of reading it.
- Deleting a row checks its ID right before the delete, but Apps Script can't make the check and the delete one step. If someone inserts a row in "Khoản mua" in the same few milliseconds, the wrong row could be deleted; Google Sheets' version history can restore it.

## Supply chain

- The deployed app has no third-party code. The page loads only a stylesheet and font from Google Fonts. The server calls the Gemini API only to read a receipt photo, and only once a key is set up. npm packages are used only for linting and tests in CI.
- Dev dependencies are pinned to exact versions, GitHub Actions are pinned to commit SHAs, and Dependabot proposes updates monthly.
- CodeQL scans the code on every pull request, every push to `main` and once a week.
- **Deployment is manual on purpose.** The code is pasted into the Apps Script editor by hand after reviewing the diff. No Google token or clasp credential is stored in GitHub, and no workflow connects to Google. Don't add automated deployment: a leaked token could change the script and read or delete everyone's data.
