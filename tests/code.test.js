// Tests for src/Code.js, run against an in-memory stand-in for Google Sheets.
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

const cell = (v) => (v === undefined || v === null ? '' : v);

// Like Sheets: text with a leading apostrophe is stored without it, and text starting with
// = + - @ would become a formula, which the app must never write.
function write(v) {
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) throw new Error('would run as a formula: ' + v);
  return cell(v);
}

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.failDeleteAfter = Infinity; // simulate Google stopping the script during a settle
    this.maxRows = 1000; // rows in the grid, like a new Google Sheet
    this.frozen = 0;
    this.checkboxRows = new Set(); // rows of columns F–H that got checkbox validation
  }
  getMaxRows() {
    return this.maxRows;
  }
  getMaxColumns() {
    return 26;
  }
  getFrozenRows() {
    return this.frozen;
  }
  insertRowsAfter(after, n) {
    assert.ok(after <= this.maxRows);
    this.maxRows += n;
  }
  getName() {
    return this.name;
  }
  getLastRow() {
    return this.rows.length;
  }
  getRange(r, c, nr = 1, nc = 1) {
    const rows = this.rows;
    const sheet = this;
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
            rows[r - 1 + i][c - 1 + j] = write(x);
          });
        });
      },
      setValue(x) {
        this.setValues([[x]]);
      },
      getValue() {
        return this.getValues()[0][0];
      },
      clearDataValidations() {},
      setDataValidation(rule) {
        if (sheet.failValidation) throw new Error('Exceeded maximum execution time');
        assert.equal(rule, 'checkbox');
        assert.deepEqual([c, nc], [6, 3]);
        for (let i = 0; i < nr; i++) sheet.checkboxRows.add(r + i);
      },
    };
  }
  appendRow(row) {
    this.rows.push(row.map(write));
    this.maxRows = Math.max(this.maxRows, this.rows.length);
  }
  deleteRow(i) {
    if (this.failDeleteAfter-- <= 0) throw new Error('Exceeded maximum execution time');
    // Like Sheets: the grid shrinks, and the last non-frozen row cannot be deleted.
    if (this.maxRows - 1 <= this.frozen) throw new Error('It is not possible to delete all non-frozen rows.');
    this.rows.splice(i - 1, 1);
    this.maxRows--;
  }
  setFrozenRows(n) {
    this.frozen = n;
  }
}

let app;
let sheets;
let ctx;

beforeEach(() => {
  sheets = {};
  let uid = 0;
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new FakeSheet(n)),
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      newDataValidation: () => ({ requireCheckbox: () => ({ build: () => 'checkbox' }) }),
    },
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
  // The fake sheet throws if any of this is written without a leading apostrophe.
  app.saveSettings({ names: ['=A1', '+1', '@x'], step: 1 });
  app.addItem(item(0, 600, undefined, '=IMPORTXML("http://x","//a")'));
  app.addItem(item(1, 300, undefined, '-SUM(1)'));
  const d = app.getData();
  assert.deepEqual(d.names, ['=A1', '+1', '@x']);
  assert.deepEqual(
    d.items.map((i) => i.w),
    ['=IMPORTXML("http://x","//a")', '-SUM(1)'],
  );
  const s = app.settle(d.version); // history text starts with the name "@x"
  assert.equal(s.history[0].tx, '@x → =A1 ¥300');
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

function settleStoppingAfter(deletes) {
  const d = addSample();
  sheets['Khoản mua'].failDeleteAfter = deletes;
  assert.throws(() => app.settle(d.version), /maximum execution time/);
  sheets['Khoản mua'].failDeleteAfter = Infinity;
  return d;
}

test('a settle stopped midway is finished by the next call, without double counting', () => {
  settleStoppingAfter(1);
  const d = app.getData();
  assert.equal(d.items.length, 0);
  assert.deepEqual(d.carry, [-4, 2, 2]);
  assert.equal(d.history.length, 1);
  assert.equal(JSON.parse(sheets['Lịch sử chốt'].rows[1][6]).length, 3);
  assert.equal(sheets['Cài đặt'].rows[9][1], '');
  assert.deepEqual(d.result.transfers, []);
});

test('a settle stopped before deleting anything is also finished, with one history row', () => {
  settleStoppingAfter(0);
  const d = app.addItem(item(0, 600)); // any later write finishes the settle first
  assert.equal(d.history.length, 1);
  assert.deepEqual(
    d.items.map((i) => i.a),
    [600],
  );
  assert.deepEqual(d.carry, [-4, 2, 2]);
});

test('a settle sent with the old version after an interrupted settle is refused', () => {
  const before = settleStoppingAfter(1);
  assert.throws(() => app.settle(before.version), /vừa có người thay đổi/);
  assert.equal(app.getData().history.length, 1);
});

