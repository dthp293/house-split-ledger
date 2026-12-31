// Checks for the browser script inside src/index.html.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
// The page has exactly one inline script. Cut it out by position, not with a tag regex: this is reading
// our own file, not filtering untrusted HTML (CodeQL js/bad-tag-filter).
const start = html.indexOf('<script>');
const end = html.lastIndexOf('</script>');
assert.ok(start >= 0 && end > start, 'src/index.html has one inline <script>');
const script = html.slice(start + '<script>'.length, end);

test('the manifest pins the permissions and lets the script call only Gemini', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'appsscript.json'), 'utf8'));
  assert.deepEqual(m.oauthScopes, [
    'https://www.googleapis.com/auth/spreadsheets.currentonly',
    'https://www.googleapis.com/auth/script.external_request',
  ]);
  // The app runs as the person opening it, so only people the sheet is shared with can use it.
  assert.deepEqual(m.webapp, { executeAs: 'USER_ACCESSING', access: 'ANYONE' });
  assert.deepEqual(m.urlFetchWhitelist, ['https://generativelanguage.googleapis.com/']);
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');
  for (const url of code.match(/https:\/\/[^'"\s]+/g)) assert.ok(url.startsWith(m.urlFetchWhitelist[0]), url);
  assert.match(code, /@OnlyCurrentDoc/);
  // Anyone with the URL can call every function whose name doesn't end in "_": the list must not grow by accident.
  assert.deepEqual(
    [...code.matchAll(/^function (\w+)\(/gm)]
      .map((x) => x[1])
      .filter((n) => !n.endsWith('_'))
      .sort(),
    ['addItem', 'addReceipt', 'deleteItem', 'doGet', 'getData', 'markPaid', 'readReceipt', 'saveSettings', 'settle'],
  );
  assert.match(code, /createHtmlOutputFromFile\('index'\)/);
});

test('the page loads nothing from other sites', () => {
  assert.doesNotMatch(html, /<link[^>]+href="https?:/);
  assert.doesNotMatch(html, /<script[^>]+src=/);
  assert.doesNotMatch(html, /@import|fonts\.googleapis/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('the page script parses', () => {
  assert.doesNotThrow(() => new Function(script));
});

test('fractions of a yen are shown with fraction characters, the same on the page and in the sheet', () => {
  const fmtShare = new Function(
    script.match(/const FRACTIONS = \{[^}]*\};/)[0] +
      script.match(/function fmtShare\(u, unit, sign\) \{[\s\S]*?\n {6}\}/)[0] +
      'return fmtShare;',
  )();
  assert.equal(fmtShare(14860, 6), '¥2,476⅔');
  assert.equal(fmtShare(-4, 6, true), '−¥⅔');
  assert.equal(fmtShare(2, 6, true), '+¥⅓');
  assert.equal(fmtShare(0, 6), '¥0');
  assert.equal(fmtShare(600, 6), '¥100');
  // Books of 4–6 people count in sixtieths.
  assert.equal(fmtShare(60 * 1234 + 12, 60), '¥1,234⅕');
  assert.equal(fmtShare(45, 60), '¥¾');
  assert.equal(fmtShare(60 * 12 + 7, 60), '¥12 7/60');
  assert.equal(fmtShare(-7, 60, true), '−¥7/60');
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');
  const yenShare = new Function(
    code.match(/const FRACTIONS = \{[^}]*\};/)[0] +
      code.match(/function yenShare_\(u, unit\) \{[\s\S]*?\n\}/)[0] +
      'return yenShare_;',
  )();
  for (const unit of [6, 60]) {
    for (let u = 0; u < unit * 3; u++) assert.equal(yenShare(u, unit), fmtShare(u, unit));
  }
});

test('every value put into the page goes through esc()', () => {
  // Names, item text, dates and history text come from the shared sheet.
  for (const field of [
    'it.w',
    'it.date',
    'h.tx',
    'h.d',
    'd.w',
    'n',
    'w',
    'err',
    'nm(i)',
    'nm(t.from)',
    'nm(t.to)',
    'nm(it.p)',
    'nm(to)',
  ]) {
    // Escape every regex character in the field (dots and brackets), and check the pattern really matches
    // the raw form, so a broken pattern can never pass by matching nothing.
    const raw = new RegExp('\\$\\{' + field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\}');
    assert.equal(raw.test('${' + field + '}'), true, 'pattern for ' + field + ' matches its raw form');
    assert.equal(raw.test(script), false, field + ' is inserted without esc()');
  }
});

test('settling sends the version seen when the confirm box opened, not a reloaded one', () => {
  assert.match(
    script,
    /settleVersion = D\.version;\s*settleShown = \{ step: D\.step, transfers: D\.result\.transfers, newCarry: D\.result\.newCarry \};[\s\S]*?\$\('confirm'\)\.hidden = false;/,
  );
  assert.match(script, /run\('settle', \[settleVersion, settleShown\]/);
  assert.match(script, /!\$\('confirm'\)\.hidden && D\.version !== settleVersion/);
});

test('the add form ticks everyone by default and sends who does not use the item', () => {
  assert.match(script, /\$\('f-use' \+ i\)\?\.checked \?\? true/);
  assert.match(script, /ex = D\.names\.map\(\(_, i\) => !\$\('f-use' \+ i\)\.checked\)/);
});

test('recording a transfer sends the version and numbers seen when the form opened', () => {
  assert.match(
    script,
    /payVersion = D\.version;\s*payShown = \{ step: D\.step, transfers: D\.result\.transfers, newCarry: D\.result\.newCarry \};/,
  );
  assert.match(
    script,
    /run\(\s*'markPaid',\s*\[payVersion, payShown, \{ from, to, amt: \+raw, date: \$\('p-date'\)\.value \}\]/,
  );
  assert.match(script, /!\$\('pay-form'\)\.hidden && !paySaving && D\.version !== payVersion/);
});

test('recorded transfers are kept out of the purchase list and the purchase count', () => {
  assert.match(script, /buys = D\.items\.filter\(\(it\) => !it\.pay\)/);
  assert.match(script, /\$\{okBuys\} khoản/);
  assert.match(script, /okBuys = buys\.filter\(\(it\) => !errOf\(it\.id\)\)/);
  assert.doesNotMatch(script, /\$\{D\.items\.length\} khoản/);
});

test('settling is not offered while transfers are still unrecorded', () => {
  assert.match(script, /if \(D\.result\.transfers\.length\) \{\s*\$\('settle-msg'\)\.textContent =\s*`Còn/);
});

test('a failed transfer record closes the form, so a retry starts from fresh numbers', () => {
  const fail = script.match(/if \(ok\) \{\s*\$\('pay-form'\)\.hidden = true;[\s\S]*?\} else \{([\s\S]*?)\n {8}\}/)[1];
  assert.match(fail, /\$\('pay-form'\)\.hidden = true;/);
});

test('reloads after a failed write go through run(), never alongside another load', () => {
  assert.doesNotMatch(script, /call\('getData'\)/);
});

test('rows whose ID is on several lines get no delete button', () => {
  assert.equal((script.match(/const del = dup\(it\)\s*\? ''/g) || []).length, 2);
});

test('an invalid amount cell is shown as ? rather than ¥0', () => {
  const amt = new Function(
    script.match(/const yen = [^;]*;/)[0] + script.match(/const amt = [^;]*;/)[0] + 'return amt;',
  )();
  assert.equal(amt(null), '?');
  assert.equal(amt(1200), '¥1,200');
  assert.doesNotMatch(script, /\$\{yen\(it\.a\)\}/);
});

test('the settle confirm box lists every recorded transfer', () => {
  assert.match(script, /\$\('confirm-text'\)\.textContent = paid\.length/);
  assert.match(script, /Các lần chuyển đã ghi: \$\{paid\.join\('; '\)\}/);
});

test('names being typed in settings are kept when the page reloads, until they are saved', () => {
  assert.match(script, /\$\('s-names'\)\.addEventListener\('input', editSettings\);/);
  assert.match(script, /if \(!namesDirty && document\.activeElement !== el\) el\.value = D\.names\[i\];/);
  assert.match(script, /const editSettings = \(\) => \{[\s\S]*?namesDirty = true;/);
  assert.match(script, /if \(ok\) \{\s*namesDirty = false;/);
});

test('a failed delete or undo reloads the data and keeps the error in view', () => {
  assert.match(
    script,
    /if \(!\(await run\('deleteItem', \[id\], \$\('top-err'\)\)\)\) \{[\s\S]*?await run\('getData', \[\], \$\('top-err'\)\);[\s\S]*?\$\('top-err'\)\.hidden = false;[\s\S]*?\$\('top-err'\)\.scrollIntoView/,
  );
});

test('a successful write clears old errors and messages; a reload on returning to the tab keeps them', () => {
  assert.match(
    script,
    /if \(fn !== 'getData'\) \{[\s\S]*?\$\('top-err'\)\.hidden = true;\s*\$\('pay-msg'\)\.textContent = '';\s*\$\('settle-msg'\)\.textContent = '';/,
  );
  assert.match(script, /if \(auto !== true\) \$\('top-err'\)\.hidden = true;/);
  assert.match(script, /visibilityState === 'visible' && D && !busy\) load\(true\)/);
  assert.match(script, /\$\('reload'\)\.onclick = \(\) => load\(\);/);
});

test('each person gets a toggle list of the purchases, with the ones they do not use struck through', () => {
  assert.match(script, /<details class="person-detail" data-i="\$\{i\}"/);
  assert.match(script, /class="dgrid ditem\$\{d \? '' : ' off'\}"/);
  assert.match(script, /\$\{d \? fmt\(d\.sh\) : 'không dùng'\}/);
  // Open lists stay open when the page is drawn again.
  assert.match(script, /const openDetail = new Set\(\[\.\.\.\$\('detail'\)\.querySelectorAll\('details\[open\]'\)\]/);
  assert.match(html, /\.ditem\.off \.t,[\s\S]*?text-decoration: line-through;/);
});

test('required fields are marked and checked before anything is sent', () => {
  for (const id of ['f-w', 'f-a', 'f-date', 'r-date', 'p-amt', 'p-date']) {
    assert.match(html, new RegExp('id="' + id + '"[^>]*\\brequired\\b'), id + ' is required');
  }
  assert.match(script, /id="s-n\$\{i\}"[^>]*\brequired\b/, 'every name is required');
  assert.match(html, /\.tried input:invalid/);
  assert.match(script, /if \(!\$\('f-date'\)\.value\) \{\s*\$\('f-msg'\)\.textContent = 'Chọn ngày mua\.';/);
  assert.match(script, /if \(!\$\('p-date'\)\.value\) \{\s*\$\('p-msg'\)\.textContent = 'Chọn ngày chuyển\.';/);
});

test('the tax field accepts whole percentages and the page previews the amount rounded down', () => {
  const fns = new Function(
    script.match(/const yen = [^;]*;/)[0] +
      script.match(/const money = \(v\) => \{[\s\S]*?\n {6}\};/)[0] +
      script.match(/const taxOf = \(v\) => \{[\s\S]*?\n {6}\};/)[0] +
      'return { money, taxOf };',
  )();
  assert.equal(fns.money('¥1,234'), 1234);
  assert.ok(Number.isNaN(fns.money('0')));
  assert.equal(fns.taxOf(''), 0);
  assert.equal(fns.taxOf(' 8 '), 8);
  for (const v of ['8.5', '-1', '101', 'x']) assert.ok(Number.isNaN(fns.taxOf(v)), v);
  assert.match(script, /yen\(net \+ Math\.floor\(\(net \* \(tax \|\| 0\)\) \/ 100\)\)/);
  assert.match(script, /\{ date: \$\('f-date'\)\.value, w, p: \+\$\('f-p'\)\.value, a, off, offYen, tax, ex \}/);
});

test('a receipt sends every line with its tax rate and only the taxes edited to match the receipt', () => {
  assert.match(
    script,
    /lines: lines\.map\(\(l\) => \(\{ w: l\.w, a: l\.a, off: l\.off, offYen: l\.offYen, tax: l\.rate, ex: l\.ex \}\)\)/,
  );
  assert.match(script, /if \(el\.dataset\.rate in rTaxEdited\) taxes\[el\.dataset\.rate\] = v;/);
  assert.match(script, /save\(\s*'addReceipt'/);
});

test('the discount amount is filled in from the percentage, rounded down, and a hand-edited one is kept', () => {
  const fns = new Function(
    script.match(/const money = \(v\) => \{[\s\S]*?\n {6}\};/)[0] +
      script.match(/const taxOf = \(v\) => \{[\s\S]*?\n {6}\};/)[0] +
      script.match(/const offYenOf = \(v\) => \{[\s\S]*?\n {6}\};/)[0] +
      script.match(/function syncOff\([\s\S]*?\n {6}\}/)[0] +
      script.match(/function offError\([\s\S]*?\n {6}\}/)[0] +
      'return { offYenOf, syncOff, offError };',
  )();
  const el = (value) => {
    const bad = new Set();
    return { value, dataset: {}, classList: { toggle: (c, on) => (on ? bad.add(c) : bad.delete(c)) }, bad };
  };
  const a = el('299'),
    pct = el('20'),
    y = el('');
  fns.syncOff(a, pct, y);
  assert.equal(y.value, '59'); // 299 × 20% = 59.8
  y.value = '60'; // the receipt rounds the other way
  y.dataset.edited = '1';
  fns.syncOff(a, pct, y);
  assert.equal(y.value, '60');
  assert.ok(!y.bad.size);
  y.value = '299';
  fns.syncOff(a, pct, y);
  assert.ok(y.bad.has('bad')); // not less than the price
  pct.value = '';
  delete y.dataset.edited;
  fns.syncOff(a, pct, y);
  assert.equal(y.value, '');
  assert.equal(fns.offYenOf(''), 0);
  assert.equal(fns.offYenOf('¥1,000'), 1000);
  assert.ok(Number.isNaN(fns.offYenOf('-5')));
  assert.equal(fns.offError(300, 20, 60), '');
  assert.match(fns.offError(300, NaN, 0), /giảm giá/);
  assert.match(fns.offError(300, 0, NaN), /tiền giảm/);
  assert.match(fns.offError(300, 0, 300), /nhỏ hơn giá/);
});

test('row errors are looked up only as own keys, so an ID like constructor is not an error', () => {
  const m = script.match(/const errOf = \(id\) => \(Object\.hasOwn\(R\.errors, id\) \? R\.errors\[id\] : ''\);/);
  assert.ok(m);
  assert.doesNotMatch(script, /R\.errors\[it\.id\]/);
  assert.equal((script.match(/errOf\(it\.id\)/g) || []).length, 4);
  const errOf = new Function('R', 'return ' + m[0].slice('const errOf = '.length, -1))({
    errors: JSON.parse('{"__proto__":"lỗi","x":"lỗi x"}'),
  });
  assert.equal(errOf('constructor'), '');
  assert.equal(errOf('toString'), '');
  assert.equal(errOf('__proto__'), 'lỗi');
  assert.equal(errOf('x'), 'lỗi x');
});

test('a receipt photo is shrunk, read without touching the data, and only fills the form for checking', () => {
  // Shrunk to a JPEG before it is sent; the server gets only the base64 part.
  assert.match(script, /2000 \/ Math\.max\(p\.w, p\.h\)/);
  assert.match(script, /c\.toDataURL\('image\/jpeg', 0\.85\)/);
  assert.match(script, /data: d\.slice\(d\.indexOf\(','\) \+ 1\)/);
  // The photo is opened without a blob: URL, which the Apps Script frame may block, and is always redrawn so
  // its metadata (location, device, time) is never sent: a photo that can't be drawn says why instead.
  assert.doesNotMatch(script, /createObjectURL/);
  assert.match(script, /fr\.readAsDataURL\(file\)/);
  assert.doesNotMatch(script, /type: file\.type/);
  // A HEIC photo is recognised from its first bytes even when it is named .PNG.
  assert.match(script, /file\s*\.slice\(0, 12\)/);
  assert.match(script, /\^ftyp\(heic\|heix\|hevc/);
  assert.match(script, /'Đây là ảnh HEIC của iPhone/);
  // Read with call(), not run(): the answer is lines for the form, not new data, and nothing is saved.
  assert.match(script, /await call\('readReceipt', img\)/);
  assert.doesNotMatch(script, /run\('readReceipt'/);
  // What Gemini read goes into fields and text only, never into HTML.
  const fill = script.match(/function rFill\(r\) \{[\s\S]*?\n {6}\}/)[0];
  assert.doesNotMatch(fill, /innerHTML = (?!'')/);
  assert.match(fill, /\.value = l\.w;/);
  const warn = script.match(/function rShowWarnings\(list\) \{[\s\S]*?\n {6}\}/)[0];
  assert.match(warn, /li\.textContent = w;/);
  assert.doesNotMatch(warn, /innerHTML/);
  // A discount amount read from the receipt is kept, not recomputed from the percentage.
  assert.match(fill, /oy\.dataset\.edited = '1';/);
  // One tax rate for the whole receipt; lines follow it unless their own tax was changed.
  assert.match(html, /id="r-taxall"/);
  assert.match(script, /esc\(\$\('r-taxall'\)\.value\)/);
  assert.match(script, /if \(t\.dataset\.own\) return;/);
  assert.match(script, /else t\.dataset\.own = '1';/);
  // Tax is not taken from the photo.
  assert.doesNotMatch(fill, /l\.tax/);
  // The total is compared with the printed 合計.
  // Gemini reads 合計 too, so a match is only described as matching what Gemini read.
  assert.match(script, /'Khớp với 合計 Gemini đọc được \('/);
  assert.doesNotMatch(script, /合計 in trên hoá đơn/);
});

test('history shows the latest settles and says how many older ones are in the sheet', () => {
  assert.match(script, /D\.historyCount > D\.history\.length/);
  assert.match(script, /' lần cũ hơn xem trong trang "Lịch sử chốt"/);
});
