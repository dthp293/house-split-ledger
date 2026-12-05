# House split ledger

[![CI](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml)
[![CodeQL](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml)

English | [Tiếng Việt](README.vi.md)

A small web app for three housemates who each buy shared things in different places and settle up every few days.
It runs on Google Apps Script and keeps its data in a private Google Sheet that you own.
This repository holds only code, never anyone's spending data.

## How the split works

- Each purchase is split evenly between the people who use it. Everyone is ticked by default; untick whoever doesn't use an item. In the sheet these are checkbox columns named after each person ("An dùng" = An uses it).
- All amounts are whole numbers of sixths of a yen, so shares such as ⅓ or ⅔ of a yen are kept exactly, with no rounding error.
- Transfers are always whole amounts (¥1, ¥10 or ¥100, set in cell B4 of the "Cài đặt" sheet). What cannot be transferred is recorded per person as a remainder and carried into the next settlement, so nobody loses money over time. Each remainder stays smaller than one rounding step.
- With three people, each settlement needs at most two transfers.
- After everyone has paid, press **Settle**: the purchases move to the "Lịch sử chốt" (settlement history) sheet with full detail, and the remainders are kept.

The interface is in Vietnamese.

## Set up (about 5 minutes)

Use a personal Google account.

1. Create a new Google Sheet.
2. In the sheet, open **Extensions → Apps Script**.
3. In the Apps Script editor:
   - Open the existing `Code.gs`, replace its contents with [`src/Code.js`](src/Code.js).
   - Click **+** next to Files → **HTML**, name it `index` (without `.html`), and paste [`src/index.html`](src/index.html).
   - Click **Save**.
4. Click **Deploy → New deployment**, choose **Web app**:
   - **Execute as:** User accessing the web app
   - **Who has access:** Anyone with a Google account
   - Click **Deploy**, allow access when asked, and copy the **Web app URL**.
5. Share the Google Sheet with the other two people as **Editors**. The app runs as whoever is using it, so only people who can edit the sheet can read or change the data.
6. Send them the web app URL. Each person allows access once, the first time they open it.
7. Open the app and set the three names under **Cài đặt** (Settings) at the bottom.

On first use the app creates three sheets: "Khoản mua" (purchases), "Cài đặt" (settings) and "Lịch sử chốt" (settlement history).

### "Google hasn't verified this app"

Google shows this warning for scripts you write yourself. Choose **Advanced → Go to … (unsafe)** to continue.
The script asks for access only to the spreadsheet it is attached to (`@OnlyCurrentDoc` in `Code.js`).

### Updating the code

After changing the code in the editor, open **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same.

Deploy the new version **before** anyone opens the app or runs a function in the editor. Some updates convert the sheet the first time the new code runs. For example, sheets with the old "Người X không dùng" columns get columns named after each person, ticked for who uses the item. A deployment still running the old code would read a converted sheet the wrong way round.

## Development

Requires Node.js 22 or later.

```bash
npm ci
npm run check   # ESLint, Prettier check and tests
```

The tests in [`tests/`](tests) run `src/Code.js` against an in-memory stand-in for Google Sheets. They include a 300-settlement run that compares every remainder with an exact fraction ledger.

CI runs the same checks on every pull request and every push to `main`, and CodeQL scans the code for security issues.

`src/appsscript.json` is only needed if you sync the code with [clasp](https://github.com/google/clasp). Never commit `.clasp.json`; it is listed in `.gitignore`.

## Notes

- Don't edit the remainders, the data version or the pending-settlement cell in the "Cài đặt" sheet by hand while the app is in use.
- Add purchases through the app. A row typed into "Khoản mua" by hand has no ID, so the app shows a warning and won't settle until it is removed.
- Each row in "Lịch sử chốt" stores that settlement's purchases as JSON in its last column, so a settlement can be checked or restored. Google Sheets' own version history (File → Version history) records every change as well.
- Keep the web app URL, the spreadsheet ID and any spending data out of this repository.

## Contributing

Commit messages, branch names and pull requests follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
