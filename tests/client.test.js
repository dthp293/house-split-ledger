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

test('the page script parses', () => {
  assert.doesNotThrow(() => new Function(script));
});

test('fractions of a yen are shown with fraction characters', () => {
  const fmt6 = new Function(
    script.match(/const FR = [^;]*;/)[0] +
      script.match(/function fmt6\(u, sign\) \{[\s\S]*?\n {6}\}/)[0] +
      'return fmt6;',
  )();
  assert.equal(fmt6(14860), '¥2,476⅔');
  assert.equal(fmt6(-4, true), '−¥⅔');
  assert.equal(fmt6(2, true), '+¥⅓');
  assert.equal(fmt6(0), '¥0');
  assert.equal(fmt6(600), '¥100');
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
    const raw = new RegExp('\\$\\{' + field.replace('.', '\\.') + '\\}');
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
  assert.match(script, /ex = \[0, 1, 2\]\.map\(\(i\) => !\$\('f-use' \+ i\)\.checked\)/);
  assert.match(script, /\$\('f-use' \+ i\)\.checked = true/);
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
  assert.match(script, /okBuys = buys\.filter\(\(it\) => !R\.errors\[it\.id\]\)/);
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