test('settling with no items but a carried remainder to pay is allowed', () => {
  app.saveSettings({ names: ['A', 'B', 'C'], step: 10 });
  const d = app.addItem(item(0, 25));
  const s1 = app.settle(d.version);
  assert.deepEqual(s1.carry, [-20, 10, 10]); // −¥3⅓, +¥1⅔, +¥1⅔ left under the ¥10 step
  // With a ¥1 step the carried remainder alone now needs transfers.
  const s2 = app.saveSettings({ names: ['A', 'B', 'C'], step: 1 });
  assert.equal(s2.items.length, 0);
  assert.deepEqual(s2.result.transfers, [
    { from: 0, to: 1, amt: 2 },
    { from: 0, to: 2, amt: 1 },
  ]);
  const s3 = app.settle(s2.version);
  assert.equal(s3.history[0].n, 0);
  assert.deepEqual(s3.carry, s2.result.newCarry);
  assert.ok(s3.carry.every((c) => Math.abs(c) < 6));
});

test('a lock that cannot be taken stops the write with a clear message', () => {
  app.getData();
  ctx.LockService.getScriptLock = () => ({ tryLock: () => false, releaseLock() {} });
  assert.throws(() => app.addItem(item(0, 100)), /Có người khác đang ghi/);
});

test('a hand-typed row without an ID is reported and blocks settling', () => {
  const d = addSample();
  sheets['Khoản mua'].rows.push(['', '2026-12-02', 'Gõ tay', 1, 500, false, false, false]);
  const g = app.getData();
  assert.equal(g.warnings.length, 1);
  assert.match(g.warnings[0], /dòng 5/);
  assert.equal(g.result.ok, false);
  assert.throws(() => app.settle(d.version), /thiếu ID/);
});

test('an item id such as __proto__ cannot hide its error', () => {
  addSample();
  sheets['Khoản mua'].rows.push(['__proto__', '2026-12-02', 'Lạ', 9, 500, false, false, false]);
  const g = app.getData();
  assert.equal(g.result.ok, false);
});

test('sheets that already exist with another layout are rejected, not misread', () => {
  sheets['Khoản mua'] = new FakeSheet('Khoản mua');
  sheets['Khoản mua'].rows.push(['Ngày', 'Món / nơi mua', 'Ai trả', 'Số tiền (¥)']);
  assert.throws(() => app.getData(), /Khoản mua.*không đúng cấu trúc/);
});

test('a history sheet from before the settle id column gets the new header', () => {
  sheets['Lịch sử chốt'] = new FakeSheet('Lịch sử chốt');
  sheets['Lịch sử chốt'].rows.push([
    'Thời điểm chốt',
    'Số khoản',
    'Tổng chi (¥)',
    'Lệnh chuyển',
    'Phần lẻ trước (⅙ ¥)',
    'Phần lẻ sau (⅙ ¥)',
    'Các khoản đã chốt (JSON)',
  ]);
  app.getData();
  assert.equal(sheets['Lịch sử chốt'].rows[0][7], 'Mã lần chốt');
});

test('the purchases sheet never runs out of rows after many deletes and settles', () => {
  app.getData();
  let d;
  const s = sheets['Khoản mua'];
  s.maxRows = 4; // header plus three rows left in the grid
  for (let round = 0; round < 5; round++) {
    app.addItem(item(0, 300));
    app.addItem(item(1, 600));
    d = app.addItem(item(2, 900));
    d = app.settle(d.version);
    assert.equal(d.items.length, 0);
  }
  d = app.addItem(item(0, 300));
  d = app.deleteItem(d.items[0].id);
  assert.equal(d.items.length, 0);
  assert.ok(s.maxRows - s.rows.length >= 100);
});

const OLD_ITEM_HEADER = [
  'ID',
  'Ngày',
  'Món / nơi mua',
  'Ai trả (người số)',
  'Số tiền (¥)',
  'Người 1 không dùng',
  'Người 2 không dùng',
  'Người 3 không dùng',
];

test('use columns are named after the people and store who uses each item', () => {
  app.getData();
  app.saveSettings({ names: ['An', 'Bình', 'Chi'], step: 1 });
  const d = app.addItem(item(0, 900, [false, true, false]));
  const s = sheets['Khoản mua'];
  assert.deepEqual(s.rows[0].slice(5), ['An dùng', 'Bình dùng', 'Chi dùng']);
  assert.deepEqual([...s.rows[1].slice(5)], [true, false, true]);
  assert.ok(s.checkboxRows.has(2));
  assert.equal(s.checkboxRows.size, 1); // never the whole column
  assert.deepEqual(d.items[0].ex, [false, true, false]);
  app.saveSettings({ names: ['=A', 'Bình', 'Chi'], step: 1 });
  assert.equal(s.rows[0][5], '=A dùng');
});

