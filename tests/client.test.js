// Checks for the browser script inside src/index.html.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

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
  for (const field of ['it.w', 'it.date', 'h.tx', 'h.d', 'd.w', 'n', 'w', 'err', 'nm(i)', 'nm(t.from)', 'nm(t.to)']) {
    const raw = new RegExp('\\$\\{' + field.replace('.', '\\.') + '\\}');
    assert.equal(raw.test(script), false, field + ' is inserted without esc()');
  }
});

test('settling sends the version seen when the confirm box opened, not a reloaded one', () => {
  assert.match(
    script,
    /settleVersion = D\.version;\s*settleShown = \{ step: D\.step, transfers: D\.result\.transfers, newCarry: D\.result\.newCarry \};\s*\$\('confirm'\)\.hidden = false;/,
  );
  assert.match(script, /run\('settle', \[settleVersion, settleShown\]/);
  assert.match(script, /!\$\('confirm'\)\.hidden && D\.version !== settleVersion/);
});

test('the add form ticks everyone by default and sends who does not use the item', () => {
  assert.match(script, /\$\('f-use' \+ i\)\?\.checked \?\? true/);
  assert.match(script, /ex = \[0, 1, 2\]\.map\(\(i\) => !\$\('f-use' \+ i\)\.checked\)/);
  assert.match(script, /\$\('f-use' \+ i\)\.checked = true/);
});
