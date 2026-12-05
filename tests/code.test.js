// Tests for src/Code.js, run against an in-memory stand-in for Google Sheets.
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

// Sheets shows text written with a leading apostrophe without the apostrophe.
function cell(v) {
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
  return v === undefined || v === null ? '' : v;
}

class FakeSheet {
  constructor() {
    this.rows = [];
  }
  getLastRow() {
    return this.rows.length;
  }
  getRange(r, c, nr = 1, nc = 1) {
    const rows = this.rows;
    return {
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = [];
          for (let j = 0; j < nc; j++) row.push(cell((rows[r - 1 + i] || [])[c - 1 + j]));
          out.push(row);
        }
        return out;
      },
      setValues(values) {
        values.forEach((row, i) => {
          rows[r - 1 + i] = rows[r - 1 + i] || [];
          row.forEach((x, j) => {
            rows[r - 1 + i][c - 1 + j] = cell(x);
          });
        });
      },
      setValue(x) {
        this.setValues([[x]]);
      },
    };
  }
  appendRow(row) {
    this.rows.push(row.map(cell));
  }
  deleteRow(i) {
    this.rows.splice(i - 1, 1);
  }
  setFrozenRows() {}
}

let app;
let sheets;

beforeEach(() => {
  sheets = {};
  let uid = 0;
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new FakeSheet()),
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { getUuid: () => 'id-' + ++uid, formatDate: () => '2026-12-05 10:00' },
    HtmlService: {},
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  // google.script.run passes results to the page as JSON, so the tests do the same.
  app = {};
  for (const name of ['getData', 'addItem', 'deleteItem', 'saveSettings', 'settle']) {
    app[name] = (...args) => JSON.parse(JSON.stringify(ctx[name](...args)));
  }
});

const item = (p, a, ex = [false, false, false], w = 'Món') => ({ date: '2026-12-01', w, p, a, ex });

function addSample() {
  app.addItem(item(0, 4280, undefined, 'Siêu thị'));
  app.addItem(item(1, '1,000', undefined, 'Drugstore'));
  return app.addItem(item(2, 2150, undefined, 'Rau'));
}

test('first run creates the three sheets with default settings', () => {
  const d = app.getData();
  assert.deepEqual(Object.keys(sheets).sort(), ['Cài đặt', 'Khoản mua', 'Lịch sử chốt']);
  assert.deepEqual(d.names, ['Tôi', 'Bạn A', 'Bạn B']);
  assert.equal(d.step, 1);
  assert.deepEqual(d.carry, [0, 0, 0]);
  assert.equal(d.items.length, 0);
});

test('splits exactly in sixths of a yen and rounds transfers to whole yen', () => {
  const d = addSample();
  assert.deepEqual(d.result.owe, [14860, 14860, 14860]); // ¥2,476⅔ each, in sixths
  assert.deepEqual(d.result.r, [1804, -1477, -327]);
  assert.deepEqual(d.result.newCarry, [-4, 2, 2]); // −⅔, +⅓, +⅓
  assert.deepEqual(d.result.transfers, [
    { from: 1, to: 0, amt: 1477 },
    { from: 2, to: 0, amt: 327 },
  ]);
});

test('a person marked as not using an item does not pay for it', () => {
  const d = app.addItem(item(0, 900, [false, true, false]));
  assert.deepEqual(d.result.owe, [2700, 0, 2700]);
  assert.deepEqual(d.result.transfers, [{ from: 2, to: 0, amt: 450 }]);
});

test('rejects invalid items', () => {
  const bad = [
    item(0, 100, [true, true, true]),
    item(0, -5),
    item(0, 1.5),
    item(0, 0),
    item(5, 100),
    item(0, 100, undefined, ''),
    item(0, 100, undefined, 'x'.repeat(101)),
  ];
  for (const b of bad) assert.throws(() => app.addItem(b));
  assert.equal(app.getData().items.length, 0);
});

test('stores text as text so Sheets never runs it as a formula', () => {
  app.addItem(item(0, 600, undefined, '=IMPORTXML("http://x","//a")'));
  const stored = sheets['Khoản mua'].rows[1][2];
  assert.equal(stored, '=IMPORTXML("http://x","//a")');
  assert.equal(app.getData().items[0].w, '=IMPORTXML("http://x","//a")');
});

test('deletes one item by id', () => {
  const d = addSample();
  const after = app.deleteItem(d.items[1].id);
  assert.deepEqual(
    after.items.map((i) => i.w),
    ['Siêu thị', 'Rau'],
  );
});

test('settling keeps the remainder, records history and clears the items', () => {
  const d = addSample();
  const s = app.settle(d.version);
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.carry, [-4, 2, 2]);
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].tx, 'Bạn A → Tôi ¥1,477; Bạn B → Tôi ¥327');
  assert.deepEqual(s.history[0].carry, [-4, 2, 2]);
  const savedItems = JSON.parse(sheets['Lịch sử chốt'].rows[1][6]);
  assert.equal(savedItems.length, 3);
});

test('settling is refused when someone changed the data in between', () => {
  const d = addSample();
  app.addItem(item(0, 100));
  assert.throws(() => app.settle(d.version), /vừa có người thay đổi/);
  assert.equal(app.getData().items.length, 4);
});

test('settling with nothing to settle is refused', () => {
  const d = app.getData();
  assert.throws(() => app.settle(d.version), /Chưa có gì để chốt/);
});

test('settings validate names and rounding step', () => {
  const d = app.saveSettings({ names: ['An', 'Bình', 'Chi'], step: 100 });
  assert.deepEqual(d.names, ['An', 'Bình', 'Chi']);
  assert.equal(d.step, 100);
  assert.throws(() => app.saveSettings({ names: ['a', 'b', ''], step: 1 }));
  assert.throws(() => app.saveSettings({ names: ['a', 'b', 'c'], step: 5 }));
});

test('a broken carry in the settings sheet is reported instead of used', () => {
  app.getData();
  sheets['Cài đặt'].getRange(5, 2).setValue(1); // sum is no longer 0
  assert.throws(() => app.getData(), /Phần lẻ/);
});

test('over many settle periods nobody drifts: carry always equals an exact ledger', () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const life = [0n, 0n, 0n];
  let d = app.getData();
  for (let t = 0; t < 300; t++) {
    if (t % 50 === 0) d = app.saveSettings({ names: d.names, step: [1, 10, 100][(t / 50) % 3] });
    const count = Math.floor(rnd() * 5);
    for (let j = 0; j < count; j++) {
      const ex = [0, 1, 2].map(() => rnd() < 0.3);
      if (ex.every(Boolean)) ex[0] = false;
      const it = item(Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 20000), ex);
      d = app.addItem(it);
      const n = BigInt(ex.filter((x) => !x).length);
      life[it.p] += 6n * BigInt(it.a);
      ex.forEach((x, i) => {
        if (!x) life[i] -= (6n * BigInt(it.a)) / n;
      });
    }
    if (!d.items.length && !d.result.transfers.length) continue;
    const transfers = d.result.transfers;
    assert.ok(transfers.length <= 2);
    d = app.settle(d.version);
    for (const x of transfers) {
      assert.equal(x.amt % d.step, 0);
      life[x.to] -= 6n * BigInt(x.amt);
      life[x.from] += 6n * BigInt(x.amt);
    }
    d.carry.forEach((c, i) => assert.equal(BigInt(c), life[i]));
    assert.ok(d.carry.every((c) => Math.abs(c) < 6 * d.step));
  }
});
