# House split ledger

[![CI](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml)
[![CodeQL](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml)

English | [Tiếng Việt](README.vi.md)

A small web app for 2 to 6 people, such as housemates or a group of friends, who each buy shared things in different places and settle up every few days.
It runs on Google Apps Script and keeps its data in a private Google Sheet that you own.
This repository holds only code, never anyone's spending data.

## How the split works

- Each purchase is split evenly between the people who use it. Everyone is ticked by default; untick whoever doesn't use an item. In the sheet these are checkbox columns named after each person ("An dùng" = An uses it).
- All amounts are whole numbers of sixths of a yen (sixtieths with 4 to 6 people), so shares such as ⅓ or ⅕ of a yen are kept exactly, with no rounding error.
- Transfers are always whole amounts (¥1, ¥10 or ¥100, set in cell B4 of the "Cài đặt" sheet). What cannot be transferred is recorded per person as a remainder and carried into the next settlement, so nobody loses money over time. Each remainder stays smaller than one rounding step. When a remainder is exactly half a step, the earlier person in the list (Người 1, 2, 3…) is the one rounded up, so they pay half a step less (or receive half a step more) this time and the difference is carried.
- Each settlement needs at most one transfer fewer than the number of people: two for three people, five for six.
- Each transfer has a **Đã chuyển** (paid) button. Press it after sending the money; the amount is filled in and can be changed to what was really sent. A recorded transfer is a row in "Khoản mua" with an ID starting `pay:`; it counts towards the balances but not towards spending. If the amount differs from the one shown, the remaining transfers are recalculated. A wrong record can be undone with **Hoàn tác** until the period is settled; after that, record a transfer the other way in the new period. The confirm box before settling lists every recorded transfer so mistakes can be caught first.
- When every transfer is recorded, press **Chốt sổ** (Settle): the purchases and the recorded transfers move to the "Lịch sử chốt" (settlement history) sheet with full detail, and the remainders are kept. The app refuses to settle while a transfer is still unrecorded.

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
   - **Execute as:** User accessing the web app. **Never choose "Me".** With "Me", every request runs with your permissions, so anyone who has the URL and a Google account can read, add, delete and settle, even without access to the sheet.
   - **Who has access:** Anyone with a Google account
   - Click **Deploy**, allow access when asked, and copy the **Web app URL**.
5. Share the Google Sheet with everyone else in the group as **Editors**. The app runs as whoever is using it, so only people who can edit the sheet can read or change the data. Keep **General access** in the Share dialog on **Restricted**: with "Anyone with the link", anyone who has the web app URL could use the app too, because the script already knows which sheet to open.
6. Send them the web app URL. Each person allows access once, the first time they open it.
7. Open the app and, under **Cài đặt** (Settings) at the bottom, choose **Số người** (number of people, 2 to 6; it starts at 3), type the names and press **Lưu cài đặt**. Do this before adding the first purchase: the number is locked once the book has data (see _A separate book for another group_).

On first use the app creates "Khoản mua" (purchases), "Cài đặt" (settings) and "Lịch sử chốt" (settlement history), plus one "Chi tiêu - <name>" (spending) sheet per person.

### Check who can see the data

Do this after the first deployment and after any change to the deployment settings:

1. Open the web app URL in a private (incognito) window and sign in **only** with a Google account the sheet is **not** shared with.
2. The page should load but show a red error and no purchases, names or amounts. That account can't read the sheet, so the app can't either.
3. If you see data, the deployment runs as "Me". Open **Deploy → Manage deployments → Edit (pencil)**, set **Execute as** to "User accessing the web app" and deploy, then check again. Look through **File → Version history** in the sheet for changes you don't recognise. Changes made through the app while it ran as "Me" all show your name.

The settings chosen in the Deploy dialog are the ones that apply. `src/appsscript.json` sets the same values; it also pins the two permissions the app needs and lets the script call only Gemini's address. Pasting it is recommended: turn on **Project Settings → Show "appsscript.json" manifest file in editor**, paste `src/appsscript.json` over that file, and deploy a new version.

If a person with access gets an error, the browser is usually signed in to a different Google account, or to several accounts (the app runs as the browser's default account). Open the URL with the account the sheet is shared with, for example in a private window.

### "Google hasn't verified this app"

Google shows this warning for scripts you write yourself. Choose **Advanced → Go to … (unsafe)** to continue.
The script asks for access only to the spreadsheet it is attached to (`@OnlyCurrentDoc` in `Code.js`), plus permission to connect to an external service, used only to call Gemini for reading receipt photos. Google lists both the first time each person opens the app, whether or not a Gemini key is set up, and asks again if a new version needs a permission it didn't have before.

### A separate book for another group

One book holds one fixed group. For another group, such as 3 people at home and 6 friends, make a second Google Sheet and follow the same steps from the start: it gets its own copy of the code, its own web app URL and its own sharing, so neither group sees the other's data.

- The number of people can only be changed while the book is empty: no purchases, no recorded transfers and no settlements. People can't join or leave midway; start a new book instead.
- Going down to fewer people leaves the removed people's "Chi tiêu - <name>" sheets in place, because the app never deletes a sheet. Delete them by hand if you don't want them.
- Books made before the number could be chosen stay at 3 people and their sheets don't change.
- After choosing a number other than 3, don't go back to older code: it only knows 3 people and stops with an error.

### Updating the code

After changing the code in the editor, open **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same.

Deploy the new version **before** anyone opens the app or runs a function in the editor. Some updates convert the sheet the first time the new code runs. For example, sheets with the old "Người X không dùng" columns get columns named after each person, ticked for who uses the item. A deployment still running the old code would read a converted sheet the wrong way round.

Code from before the **Đã chuyển** button reads recorded transfers as purchases. The balances stay right, but spending totals look too high and it allows settling with transfers left, so don't roll back while transfers are recorded.

### Reading receipt photos (optional)

**Đọc ảnh hoá đơn…** (read a receipt photo) in the receipt form fills in the items from a photo using Google's Gemini API on its free tier. Without a key the rest of the app works as before and the button only shows an error.

1. Signed in with a **personal** Google account (not a work one), open [Google AI Studio](https://aistudio.google.com), create an API key and choose **create a new project** for it. Don't set up billing.
2. **Check that it is free:** open [AI Studio → Projects](https://aistudio.google.com/projects). The project's **Billing Tier** should say **Free**, with a **Set up billing** button still showing. Without a linked billing account Google cannot charge anything: a request over the free limits gets an error and the app says the free reads are used up for now. Paid use needs a linked billing account and prepaid credit, so never set up billing on this project. **The app can't tell in advance that a key costs money:** Google's answer to a successful read doesn't say which tier it was. The receipt form always shows a reminder, and the app names the paid tier only when Google refuses a read because the prepaid credit is used up, or because of a limit that isn't a free-tier one. So check the Billing Tier here yourself, and if you do link billing, set a monthly spend cap in AI Studio.
3. In the Apps Script editor, open **Project Settings** (gear icon) → **Script Properties** → **Add script property**: name `GEMINI_API_KEY`, value the key. Never put the key in the code, the repository or a chat.
4. Deploy a new version (see _Updating the code_).

The app sends the photo to Gemini only when someone presses the button, redrawn with its longest side at most 2000 pixels, which also drops what the file carries besides the picture (such as where and with which phone it was taken), and does not store it. A photo the browser can't open, such as an iPhone HEIC photo in Chrome on a computer, isn't sent: choose a JPEG or PNG, or pick the photo on the phone itself. On the free tier, Google may use what is sent to improve its products, so don't photograph anything you wouldn't send to Google, such as a card number printed on the slip. The key stays on the server: the page never receives it, and the app checks that the person can read the sheet before using it. Everyone the sheet is shared with as an editor can also open this script (Extensions → Apps Script), so they can read the key in Script Properties and change the code; only share the sheet with people you trust. Because the project has no billing, a copied key can only use up your free quota, not cost money. If you think the key was misused, delete it under **API Keys** in AI Studio, create a new one and replace the script property. Everyone, the owner and editors included, can read at most 6 photos in 10 minutes and 40 in 6 hours, so nobody can use up the free quota by accident. A read that fails counts too. The limits are shown in the form, each read says how many are left, and a refused one says when to try again. One press can send up to 6 requests to Google (two questions, each tried up to three times), which matters if the project isn't free. Gemini doesn't answer the same way every time: when Gemini is busy, the app waits and tries again, and when an answer can't be used it asks once more. If it still fails, the message says why (blocked by Google's safety filter, cut off on a very long receipt, or an answer in the wrong shape), and the reason is written to the script's **Executions** log in the Apps Script editor, without the photo, the key or anything read from the receipt. The model is `gemini-3.5-flash-lite`; if Google retires it, add a `GEMINI_MODEL` script property with the new model name.

## Using the app

Do everything in the web app. The Google Sheet is where the data and the settlement history are kept: open it to look things up, not to edit. The app puts a warning-only protection on each of its sheets, so editing one by hand first asks for confirmation. It can't lock them completely: the app runs as whoever uses it, so everyone who uses it needs edit access. A sheet that already has a protection keeps it. The protection is set as soon as the app makes a sheet; if someone removes it, saving the settings puts it back. After updating from a version that didn't protect its sheets, save the settings once so the existing sheets get it too.

Fields marked **\*** are required; the page says what is missing and outlines the empty field in red.

1. **Add a purchase** under **Khoản mua chưa chốt** (unsettled purchases): pick the date, type what was bought or where, choose who paid, enter the amount in whole yen and untick anyone who doesn't use it. If the price doesn't include tax, enter the rate in **Thuế %** (tax %, a whole number such as 8 or 10); the page shows the amount with tax, rounded down, and the item name gets a note such as `(¥1,234 + 8%: ¥98)`. For a discount (値引), enter the percentage in **Giảm %**: **Tiền giảm ¥** (discount in yen) fills in the price × percentage, rounded down. If the receipt prints a different amount, type that amount instead (it only has to be less than the price); clear the field to go back to the computed one. The discount comes off before tax, and the name gets a note such as `(¥299 − 20%: ¥59)`. Press **Thêm** (Add).
   - **Nhập cả hoá đơn…** (enter a whole receipt) adds several items from one receipt at once, with one date and payer. Enter each item's price before tax, its discount if any (percentage, and the yen amount if the receipt prints another), its tax rate (empty means tax included) and who uses it. Discounts come off each item first; tax is then worked out on the prices after discount, as Japanese shops do. Like Japanese receipts, tax is worked out once per rate on the total of that rate and rounded down, then split across the items in proportion to their prices, so the items always add up to the receipt. If the receipt prints a different tax (a shop that rounds up, for example), change the tax for that rate; it must be close to the computed one. Each item is saved as its own row with the tax included. A receipt has at most 30 items, and at most ¥10,000,000 before tax for each tax rate.
   - **Đọc ảnh hoá đơn…** (read a receipt photo, see _Reading receipt photos_) fills the form from a photo: names, prices, discounts and the date. Nothing is saved yet. Check every line against the receipt, untick who doesn't use each item and press **Lưu hoá đơn** (save receipt). The page compares the total with the 合計 that Gemini read and warns if they differ; since Gemini reads both, a match doesn't replace checking the receipt yourself. Anything it couldn't place, such as a coupon or a discount on the whole receipt, is listed in red as **Gemini ghi chú (chưa kiểm tra)** (Gemini's note, not checked): it is written by Gemini, not by the app, and text printed on a receipt could make it say something misleading. Tax isn't read from the photo, because every shop prints it differently: **Thuế cả hoá đơn %** (tax for the whole receipt, 8 by default, empty when prices already include tax) sets the tax of every line, including the lines filled from a photo. A line whose **Thuế %** you change keeps its own rate when the receipt's rate changes, for example 8% for food and 10% for other things; set it back to the receipt's rate to make it follow again.
2. **Delete a wrong purchase** with **✕** on its row, then **Xoá** (Delete) to confirm. Once a period is settled, its purchases can no longer be deleted.
3. **Check the result** under **Kết quả** (Result): each person's balance, and the transfers needed to even up. **Chi tiết từng người** (details per person) has one list per person that opens on a click: every purchase of the period with that person's share, and the ones they don't use struck through.
4. **Record each transfer** after sending the money: press **Đã chuyển** (paid) next to it, change the amount if a different amount was sent, and press **Ghi đã chuyển** (record). A transfer that isn't in the list, such as one sent to the wrong person, goes through **Ghi một lần chuyển khác…** (record another transfer). Recorded transfers are listed under **Đã chuyển kỳ này** (paid this period); **Hoàn tác** (undo) removes a wrong one.
5. **Settle** with **Chốt sổ** once no transfers are left. Check the transfers listed in the confirm box, then press **Chốt sổ** again. The period moves to **Lịch sử chốt sổ** (settlement history) and a new period starts with the remainders. The page shows the three latest settlements, newest first; older ones are in the "Lịch sử chốt" and "Chi tiêu - <name>" sheets.
6. **Look back at what each person spent** in their "Chi tiêu - <name>" sheet: one block per settlement, newest first, listing the purchases that person used, the share of each and the total. Each block is a Sheets row group: the "Chốt sổ" line with the total stays visible and the **+**/**−** button next to it opens or closes the details. Each settlement adds its block at the top, opens it and closes the one before; other blocks stay open or closed as you left them. A hidden column G holds each settlement's ID so the app knows which settlements a sheet already has. A change of names, a missing or half-written sheet, or the first settlement after an update makes the app rewrite the whole sheet from "Lịch sử chốt" with only the newest block open, so the sheets include settlements made before this feature and follow renames.
7. **Settings** at the bottom of the page change the names, and the number of people while the book is still empty. The rounding step can only be changed in cell B4 of the "Cài đặt" sheet; change it right after a settlement, when there are no recorded transfers yet.

The page reloads its data when you come back to the tab. Press **Tải lại** (reload) to load it at any time. If someone else changed the data in the meantime, the app refuses the write, shows an error and loads the new numbers; check them and try again. Saving takes a few seconds and settling longer, because each step is a call to Google Sheets; the app reads each sheet once per action to keep this short.

## Development

Requires Node.js 22 or later.

```bash
npm ci
npm run check   # ESLint, Prettier check and tests
```

The tests in [`tests/`](tests) run `src/Code.js` against an in-memory stand-in for Google Sheets. They include a 300-settlement run that compares every remainder with an exact fraction ledger, and count the Google Sheets calls and reads each action makes.

CI runs the same checks on every pull request and every push to `main`, and CodeQL scans the code for security issues.

Paste `src/appsscript.json` too (see _Check who can see the data_); with [clasp](https://github.com/google/clasp) it is pushed with the code. Never commit `.clasp.json`; it is listed in `.gitignore`.

## Notes

Most of these points only matter if someone edits the sheet by hand.

- Don't edit the remainders, the data version or the pending-settlement cell in the "Cài đặt" sheet by hand while the app is in use.
- Add purchases through the app. A row typed into "Khoản mua" by hand has no ID, so the app shows a warning and won't settle until it is removed.
- Record transfers through the app too. A `pay:` row edited by hand so that it no longer matches its ID is shown as an error and blocks settling until it is deleted.
- A copied row has the same ID as its original, so both are shown as errors. The app can't tell which one is real and won't delete either, even if the copy is pasted while a delete is running: delete the extra row in the "Khoản mua" sheet.
- Don't insert, delete or move columns in "Khoản mua", and don't rename the three sheets. The "… dùng" columns must stay one per person from column F (F–H for 3 people, F–K for 6); if they shift, two of them trade places, or a sheet goes missing once the book has been used, the app stops with an error instead of splitting wrongly. The same happens when two names trade places in "Cài đặt" by hand: undo it, and change names in the web app. The same goes for columns A–G of "Lịch sử chốt": settling checks them before it changes anything. Keep the column right after the last "… dùng" column empty; notes further right in "Khoản mua" and after H of "Lịch sử chốt" are ignored.
- In a book that doesn't have 3 people, rows 11–17 of "Cài đặt" hold the number of people and the names and remainders of people 4 to 6. Don't edit the number in B11 by hand: the app stops with an error when it doesn't match the columns.
- The names must be different and at most 30 characters long. A longer name typed into "Cài đặt" by hand stops the app with an error until the cell is shortened.
- Payer and amount cells must hold numbers. A cell edited to text, a date or a checkbox value is shown as an error on that row.
- Settling needs every transfer recorded, so the period stays open until everyone has paid. A period holds up to roughly 300 purchases; after that the app asks to record the transfers and settle before adding more.
- Don't edit the "Chi tiêu - <name>" sheets; the app overwrites them. A tab of the same name that you made yourself (one that has content and whose cell A1 doesn't start with "Chi tiêu của") is left alone and not updated, and the page shows a warning naming it. An empty tab of that name is filled and protected by the app. Names changed by hand in the "Cài đặt" sheet get new spending sheets, and the old ones stay until you delete them. So does the sheet of someone who left the book; if a new person or a new name matches it later, the app uses it again and rewrites it. While names are being changed, tabs may briefly be called "~Đang đổi tên …"; if Google stops the app then, opening the web app finishes the change.
- Each row in "Lịch sử chốt" stores that settlement's purchases as JSON in column G, so a settlement can be checked or restored. Recorded transfers are in the same list with the same fields: their `id` starts with `pay:`, `p` is the sender, `a` the amount and the receiver is the only person in `ex` marked `false`. Leave them out when adding up spending. Google Sheets' own version history (File → Version history) records every change as well.
- Keep the web app URL, the spreadsheet ID and any spending data out of this repository.

## Contributing

Commit messages, branch names and pull requests follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