test('a new sheet gets use columns named from the settings', () => {
  app.getData();
  assert.deepEqual(sheets['Khoản mua'].rows[0].slice(5), ['Tôi dùng', 'Bạn A dùng', 'Bạn B dùng']);
});

test('a sheet with the old "không dùng" columns is converted on first open', () => {
  app.getData();
  app.saveSettings({ names: ['An', 'Bình', 'Chi'], step: 1 });
  const s = sheets['Khoản mua'];
  s.rows = [
    OLD_ITEM_HEADER.slice(),
    ['a', '2026-01-01', 'Món A', 1, 300, false, false, false],
    ['b', '2026-01-01', 'Món B', 1, 300, true, false, true],
    ['', '', '', '', '', '', '', ''],
  ];
  const d = app.getData();
  assert.deepEqual(s.rows[0].slice(5), ['An dùng', 'Bình dùng', 'Chi dùng']);
  assert.deepEqual(s.rows[1].slice(5), [true, true, true]);
  assert.deepEqual(s.rows[2].slice(5), [false, true, false]);
  assert.deepEqual(s.rows[3].slice(5), ['', '', '']); // empty rows stay empty
  assert.deepEqual([...s.checkboxRows].sort(), [2, 3, 4]);
  assert.deepEqual(
    d.items.map((i) => i.ex),
    [
      [false, false, false],
      [true, false, true],
    ],
  );
  assert.deepEqual(d.result.owe, [600, 600 + 1800, 600]); // in sixths: A split 3 ways, B for person 2 only
  // Opening again changes nothing.
  app.getData();
  assert.deepEqual(s.rows[2].slice(5), [false, true, false]);
});

test('an old-layout sheet is read with the old meaning if nothing has converted it yet', () => {
  app.getData();
  const s = sheets['Khoản mua'];
  s.rows = [OLD_ITEM_HEADER.slice(), ['b', '2026-01-01', 'Món B', 1, 300, true, false, true]];
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.read_().items[0].ex)), [true, false, true]);
});

test('saving names from the page keeps the rounding step set in the sheet', () => {
  app.saveSettings({ names: ['A', 'B', 'C'], step: 100 });
  const d = app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  assert.deepEqual(d.names, ['An', 'Bình', 'Chi']);
  assert.equal(d.step, 100);
});

test('a conversion stopped midway is redone from scratch, never flipped twice', () => {
  app.getData();
  const s = sheets['Khoản mua'];
  s.rows = [OLD_ITEM_HEADER.slice(), ['b', '2026-01-01', 'Món B', 1, 300, true, false, true]];
  s.failValidation = true;
  assert.throws(() => app.getData(), /Exceeded/);
  assert.deepEqual([...s.rows[1].slice(5)], [true, false, true]); // nothing changed yet
  s.failValidation = false;
  const d = app.getData();
  assert.deepEqual([...s.rows[1].slice(5)], [false, true, false]);
  assert.deepEqual(d.items[0].ex, [true, false, true]);
});

test('names that would recreate the old headers are refused', () => {
  app.getData();
  assert.throws(
    () => app.saveSettings({ names: ['Người 1 không', 'Người 2 không', 'Người 3 không'] }),
    /trùng tiêu đề cột kiểu cũ/,
  );
  const d = app.saveSettings({ names: ['Người 1 không', 'B', 'C'] }); // one match alone is harmless
  assert.equal(sheets['Khoản mua'].rows[0][5], 'Người 1 không dùng');
  assert.equal(app.addItem(item(0, 300, [false, true, true])).items[0].ex[1], true);
  assert.deepEqual(d.names, ['Người 1 không', 'B', 'C']);
});

const shownOf = (d) => ({ step: d.step, transfers: d.result.transfers, newCarry: d.result.newCarry });

test('settling checks the numbers shown, so a rounding step changed in the sheet is caught', () => {
  const d = addSample();
  sheets['Cài đặt'].rows[3][1] = 100; // someone edits B4 by hand; the version does not change
  assert.throws(() => app.settle(d.version, shownOf(d)), /Số tiền vừa thay đổi/);
  const fresh = app.getData();
  assert.equal(fresh.items.length, 3); // nothing was settled
  assert.equal(fresh.history.length, 0);
  const s = app.settle(fresh.version, shownOf(fresh));
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.carry, fresh.result.newCarry);
});

test('settling also catches an amount edited by hand in the sheet', () => {
  const d = addSample();
  sheets['Khoản mua'].rows[1][4] = 9999;
  assert.throws(() => app.settle(d.version, shownOf(d)), /Số tiền vừa thay đổi/);
});
