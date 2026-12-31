// Tests for src/Code.js, run against an in-memory stand-in for Google Sheets.
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

const { FakeSheet } = require('./fake-sheets');

let app;
let sheets;
let ctx;
// Script Properties, the requests sent to Gemini, and the stand-in for Gemini's answer.
let props;
let fetches;
let gemini;
let sleeps;
let logs;
// The script cache (photo read counts) and the temporary key of the person using the app.
let cache;
let userKey;

beforeEach(() => beforeEachReset());

function beforeEachReset() {
  sheets = {};
  let uid = 0;
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    getSheets: () => Object.values(sheets),
    insertSheet: (n) => {
      assert.ok(!sheets[n], 'a sheet named ' + n + ' already exists');
      sheets[n] = new FakeSheet(n);
      sheets[n].book = sheets;
      return sheets[n];
    },
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      newDataValidation: () => ({ requireCheckbox: () => ({ build: () => 'checkbox' }) }),
      ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
      GroupControlTogglePosition: { BEFORE: 'BEFORE', AFTER: 'AFTER' },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      getUuid: () => 'id-' + ++uid,
      formatDate: () => '2026-12-05 10:00',
      sleep: (ms) => sleeps.push(ms),
    },
    HtmlService: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null) }) },
    console: { log: (m) => logs.push(m) },
    CacheService: {
      getScriptCache: () => ({ get: (k) => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, v) }),
    },
    Session: { getTemporaryActiveUserKey: () => userKey },
    UrlFetchApp: {
      fetch: (url, opt) => {
        fetches.push({ url, opt });
        const [code, body] = gemini(url, opt);
        return { getResponseCode: () => code, getContentText: () => body };
      },
    },
  };
  props = {};
  fetches = [];
  sleeps = [];
  logs = [];
  cache = new Map();
  userKey = 'user-a';
  gemini = () => [500, ''];
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  // google.script.run passes results to the page as JSON, so the tests do the same.
  app = {};
  for (const name of [
    'getData',
    'addItem',
    'addReceipt',
    'deleteItem',
    'saveSettings',
    'settle',
    'markPaid',
    'readReceipt',
  ]) {
    app[name] = (...args) => JSON.parse(JSON.stringify(ctx[name](...args)));
  }
}

const item = (p, a, ex = [false, false, false], w = 'Món') => ({ date: '2026-12-01', w, p, a, ex });

const shownOf = (d) => ({ step: d.step, transfers: d.result.transfers, newCarry: d.result.newCarry });

// Ghi một lần chuyển như trang làm: kèm phiên bản và các số đang hiện.
const pay = (d, from, to, amt) => app.markPaid(d.version, shownOf(d), { from, to, amt, date: '2026-12-05' });

// Ghi đúng mọi lệnh đang hiện, như khi mọi người đã chuyển xong.
function payAll(d) {
  for (const t of d.result.transfers.slice()) d = pay(d, t.from, t.to, t.amt);
  assert.deepEqual(d.result.transfers, []);
  return d;
}

const settleAll = (d) => {
  const p = payAll(d);
  return app.settle(p.version, shownOf(p));
};

function addSample() {
  app.addItem(item(0, 4280, undefined, 'Siêu thị'));
  app.addItem(item(1, '1,000', undefined, 'Drugstore'));
  return app.addItem(item(2, 2150, undefined, 'Rau'));
}

test('first run creates the three sheets, one spending sheet per person, and default settings', () => {
  const d = app.getData();
  assert.deepEqual(Object.keys(sheets).sort(), [
    'Chi tiêu - Bạn A',
    'Chi tiêu - Bạn B',
    'Chi tiêu - Tôi',
    'Cài đặt',
    'Khoản mua',
    'Lịch sử chốt',
  ]);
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
  for (const b of bad) {
    // Refused by a check of the app, not by a crash.
    assert.throws(() => app.addItem(b), /không hợp lệ|bắt buộc|phải|Nhập|dài quá|ít nhất|quá/, JSON.stringify(b));
  }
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
  const s = settleAll(d); // the transfer row text and the history text start with the name "@x"
  assert.equal(s.history[0].tx, 'Đã chuyển: @x → =A1 ¥300 (2026-12-05)');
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
  const s = settleAll(d);
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.carry, [-4, 2, 2]);
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].tx, 'Đã chuyển: Bạn A → Tôi ¥1,477 (2026-12-05); Bạn B → Tôi ¥327 (2026-12-05)');
  assert.equal(s.history[0].n, 3); // purchases only
  assert.equal(s.history[0].total, 7430); // transfers are not spending
  assert.deepEqual(s.history[0].carry, [-4, 2, 2]);
  const savedItems = JSON.parse(sheets['Lịch sử chốt'].rows[1][6]);
  assert.equal(savedItems.length, 5); // 3 purchases and 2 transfers
  assert.deepEqual(Object.keys(savedItems[4]), ['id', 'date', 'w', 'p', 'a', 'ex']); // same fields as before
});

test('settling without the numbers shown in the confirm box is refused', () => {
  const p = payAll(addSample());
  for (const shown of [undefined, null, {}]) {
    assert.throws(() => app.settle(p.version, shown), /Số tiền vừa thay đổi/);
  }
  assert.equal(app.getData().history.length, 0);
  assert.equal(app.settle(p.version, shownOf(p)).history.length, 1);
});

test('settling is refused when someone changed the data in between', () => {
  const d = addSample();
  app.addItem(item(0, 100));
  assert.throws(() => app.settle(d.version, shownOf(d)), /vừa có người thay đổi/);
  assert.equal(app.getData().items.length, 4);
});

test('settling with nothing to settle is refused', () => {
  const d = app.getData();
  assert.throws(() => app.settle(d.version, shownOf(d)), /Chưa có gì để chốt/);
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
    // Sometimes someone pays a different amount first; the app then shows what is still owed.
    if (d.result.transfers.length && rnd() < 0.3) {
      const t = d.result.transfers[0];
      const amt = 1 + Math.floor(rnd() * 2 * t.amt);
      d = pay(d, t.from, t.to, amt);
      life[t.to] -= 6n * BigInt(amt);
      life[t.from] += 6n * BigInt(amt);
    }
    const transfers = d.result.transfers;
    assert.ok(transfers.length <= 2);
    if (!d.items.length) continue;
    d = settleAll(d);
    for (const x of transfers) {
      assert.equal(x.amt % d.step, 0);
      life[x.to] -= 6n * BigInt(x.amt);
      life[x.from] += 6n * BigInt(x.amt);
    }
    d.carry.forEach((c, i) => assert.equal(BigInt(c), life[i]));
    assert.ok(d.carry.every((c) => Math.abs(c) < 6 * d.step));
  }
});

// Rows next to each other are deleted with one call, so a blank row splits the book into two blocks:
// a settle can then stop between them.
function splitBook() {
  const s = sheets['Khoản mua'];
  s.rows.splice(3, 0, []);
}

function settleStoppingAfter(deletes) {
  const d = payAll(addSample());
  if (deletes > 0) splitBook();
  sheets['Khoản mua'].failDeleteAfter = deletes;
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  sheets['Khoản mua'].failDeleteAfter = Infinity;
  return d;
}

test('a settle stopped midway is finished by the next call, without double counting', () => {
  settleStoppingAfter(1);
  const d = app.getData();
  assert.equal(d.items.length, 0);
  assert.deepEqual(d.carry, [-4, 2, 2]);
  assert.equal(d.history.length, 1);
  assert.equal(JSON.parse(sheets['Lịch sử chốt'].rows[1][6]).length, 5);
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
  assert.throws(() => app.settle(before.version, shownOf(before)), /vừa có người thay đổi/);
  assert.equal(app.getData().history.length, 1);
});

test('settling with no items but a carried remainder to pay is allowed', () => {
  app.saveSettings({ names: ['A', 'B', 'C'], step: 10 });
  const d = app.addItem(item(0, 25));
  const s1 = settleAll(d);
  assert.deepEqual(s1.carry, [-20, 10, 10]); // −¥3⅓, +¥1⅔, +¥1⅔ left under the ¥10 step
  // With a ¥1 step the carried remainder alone now needs transfers.
  const s2 = app.saveSettings({ names: ['A', 'B', 'C'], step: 1 });
  assert.equal(s2.items.length, 0);
  assert.deepEqual(s2.result.transfers, [
    { from: 0, to: 1, amt: 2 },
    { from: 0, to: 2, amt: 1 },
  ]);
  assert.throws(() => app.settle(s2.version, shownOf(s2)), /Còn 2 lệnh chuyển/);
  const s3 = settleAll(s2); // only transfer rows: the period can still be settled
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
  assert.throws(() => app.settle(d.version, shownOf(d)), /thiếu ID/);
});

test('an item id such as __proto__ cannot hide its error', () => {
  addSample();
  sheets['Khoản mua'].rows.push(['__proto__', '2026-12-02', 'Lạ', 9, 500, false, false, false]);
  const g = app.getData();
  assert.equal(g.result.ok, false);
  assert.ok(Object.hasOwn(g.result.errors, '__proto__'));
});

test('item ids such as constructor or toString are ordinary rows, not errors', () => {
  addSample();
  for (const id of ['constructor', 'toString', 'hasOwnProperty']) {
    sheets['Khoản mua'].rows.push([id, '2026-12-02', 'Món ' + id, 1, 600, true, true, true]);
  }
  const g = app.getData();
  assert.equal(g.result.ok, true);
  assert.deepEqual(Object.keys(g.result.errors), []);
  assert.equal(g.result.total, 7430 + 3 * 600);
  assert.deepEqual(g.result.detail[0].map((x) => x.id).slice(-3), ['constructor', 'toString', 'hasOwnProperty']);
  // The server's own error map has no inherited keys either.
  assert.equal(Object.getPrototypeOf(ctx.compute_(ctx.read_()).errors), null);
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
    d = settleAll(d);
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
    ['', '', '', '', '', '=IMPORTXML("x")', true, 7], // text in an otherwise empty row
  ];
  const d = app.getData();
  assert.deepEqual(s.rows[0].slice(5), ['An dùng', 'Bình dùng', 'Chi dùng']);
  assert.deepEqual(s.rows[1].slice(5), [true, true, true]);
  assert.deepEqual(s.rows[2].slice(5), [false, true, false]);
  assert.deepEqual(s.rows[3].slice(5), ['', '', '']); // empty rows stay empty
  // Kept as it was, and written back as text, never as a formula (the stand-in throws on a formula).
  assert.deepEqual(s.rows[4].slice(5), ['=IMPORTXML("x")', true, 7]);
  assert.deepEqual([...s.checkboxRows].sort(), [2, 3, 4, 5]);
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

test('settling checks the numbers shown, so a rounding step changed in the sheet is caught', () => {
  const d = payAll(addSample());
  sheets['Cài đặt'].rows[3][1] = 100; // someone edits B4 by hand; the version does not change
  assert.throws(() => app.settle(d.version, shownOf(d)), /Số tiền vừa thay đổi/);
  const fresh = app.getData();
  assert.equal(fresh.items.length, 5); // nothing was settled
  assert.equal(fresh.history.length, 0);
  const s = settleAll(fresh);
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.carry, fresh.result.newCarry);
});

test('settling also catches an amount edited by hand in the sheet', () => {
  const d = payAll(addSample());
  sheets['Khoản mua'].rows[1][4] = 9999;
  assert.throws(() => app.settle(d.version, shownOf(d)), /Số tiền vừa thay đổi/);
});

/* ---------- Ghi "Đã chuyển" ---------- */

const plain = (x) => JSON.parse(JSON.stringify(x));

test('recording one shown transfer leaves the other transfer and the remainders unchanged', () => {
  for (const step of [1, 10, 100]) {
    beforeEachReset();
    app.saveSettings({ names: ['A', 'B', 'C'], step });
    const d = addSample();
    assert.equal(d.result.transfers.length, 2);
    const [t1, t2] = d.result.transfers;
    const after = pay(d, t1.from, t1.to, t1.amt);
    assert.deepEqual(after.result.transfers, [t2]);
    assert.deepEqual(after.result.newCarry, d.result.newCarry);
    for (const k of ['total', 'paid', 'owe', 'detail']) assert.deepEqual(after.result[k], d.result[k]);
    assert.equal(after.result.sent[t1.from], t1.amt);
    assert.equal(after.result.got[t1.to], t1.amt);
  }
});

test('money already transferred is kept when a purchase is added afterwards', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'], step: 1 });
  app.addItem(item(2, 3000, [true, false, true])); // Chi paid 3,000 for Bình
  let d = app.addItem(item(0, 2000, [true, false, true])); // An paid 2,000 for Bình
  assert.deepEqual(d.result.transfers, [
    { from: 1, to: 2, amt: 3000 },
    { from: 1, to: 0, amt: 2000 },
  ]);
  pay(d, 1, 2, 3000); // Bình pays Chi
  d = app.addItem(item(0, 900)); // An pays 900 for all three
  assert.deepEqual(d.result.transfers, [
    { from: 1, to: 0, amt: 2300 },
    { from: 2, to: 0, amt: 300 },
  ]);
  assert.equal(d.result.total, 5900);
});

test('a different amount or the wrong person is recorded as it happened and the rest is recomputed', () => {
  let d = addSample(); // Bạn A → Tôi 1,477; Bạn B → Tôi 327
  d = pay(d, 1, 0, 1000); // Bạn A paid less
  assert.deepEqual(d.result.transfers, [
    { from: 1, to: 0, amt: 477 },
    { from: 2, to: 0, amt: 327 },
  ]);
  d = pay(d, 2, 1, 327); // Bạn B paid Bạn A instead of Tôi
  assert.deepEqual(d.result.transfers, [{ from: 1, to: 0, amt: 804 }]);
  assert.deepEqual(d.result.newCarry, [-4, 2, 2]);
  d = pay(d, 1, 0, 900); // Bạn A overpays by 96
  assert.deepEqual(d.result.transfers, [{ from: 0, to: 1, amt: 96 }]);
});

test('undoing a recorded transfer restores what was owed', () => {
  const d = addSample();
  const p = pay(d, 1, 0, 1477);
  const row = p.items.find((it) => it.pay);
  assert.match(row.id, /^pay:2:1:1477:/);
  const u = app.deleteItem(row.id);
  assert.deepEqual(u.result.transfers, d.result.transfers);
  assert.ok(u.version > p.version);
});

test('recording a transfer is refused for stale pages, changed numbers and bad input', () => {
  const d = addSample();
  const p = pay(d, 1, 0, 1477);
  // The same page records the same transfer again (double click, or the receiver also pressed it).
  assert.throws(() => pay(d, 1, 0, 1477), /vừa có người thay đổi/);
  assert.equal(app.getData().items.filter((it) => it.pay).length, 1);
  sheets['Cài đặt'].rows[3][1] = 10; // B4 edited by hand
  assert.throws(() => pay(p, 2, 0, 327), /Số tiền vừa thay đổi/);
  sheets['Cài đặt'].rows[3][1] = 1;
  assert.throws(() => app.markPaid(p.version, undefined, { from: 2, to: 0, amt: 327 }), /Số tiền vừa thay đổi/);
  for (const bad of [
    { from: 0, to: 0, amt: 5 },
    { from: 0, to: 3, amt: 5 },
    { from: 0, to: 1, amt: 0 },
    { from: 0, to: 1, amt: -5 },
    { from: 0, to: 1, amt: 1.5 },
    { from: 0, to: 1, amt: 1e9 + 1 },
    { from: 0, to: 1, amt: '1e3' },
  ]) {
    assert.throws(() => app.markPaid(p.version, shownOf(p), bad));
  }
  assert.equal(app.markPaid(p.version, shownOf(p), { from: 2, to: 0, amt: '¥3,27' }).result.transfers.length, 0);
});

test('settling is refused while transfers remain', () => {
  const d = addSample();
  assert.throws(() => app.settle(d.version, shownOf(d)), /Còn 2 lệnh chuyển/);
  const p = pay(d, 1, 0, 1477);
  assert.throws(() => app.settle(p.version, shownOf(p)), /Còn 1 lệnh chuyển/);
  assert.equal(app.getData().history.length, 0);
});

test('a transfer row edited by hand, or copied, is an error that blocks settling', () => {
  const edits = [
    (r) => (r[4] = 1500), // amount
    (r) => (r[3] = 3), // sender
    (r) => (r[7] = true), // a second receiver
    (r) => (r[5] = false), // no receiver
    (r) => (r[0] = 'pay:2:2:1477:x'), // receiver = sender
  ];
  for (const edit of edits) {
    beforeEachReset();
    const p = payAll(addSample());
    const rows = sheets['Khoản mua'].rows;
    edit(rows.find((r) => String(r[0]).startsWith('pay:2:1:')));
    const g = app.getData();
    assert.equal(g.result.ok, false);
    assert.throws(() => app.settle(g.version, shownOf(g)));
    assert.equal(g.history.length, 0, String(p.version));
  }
  beforeEachReset();
  payAll(addSample());
  const rows = sheets['Khoản mua'].rows;
  rows.push(rows[rows.length - 1].slice()); // copied row
  const g = app.getData();
  assert.equal(g.result.ok, false);
  assert.match(Object.values(g.result.errors)[0], /trùng/);
  // The app can't tell which copy is real, so it refuses to delete either; the extra row is removed in the sheet.
  const copyId = rows[rows.length - 1][0];
  assert.throws(() => app.deleteItem(copyId), /nhiều dòng/);
  assert.equal(rows.filter((r) => r[0] === copyId).length, 2);
  rows.pop();
  const after = app.getData();
  assert.equal(after.result.ok, true);
  assert.equal(after.result.transfers.length, 0);
  app.settle(after.version, shownOf(after));
});

test('a copied row edited above the original is never deleted in place of it', () => {
  const d = app.addItem(item(0, 3000, undefined, 'Gạo'));
  const rows = sheets['Khoản mua'].rows;
  const copy = rows[1].slice();
  copy[2] = 'Thịt';
  copy[3] = 2;
  copy[4] = 900;
  rows.splice(1, 0, copy); // pasted above the original
  for (const id of [copy[0], rows[2][0]]) assert.throws(() => app.deleteItem(id), /nhiều dòng/);
  assert.deepEqual(
    rows.slice(1).map((r) => r[4]),
    [900, 3000],
  );
  assert.equal(app.getData().version, d.version);
});

test('a row copied while it is being deleted makes the delete refuse instead of removing both', () => {
  const d = app.addItem(item(0, 3000, undefined, 'Gạo'));
  const s = sheets['Khoản mua'];
  const getRange = s.getRange.bind(s);
  let n = 0;
  s.getRange = (...a) => {
    const range = getRange(...a);
    if (a[0] !== 'A1:I') return range;
    // The second read of the call is the one deleteItem checks for copies. Right after it found one row, someone
    // pastes a copy, so only the scan just before deleting can see it.
    if (++n === 2) {
      const values = range.getValues();
      s.rows.push(s.rows[1].slice());
      return { ...range, getValues: () => values };
    }
    return range;
  };
  assert.throws(() => app.deleteItem(d.items[0].id), /nhiều dòng/);
  assert.equal(s.rows.filter((r) => r[0] === d.items[0].id).length, 2);
  assert.equal(app.getData().version, d.version);
});

test('settling deletes the right rows even if someone inserts a row in the sheet meanwhile', () => {
  addSample();
  splitBook();
  const s = sheets['Khoản mua'];
  const del = s.deleteRows.bind(s);
  let once = true;
  s.deleteRows = (i, n) => {
    del(i, n);
    if (once) {
      once = false;
      s.rows.splice(1, 0, ['typed-in', '2026-12-02', 'Gõ tay', 1, 500, true, true, true]); // inserted above
    }
  };
  settleAll(app.getData());
  assert.deepEqual(
    s.rows
      .slice(1)
      .filter((r) => r[0] !== undefined)
      .map((r) => r[0]),
    ['typed-in'],
  );
  const g = app.getData();
  assert.equal(g.history.length, 1);
  assert.equal(g.history[0].n, 3);
});

test('amounts and people are taken only from digits, never from loose number formats or empty values', () => {
  for (const a of ['1e3', '0x1F', '0b11', '5.', ' ', '']) assert.throws(() => app.addItem(item(0, a)), String(a));
  for (const p of [null, '', false, '1.0']) assert.throws(() => app.addItem(item(p, 100)), String(p));
  const d = app.addItem(item(0, '1,200'));
  assert.equal(d.items[0].a, 1200);
  for (const bad of [
    { from: null, to: 1, amt: 5 },
    { from: '', to: 1, amt: 5 },
    { from: 0, to: false, amt: 5 },
    { from: 0, to: 1, amt: '0x1F' },
  ]) {
    assert.throws(() => pay(d, bad.from, bad.to, bad.amt), JSON.stringify(bad));
  }
});

test('payer and amount cells edited by hand to something other than a number are errors', () => {
  for (const edit of [(r) => (r[4] = true), (r) => (r[4] = '1e2'), (r) => (r[3] = true), (r) => (r[3] = '')]) {
    beforeEachReset();
    app.addItem(item(0, 300));
    edit(sheets['Khoản mua'].rows[1]);
    const g = app.getData();
    assert.equal(g.result.ok, false);
    assert.equal(Object.keys(g.result.errors).length, 1);
  }
});

test('remainders edited by hand to huge numbers are refused instead of losing precision', () => {
  app.getData();
  const st = sheets['Cài đặt'].rows;
  st[4][1] = 1e17;
  st[5][1] = -1e17;
  assert.throws(() => app.getData(), /Phần lẻ/);
  st[4][1] = 599;
  st[5][1] = -599;
  assert.equal(app.getData().carry[0], 599);
});

test('a page loaded while someone settles is read again inside the lock', () => {
  addSample();
  const read = ctx.read_;
  let first = true;
  ctx.read_ = () => {
    const st = read();
    if (first) {
      first = false;
      sheets['Cài đặt'].rows[7][1] = st.version + 1; // a settle finished between the two reads
    }
    return st;
  };
  const g = app.getData();
  ctx.read_ = read;
  assert.equal(g.version, ctx.read_().version);
});

test('older code reading transfer rows as purchases gets the same balances', () => {
  const d = payAll(addSample());
  const p = pay(d, 0, 2, 50); // an extra transfer, so balances are not zero
  const st = ctx.read_();
  const asPurchases = plain(ctx.compute_({ ...st, items: st.items.map((it) => ({ ...it, pay: false })) }));
  for (const k of ['net', 'r', 'newCarry', 'transfers']) assert.deepEqual(asPurchases[k], p.result[k]);
  assert.notEqual(asPurchases.total, p.result.total); // only the spending figures differ
});

test('adding purchases is refused once the period is too long to store in one history row', () => {
  app.getData();
  const rows = sheets['Khoản mua'].rows;
  for (let i = 0; ctx.itemsJson_(ctx.read_().items).length <= 40000; i++) {
    rows.push(['id-x' + i, '2026-12-01', 'x'.repeat(60), 1, 100, true, true, true]);
  }
  assert.throws(() => app.addItem(item(0, 100)), /quá dài/);
  const d = app.getData();
  assert.equal(d.result.transfers.length, 2);
  const s = settleAll(d); // recording transfers and settling still work
  assert.equal(s.items.length, 0);
});

test('undoing a row that a settle already moved to history is refused, not silently ignored', () => {
  const d = payAll(addSample());
  const payId = d.items.find((it) => it.pay).id;
  settleAll(app.getData());
  assert.throws(() => app.deleteItem(payId), /không còn trong kỳ hiện tại/);
  assert.equal(app.getData().history.length, 1);
});

test('a column inserted or deleted around the use columns stops the app instead of splitting wrongly', () => {
  const shift = [
    (r) => r.splice(5, 0, r === sheets['Khoản mua'].rows[0] ? 'Ghi chú' : ''), // inserted before F
    (r) => r.splice(5, 1), // F deleted
    (r) => r.splice(6, 0, r === sheets['Khoản mua'].rows[0] ? 'Ghi chú' : ''), // inserted inside F–H
  ];
  for (const edit of shift) {
    beforeEachReset();
    app.addItem(item(0, 3000));
    sheets['Khoản mua'].rows.forEach(edit);
    assert.throws(() => app.getData(), /Cột F–H/);
  }
});

test('a renamed settings or purchases tab is not silently recreated once there is history', () => {
  for (const name of ['Cài đặt', 'Khoản mua']) {
    beforeEachReset();
    settleAll(payAll(addSample()));
    sheets[name + ' (cũ)'] = sheets[name];
    delete sheets[name];
    assert.throws(() => app.getData(), /đặt lại đúng tên/);
    assert.equal(sheets[name], undefined);
  }
});

test('blank remainder cells are refused instead of read as zero', () => {
  settleAll(payAll(addSample()));
  [4, 5, 6].forEach((i) => (sheets['Cài đặt'].rows[i][1] = ''));
  assert.throws(() => app.getData(), /Phần lẻ sau/);
});

test('history stores the amounts the settle used, even if a row was edited while it was stopped', () => {
  const d = payAll(addSample());
  const hs = sheets['Lịch sử chốt'];
  const append = hs.appendRow.bind(hs);
  hs.appendRow = () => {
    throw new Error('Exceeded maximum execution time');
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  hs.appendRow = append;
  sheets['Khoản mua'].rows.find((r) => r[2] === 'Siêu thị')[4] = 9999; // edited by hand meanwhile
  const g = app.getData();
  assert.equal(g.history.length, 1);
  const saved = JSON.parse(hs.rows[1][6]);
  assert.equal(saved.find((it) => it.w === 'Siêu thị').a, 4280);
  assert.equal(
    saved.filter((it) => !it.id.startsWith('pay:')).reduce((t, it) => t + it.a, 0),
    g.history[0].total,
  );
});

test('a stopped settle whose history row is no longer last is not written twice', () => {
  settleStoppingAfter(0); // history row written, nothing deleted yet
  const hs = sheets['Lịch sử chốt'];
  hs.rows.push(['2026-11-01 09:00', 1, 100, 'x', '[0,0,0]', '[0,0,0]', '[]', 'other']); // a row added below it
  const g = app.getData();
  assert.equal(hs.rows.length, 3);
  assert.equal(g.items.length, 0);
});

test('the three names must be different', () => {
  assert.throws(() => app.saveSettings({ names: ['An', 'an', 'Chi'] }), /khác nhau/);
  assert.deepEqual(app.saveSettings({ names: ['An', 'Bình', 'Chi'] }).names, ['An', 'Bình', 'Chi']);
});

test('amounts sent as arrays or other non-text values are refused', () => {
  for (const a of [[5], [1, 2], true, {}]) assert.throws(() => app.addItem(item(0, a)), JSON.stringify(a));
});

test('deleting with a blank or missing ID is refused and leaves hand-typed rows alone', () => {
  addSample();
  sheets['Khoản mua'].appendRow(['', "'2026-12-02", 'Gõ tay', 0, 500, true, true, true]);
  sheets['Khoản mua'].appendRow(['', "'2026-12-02", 'Gõ tay 2', 1, 300, true, true, true]);
  const before = app.getData();
  for (const id of ['', '   ', null, undefined, 0]) {
    assert.throws(() => app.deleteItem(id), /Thiếu ID/);
  }
  assert.equal(sheets['Khoản mua'].rows.length, 1 + 5);
  const after = app.getData();
  assert.equal(after.version, before.version);
  assert.deepEqual(after.warnings, before.warnings);
});

test('an exact half-step tie at a ¥10 or ¥100 step rounds the earlier person up', () => {
  for (const step of [10, 100]) {
    beforeEachReset();
    app.saveSettings({ names: ['A', 'B', 'C'], step });
    // C pays for something only A and B use: each owes exactly half a step.
    const d = app.addItem(item(2, step, [false, false, true]));
    assert.deepEqual(d.result.r, [0, -step, step]);
    assert.deepEqual(d.result.transfers, [{ from: 1, to: 2, amt: step }]);
    assert.deepEqual(d.result.newCarry, [-3 * step, 3 * step, 0]); // A −½ step, B +½ step, in sixths
  }
  // Not a tie: ¥15 at a ¥10 step leaves A and B ¥7½ each to pay, both round to ¥10.
  beforeEachReset();
  app.saveSettings({ names: ['A', 'B', 'C'], step: 10 });
  const d = app.addItem(item(2, 15, [false, false, true]));
  assert.deepEqual(d.result.r, [-10, -10, 20]);
  assert.deepEqual(d.result.newCarry, [15, 15, -30]);
});

// Stops a settle right after it wrote its plan, before anything else changed, and returns the plan.
function settleStoppedAtPlan() {
  const d = payAll(addSample());
  const hs = sheets['Lịch sử chốt'];
  const append = hs.appendRow.bind(hs);
  hs.appendRow = () => {
    throw new Error('Exceeded maximum execution time');
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  hs.appendRow = append;
  return JSON.parse(sheets['Cài đặt'].rows[9][1]);
}

test('a settle plan edited in the sheet is refused as broken and nothing is written or deleted', () => {
  const plan = settleStoppedAtPlan();
  const broken = [
    { carry: ['=HYPERLINK("x")', 0, 0] },
    { carry: [601, -601, 0] },
    { carry: [1, 1, 1] },
    { carry: [0, 0] },
    { before: ['=1', 0, 0] },
    { n: '=1+1' },
    { n: -1 },
    { total: '=IMPORTXML("x")' },
    { total: 1.5 },
    { version: '=2' },
    { version: undefined },
    { m: [[0, 100, 111]] }, // wrong length, and the use string is a number
    { m: plan.m.map((m) => [m[0], m[1], 111]) },
    { m: plan.m.map((m) => ['=1', m[1], m[2]]) },
    { m: plan.m.map((m) => [m[0], -5, m[2]]) },
    { m: plan.m.map((m) => [m[0], m[1], '1x1']) },
    { m: plan.m.map((m) => [m[0], m[1], m[2] + '0']) },
    { m: plan.m.map((m) => [m[0], m[1], m[2].slice(1)]) },
    { m: 'x' },
    { ids: plan.ids.map((_, i) => i) },
    { ids: 'all' },
    { ids: [''] },
    { ids: plan.ids.concat(['']) },
    { id: 5 },
    { id: '' },
    { when: ['2026'] },
    { tx: { a: 1 } },
  ];
  const settings = sheets['Cài đặt'];
  const snapshot = () => JSON.stringify(Object.values(sheets).map((x) => [x.name, x.rows]));
  for (const change of broken) {
    settings.rows[9][1] = JSON.stringify({ ...plan, ...change });
    const before = snapshot();
    assert.throws(() => app.getData(), /bị hỏng/, JSON.stringify(change));
    assert.throws(() => app.addItem(item(0, 100)), /bị hỏng/, JSON.stringify(change));
    assert.equal(snapshot(), before, JSON.stringify(change));
  }
  for (const text of ['[]', 'null', '"x"', '{"ids":[],"carry":[0,0,0]}']) {
    settings.rows[9][1] = text;
    assert.throws(() => app.getData(), /bị hỏng/, text);
  }
  // The real plan, put back, is still finished.
  settings.rows[9][1] = JSON.stringify(plan);
  const g = app.getData();
  assert.equal(settings.rows[9][1], '');
  assert.equal(g.items.length, 0);
  assert.equal(g.history.length, 1);
  assert.equal(g.history[0].n, 3);
  assert.equal(g.history[0].total, 7430);
  assert.deepEqual(g.carry, [-4, 2, 2]);
});

test('a well-formed plan pasted by hand is refused unless it matches the version and the history', () => {
  settleAll(app.addItem(item(0, 600)));
  const d = app.addItem(item(1, 300));
  const settings = sheets['Cài đặt'];
  const hist = sheets['Lịch sử chốt'].rows[1];
  const version = Number(settings.rows[7][1]);
  const snapshot = () => JSON.stringify(Object.values(sheets).map((x) => [x.name, x.rows]));
  const base = { when: 'x', tx: 'x', total: 0, before: [0, 0, 0], carry: [0, 0, 0] };
  const plans = [
    // Reuses an old settle's ID to delete someone's purchase without a history row of its own.
    { ...base, id: String(hist[7]), ids: [d.items[0].id], carry: JSON.parse(hist[5]), version: version + 1 },
    // The same, shifting the remainders as well.
    { ...base, id: String(hist[7]), ids: [], carry: [500, -500, 0], version: version + 1 },
    // A new ID but a version that doesn't follow the data.
    { ...base, id: 'new', ids: [d.items[0].id], version: version + 5 },
    { ...base, id: 'new', ids: [d.items[0].id], version: version - 1 },
  ];
  for (const plan of plans) {
    settings.rows[9][1] = JSON.stringify(plan);
    const before = snapshot();
    assert.throws(() => app.getData(), /bị hỏng/, JSON.stringify(plan));
    assert.equal(snapshot(), before, JSON.stringify(plan));
  }
  settings.rows[9][1] = '';
  assert.equal(app.getData().items.length, 1);
});

test('someone without access to the sheet never takes the write lock', () => {
  app.getData();
  let locked = 0;
  ctx.LockService.getScriptLock = () => ({ tryLock: () => ++locked > 0, releaseLock() {} });
  const real = ctx.SpreadsheetApp.getActiveSpreadsheet;
  ctx.SpreadsheetApp.getActiveSpreadsheet = () => {
    throw new Error('no access');
  };
  for (const call of [
    () => app.addItem(item(0, 100)),
    () => app.deleteItem('x'),
    () => app.saveSettings({ names: ['A', 'B', 'C'] }),
    () => app.settle(0, {}),
  ]) {
    assert.throws(call, /no access/);
  }
  assert.equal(locked, 0);
  ctx.SpreadsheetApp.getActiveSpreadsheet = real;
});

test('a pasted plan with an empty ID never deletes rows typed by hand without an ID', () => {
  app.getData();
  sheets['Khoản mua'].appendRow(['', "'2026-12-02", 'Gõ tay', 1, 500, true, true, true]);
  const settings = sheets['Cài đặt'];
  const version = Number(settings.rows[7][1]);
  settings.rows[9][1] = JSON.stringify({
    id: 'evil',
    ids: [''],
    when: 'x',
    tx: 'x',
    total: 0,
    carry: [0, 0, 0],
    version: version + 1,
  });
  assert.throws(() => app.getData(), /bị hỏng/);
  assert.equal(sheets['Khoản mua'].rows.length, 2);
});

test('a row deleted by hand between two stops of a settle does not block it', () => {
  settleStoppedAtPlan(); // stopped before the history row
  sheets['Khoản mua'].rows.splice(2, 1); // someone deletes a purchase of the plan by hand
  // The next call writes the history row, then stops while deleting rows.
  sheets['Khoản mua'].failDeleteAfter = 0;
  assert.throws(() => app.getData(), /maximum execution time/);
  sheets['Khoản mua'].failDeleteAfter = Infinity;
  const d = app.getData();
  assert.equal(sheets['Cài đặt'].rows[9][1], '');
  assert.equal(d.items.length, 0);
  assert.equal(d.history.length, 1);
});

test('a settle plan written by older code, without the amounts or purchase count, is still finished', () => {
  const plan = settleStoppedAtPlan();
  delete plan.m;
  delete plan.n;
  sheets['Cài đặt'].rows[9][1] = JSON.stringify(plan);
  const g = app.getData();
  assert.equal(g.items.length, 0);
  assert.equal(g.history.length, 1);
  assert.equal(g.history[0].n, 5); // older plans counted every row
  assert.deepEqual(g.carry, [-4, 2, 2]);
});

test('a settle stopped after the remainders are written but before the plan is cleared is finished once', () => {
  const d = payAll(addSample());
  const settings = sheets['Cài đặt'];
  const getRange = settings.getRange.bind(settings);
  let fail = true;
  settings.getRange = (r, c, ...rest) => {
    const range = getRange(r, c, ...rest);
    if (r === 10 && c === 2) {
      const setValue = range.setValue.bind(range);
      range.setValue = (x) => {
        if (x === '' && fail) {
          fail = false;
          throw new Error('Exceeded maximum execution time');
        }
        setValue(x);
      };
    }
    return range;
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  assert.notEqual(settings.rows[9][1], ''); // the plan is still there
  const s = app.getData();
  assert.equal(settings.rows[9][1], '');
  assert.equal(s.items.length, 0);
  assert.equal(s.history.length, 1);
  assert.deepEqual(s.carry, [-4, 2, 2]);
  const next = app.addItem(item(0, 600));
  assert.equal(next.history.length, 1);
  assert.deepEqual(next.carry, [-4, 2, 2]);
});

// The rows of one person's spending sheet, with trailing blank cells dropped.
// Columns A–F of a spending sheet, without blank cells at the end; column G holds the settle IDs.
const personRows = (name) =>
  sheets['Chi tiêu - ' + name].rows
    .map((r) => r.slice(0, 6))
    .map((r) => r.slice(0, 1 + r.findLastIndex((v) => v !== '')));

test('each person gets a spending sheet with only what they use, one block per settle, newest first', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  app.addItem(item(0, 300, [false, false, false], 'Gạo'));
  app.addItem(item(1, 100, [false, true, false], 'Rau'));
  settleAll(app.addItem(item(2, 50, [true, false, true], 'Bánh')));
  settleAll(app.addItem(item(0, 600, [false, false, true], 'Thịt')));

  const block = (when, rows, total) => [
    ['Chốt sổ ' + when, '', '', '', 'Phải chịu', total],
    ['Ngày', 'Món / nơi mua', 'Ai trả', 'Số tiền (¥)', 'Số người dùng', 'Phần của An'],
    ...rows,
    ['', 'Tổng phải chịu', '', '', '', total],
    [],
  ];
  const an = personRows('An');
  assert.equal(an[0][0], 'Chi tiêu của An');
  assert.deepEqual(an.slice(2), [
    ...block('2026-12-05 10:00', [['2026-12-01', 'Thịt', 'An', 600, 2, '¥300']], '¥300'),
    ...block(
      '2026-12-05 10:00',
      [
        ['2026-12-01', 'Gạo', 'An', 300, 3, '¥100'],
        ['2026-12-01', 'Rau', 'Bình', 100, 2, '¥50'],
      ],
      '¥150',
    ),
  ]);
  // Bình doesn't use the vegetables, so they are left out; transfers never show.
  const binh = personRows('Bình');
  assert.deepEqual(binh[10], ['2026-12-01', 'Bánh', 'Chi', 50, 1, '¥50']);
  assert.equal(binh.flat().filter((v) => String(v).startsWith('pay:')).length, 0);
  assert.ok(!binh.some((r) => r[1] === 'Rau'));
  // Headers and totals are bold.
  assert.deepEqual(
    [...sheets['Chi tiêu - An'].boldRows].sort((a, b) => a - b),
    [1, 3, 4, 6, 8, 9, 12],
  );
});

test('shares in the spending sheets keep sixths of a yen, and a person who used nothing gets a note', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 100, [false, false, false], 'Trà')));
  assert.deepEqual(personRows('An')[4], ['2026-12-01', 'Trà', 'An', 100, 3, '¥33⅓']);
  assert.deepEqual(personRows('An')[5], ['', 'Tổng phải chịu', '', '', '', '¥33⅓']);
  settleAll(app.addItem(item(0, 100, [false, true, true], 'Sữa')));
  assert.deepEqual(personRows('Bình').slice(4, 6), [
    ['', 'Không dùng chung khoản nào.'],
    ['', 'Tổng phải chịu', '', '', '', '¥0'],
  ]);
});

test('spending sheets are rebuilt from the history, so older settles appear after an update', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(1, 90, [false, false, false], 'Dầu ăn')));
  // Code from before this feature: no spending sheets yet, and a history row whose JSON is broken.
  for (const n of ['An', 'Bình', 'Chi']) delete sheets['Chi tiêu - ' + n];
  sheets['Lịch sử chốt'].rows.push(['2026-12-06 09:00', 1, 10, 'x', '[0,0,0]', '[0,0,0]', 'not json', 'old']);
  app.getData();
  const an = personRows('An');
  assert.deepEqual(an.slice(2, 4), [['Chốt sổ 2026-12-06 09:00'], an[3]]);
  assert.deepEqual(an[4], ['', 'Không đọc được danh sách khoản của lần chốt này.']);
  assert.deepEqual(an[8], ['2026-12-01', 'Dầu ăn', 'Bình', 90, 3, '¥30']);
});

test('renaming people renames their spending sheets, even when two people swap names', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 60, [false, true, true], 'Kem')));
  const tabs = Object.keys(sheets).length;
  app.saveSettings({ names: ['Bình', 'An', 'Chi'] });
  assert.equal(Object.keys(sheets).length, tabs); // the same tabs, rewritten
  assert.equal(personRows('Bình')[0][0], 'Chi tiêu của Bình');
  assert.deepEqual(personRows('Bình')[4], ['2026-12-01', 'Kem', 'Bình', 60, 1, '¥60']);
  assert.equal(personRows('An')[4][1], 'Không dùng chung khoản nào.');
  assert.deepEqual(
    Object.keys(sheets).filter((n) => n.startsWith('~')),
    [],
  );
});

test('renaming someone onto a tab made by hand keeps the old tab under its old name, with no temporary tab', () => {
  app.getData();
  const own = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Chi tiêu - Dũng');
  own.rows = [['của tôi']];
  const d = app.saveSettings({ names: ['Dũng', 'Bạn A', 'Bạn B'] });
  assert.ok(!Object.keys(sheets).some((n) => n.startsWith('~')), Object.keys(sheets).join());
  assert.ok(sheets['Chi tiêu - Tôi']);
  assert.deepEqual(sheets['Chi tiêu - Dũng'].rows, [['của tôi']]);
  assert.match(d.warnings.join('\n'), /Chi tiêu - Dũng/);
});

test("a tab made by hand under a person's old name is never renamed", () => {
  const own = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Chi tiêu - Tôi');
  own.rows = [['của tôi']];
  app.getData();
  app.saveSettings({ names: ['Dũng', 'Bạn A', 'Bạn B'] });
  assert.deepEqual(sheets['Chi tiêu - Tôi'].rows, [['của tôi']]);
  assert.ok(sheets['Chi tiêu - Dũng'].rows.length > 1); // the app made its own tab for the new name
});

test('a tab of the same name made by someone else is never overwritten', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  delete sheets['Chi tiêu - An'];
  const own = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Chi tiêu - An');
  own.rows = [['Sổ riêng của An'], ['giữ nguyên']];
  const s = settleAll(app.addItem(item(0, 300)));
  assert.equal(s.history.length, 1); // settling still works
  assert.deepEqual(own.rows, [['Sổ riêng của An'], ['giữ nguyên']]);
  assert.equal(personRows('Bình')[4][1], 'Món');
});

test('a tab of the same name whose A1 is empty is still never cleared, and the page says why', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  delete sheets['Chi tiêu - An'];
  const own = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Chi tiêu - An');
  own.rows = [
    ['', 'ghi chú riêng'],
    ['', 'giữ nguyên'],
  ];
  const s = settleAll(app.addItem(item(0, 300)));
  assert.equal(s.history.length, 1);
  assert.deepEqual(own.rows, [
    ['', 'ghi chú riêng'],
    ['', 'giữ nguyên'],
  ]);
  assert.equal(s.warnings.length, 1);
  assert.match(s.warnings[0], /Chi tiêu - An/);
  assert.equal(personRows('Bình')[4][1], 'Món');
});

test('a name typed by hand in the settings sheet that is too long is reported, not retried forever', () => {
  app.getData();
  const before = Object.keys(sheets).sort();
  sheets['Cài đặt'].rows[1][1] = 'x'.repeat(31);
  assert.throws(() => app.getData(), /Tên người 2 \(ô B2 trang Cài đặt\) dài quá 30 ký tự/);
  assert.throws(() => app.addItem(item(0, 100)), /dài quá 30 ký tự/);
  assert.deepEqual(Object.keys(sheets).sort(), before);
  sheets['Cài đặt'].rows[1][1] = 'x'.repeat(30);
  assert.equal(app.getData().names[1], 'x'.repeat(30));
  assert.ok(sheets['Chi tiêu - ' + 'x'.repeat(30)]);
});

test('a settle stopped before the spending sheets are written still writes them', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  const d = payAll(app.addItem(item(0, 300, undefined, 'Nước')));
  const s = sheets['Chi tiêu - Chi'];
  const getRangeList = s.getRangeList.bind(s);
  let fail = true;
  s.getRangeList = (a1s) => {
    if (fail) {
      fail = false;
      throw new Error('Exceeded maximum execution time');
    }
    return getRangeList(a1s);
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  app.getData();
  assert.equal(sheets['Cài đặt'].rows[9][1], '');
  assert.deepEqual(personRows('Chi')[4], ['2026-12-01', 'Nước', 'An', 300, 3, '¥100']);
  assert.equal(app.getData().history.length, 1);
});

test('a purchase with a tax rate stores the amount with tax, rounded down, and notes the price before tax', () => {
  const d = app.addItem({ ...item(0, '1,234', undefined, 'Gạo'), tax: '8' });
  assert.deepEqual(
    d.items.map((it) => [it.w, it.a]),
    [['Gạo (¥1,234 + 8%: ¥98)', 1332]], // 1,234 × 8% = 98.72
  );
  const same = app.addItem({ ...item(0, 500, undefined, 'Sữa'), tax: '' });
  assert.deepEqual(same.items[1].w, 'Sữa');
  assert.equal(same.items[1].a, 500);
  assert.equal(app.addItem({ ...item(0, 500), tax: 0 }).items[2].a, 500);
});

test('tax rates must be whole percentages from 0 to 100, and a refused one writes nothing', () => {
  const before = app.getData();
  for (const tax of ['8.5', '-1', '101', 'abc', 1.5, [8], true]) {
    assert.throws(() => app.addItem({ ...item(0, 100), tax }), /Thuế phải là số nguyên/, String(tax));
  }
  assert.equal(app.getData().version, before.version);
  assert.equal(sheets['Khoản mua'].rows.length, 1);
});

const receipt = (lines, taxes) =>
  app.addReceipt({ date: '2026-12-07', p: 1, taxes, lines: lines.map(([w, a, tax, ex]) => ({ w, a, tax, ex })) });

test('a receipt taxes each rate once on its total and splits it so the items add up to the receipt', () => {
  const before = app.getData();
  const d = receipt([
    ['Bánh A', 112, 8, [false, false, false]],
    ['Bánh B', 112, 8, [false, true, true]],
    ['Nước giặt', 437, 10, [true, false, false]],
    ['Túi', 5, '', [false, false, false]],
  ]);
  // 8%: (112 + 112) × 8% = 17.92 → ¥17, not ¥8 + ¥8 = ¥16 from each item rounded alone.
  assert.deepEqual(
    d.items.map((it) => [it.w, it.a, it.p, it.date, it.ex]),
    [
      ['Bánh A (¥112 + 8%: ¥9)', 121, 1, '2026-12-07', [false, false, false]],
      ['Bánh B (¥112 + 8%: ¥8)', 120, 1, '2026-12-07', [false, true, true]],
      ['Nước giặt (¥437 + 10%: ¥43)', 480, 1, '2026-12-07', [true, false, false]],
      ['Túi', 5, 1, '2026-12-07', [false, false, false]],
    ],
  );
  assert.equal(d.result.total, 121 + 120 + 480 + 5);
  assert.equal(d.version, before.version + 1);
  assert.equal(new Set(d.items.map((it) => it.id)).size, 4);
  for (let r = 2; r <= 5; r++) assert.ok(sheets['Khoản mua'].checkboxRows.has(r));
});

test('a receipt is written in one step: a failure saves no line, and a full grid gets more rows', () => {
  const before = app.getData();
  const lines = [
    ['A', '100', '8', [false, false, false]],
    ['B', '200', '8', [false, false, false]],
    ['C', '300', '10', [false, false, false]],
  ];
  const s = sheets['Khoản mua'];
  s.failSetValues = true;
  assert.throws(() => receipt(lines), /timed out/);
  s.failSetValues = false;
  assert.equal(app.getData().items.length, 0);
  assert.equal(app.getData().version, before.version);
  // A retry saves each line once.
  receipt(lines);
  assert.equal(app.getData().items.length, 3);
  // The grid ends right after the last row: rows are added instead of writing outside it.
  s.maxRows = s.rows.length;
  const d = receipt(lines);
  assert.equal(d.items.length, 6);
  for (let r = 5; r <= 7; r++) assert.ok(s.checkboxRows.has(r));
});

test('a printed tax keyed in another spelling of the rate is refused, not silently ignored', () => {
  app.getData();
  assert.throws(() => receipt([['A', '100', '8', [false, false, false]]], { '08': 9 }), /Có thuế 08%/);
  assert.throws(() => receipt([['A', '100', '8', [false, false, false]]], { ' 8': 9 }), /Có thuế {2}8%/);
  // A single purchase over the limit is told about the amount, not about a receipt.
  assert.throws(
    () => app.addItem({ ...item(0, 9000000), a: '20000000', tax: '8' }),
    /Số tiền trước thuế tối đa ¥10,000,000 cho mỗi mức thuế\.$/,
  );
});

test('the tax printed on the receipt can replace the computed one when it is close', () => {
  const lines = [
    ['A', 112, 8, [false, false, false]],
    ['B', 112, 8, [false, false, false]],
  ];
  const d = receipt(lines, { 8: '18' }); // a shop that rounds up
  assert.deepEqual(
    d.items.map((it) => it.a),
    [121, 121],
  );
  // Each line may differ by ¥1 from the exact tax (¥224 × 8% = ¥17.92): two lines allow ¥16 to ¥19.
  assert.equal(receipt(lines, { 8: '19' }).items.length, 4);
  assert.equal(receipt(lines, { 8: '16' }).items.length, 6);
  assert.throws(() => receipt(lines, { 8: '20' }), /phải gần ¥17/);
  assert.throws(() => receipt(lines, { 8: '15' }), /phải gần ¥17/);
  const v = app.getData().version;
  assert.throws(() => receipt(lines, { 8: 50 }), /Thuế 8% trên hoá đơn phải gần ¥17/);
  assert.throws(() => receipt(lines, { 10: 5 }), /không có món nào chịu mức thuế đó/);
  assert.throws(() => receipt(lines, { 8: '1.5' }), /phải gần/);
  assert.throws(() => receipt(lines, [17]), /Thuế trên hoá đơn không hợp lệ/);
  assert.equal(app.getData().version, v);
  assert.equal(app.getData().items.length, 6);
});

test('a receipt with a bad line is refused as a whole and says which line', () => {
  assert.throws(
    () =>
      receipt([
        ['A', 100, 8, [false, false, false]],
        ['B', 100, 8, [true, true, true]],
      ]),
    /Món 2: Phải có ít nhất 1 người dùng/,
  );
  assert.throws(() => receipt([['A', 'x', 8, [false, false, false]]]), /Món 1: Số tiền/);
  assert.throws(() => receipt([['', 100, 8, [false, false, false]]]), /Món 1: Món \/ nơi mua/);
  assert.throws(() => receipt([]), /từ 1 đến 30 món/);
  assert.throws(() => receipt(Array.from({ length: 31 }, () => ['A', 1, '', [false, false, false]])), /từ 1 đến 30/);
  assert.throws(() => app.addReceipt({ p: 0, lines: 'x' }), /Dữ liệu hoá đơn không hợp lệ/);
  assert.throws(() => receipt([['A', 10000001, 8, [false, false, false]]]), /tối đa ¥10,000,000/);
  assert.equal(app.getData().items.length, 0);
});

test('a discount is taken off the price, rounded down, before tax, and noted in the name', () => {
  const d = app.addItem({ ...item(0, 299, undefined, 'Sữa'), off: '20', tax: 8 });
  // 299 × 20% = 59.8 → ¥59 off; (299 − 59) × 8% = 19.2 → ¥19 tax.
  assert.deepEqual(
    d.items.map((it) => [it.w, it.a]),
    [['Sữa (¥299 − 20%: ¥59) (¥240 + 8%: ¥19)', 259]],
  );
  // The amount printed on the receipt replaces the computed one, even far from it.
  const e = app.addItem({ ...item(0, 299, undefined, 'Kem'), off: 20, offYen: '60' });
  assert.deepEqual([e.items[1].w, e.items[1].a], ['Kem (¥299 − 20%: ¥60)', 239]);
  const f = app.addItem({ ...item(0, 500, undefined, 'Thịt'), offYen: 100 });
  assert.deepEqual([f.items[2].w, f.items[2].a], ['Thịt (¥500 − ¥100)', 400]);
  // No discount, or one that rounds to ¥0, leaves the item as it was.
  const g = app.addItem({ ...item(0, 4, undefined, 'Kẹo'), off: '10', offYen: '' });
  assert.deepEqual([g.items[3].w, g.items[3].a], ['Kẹo', 4]);
});

test('a receipt takes each discount off before taxing the rate total, so the tax still matches the receipt', () => {
  const d = app.addReceipt({
    date: '2026-12-07',
    p: 1,
    lines: [
      { w: 'Thịt', a: 598, off: 30, tax: 8, ex: [false, false, false] }, // ¥179 off → ¥419
      { w: 'Rau', a: 198, tax: 8, ex: [false, false, false] },
      { w: 'Cá', a: 400, off: 20, offYen: 81, tax: 8, ex: [false, true, true] }, // printed ¥81 → ¥319
    ],
    taxes: { 8: 74 }, // (419 + 198 + 319) × 8% = 74.88 → ¥74
  });
  assert.deepEqual(
    d.items.map((it) => it.w),
    ['Thịt (¥598 − 30%: ¥179) (¥419 + 8%: ¥33)', 'Rau (¥198 + 8%: ¥16)', 'Cá (¥400 − 20%: ¥81) (¥319 + 8%: ¥25)'],
  );
  assert.equal(
    d.items.reduce((t, it) => t + it.a, 0),
    419 + 198 + 319 + 74,
  );
});

test('a bad discount is refused, says which line, and writes nothing', () => {
  const before = app.getData();
  for (const off of ['8.5', '-1', '101', 'x', [20]]) {
    assert.throws(() => app.addItem({ ...item(0, 100), off }), /Giảm giá phải là số nguyên/, String(off));
  }
  for (const offYen of ['-5', '1.5', 'x', -1, 2.5]) {
    assert.throws(() => app.addItem({ ...item(0, 100), offYen }), /Tiền giảm phải là số yên/, String(offYen));
  }
  assert.throws(() => app.addItem({ ...item(0, 100), off: 100 }), /Tiền giảm phải nhỏ hơn giá món \(¥100\)/);
  assert.throws(() => app.addItem({ ...item(0, 100), offYen: '100' }), /nhỏ hơn giá món/);
  assert.throws(
    () =>
      app.addReceipt({
        p: 0,
        lines: [
          { w: 'A', a: 100, ex: [false, false, false] },
          { w: 'B', a: 50, offYen: 60, ex: [false, false, false] },
        ],
      }),
    /^Error: Món 2: Tiền giảm phải nhỏ hơn giá món/,
  );
  assert.equal(app.getData().version, before.version);
  assert.equal(sheets['Khoản mua'].rows.length, 1);
});

// Gemini's answer: the receipt JSON as the text of the first candidate.
const geminiSays =
  (receipt, wrap = (t) => t) =>
  () => [200, JSON.stringify({ candidates: [{ content: { parts: [{ text: wrap(JSON.stringify(receipt)) }] } }] })];
const photo = { type: 'image/jpeg', data: 'aGVsbG8=' };

test('a receipt photo is sent to Gemini with the key in a header and comes back as lines for the form', () => {
  app.getData();
  props.GEMINI_API_KEY = 'test-key';
  gemini = geminiSays(
    {
      date: '2026-12-10',
      pricesIncludeTax: false,
      total: 1076,
      lines: [
        { name: '牛乳  1000ml', price: 298, discountPercent: 20, discountYen: 60, taxRate: 8 },
        { name: 'たまご', price: 258, discountPercent: null, discountYen: null, taxRate: 8 },
        { name: '洗剤', price: 438, taxRate: 10 },
      ],
      notes: ['クーポン -50'],
    },
    (t) => '```json\n' + t + '\n```',
  );
  const rowsOf = () => JSON.stringify(Object.values(sheets).map((x) => [x.name, x.rows]));
  const before = rowsOf();
  const r = app.readReceipt(photo);
  assert.deepEqual(r, {
    date: '2026-12-10',
    total: 1076,
    lines: [
      { w: '牛乳 1000ml', a: '298', off: '20', offYen: '60' },
      { w: 'たまご', a: '258', off: '', offYen: '' },
      { w: '洗剤', a: '438', off: '', offYen: '' },
    ],
    warnings: ['Gemini ghi chú (chưa kiểm tra): クーポン -50'],
    left: [5, 39],
  });
  assert.equal(rowsOf(), before); // nothing is written until the receipt is saved
  assert.equal(fetches.length, 1);
  const { url, opt } = fetches[0];
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.ok(!url.includes('test-key'));
  assert.equal(opt.headers['x-goog-api-key'], 'test-key');
  assert.equal(opt.muteHttpExceptions, true);
  const body = JSON.parse(opt.payload);
  assert.deepEqual(body.contents[0].parts[1], { inline_data: { mime_type: 'image/jpeg', data: 'aGVsbG8=' } });
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  // Tax is set on the page for the whole receipt, so Gemini isn't asked for it.
  assert.doesNotMatch(body.contents[0].parts[0].text, /taxRate|pricesIncludeTax/);
  assert.ok(r.lines.every((l) => !('tax' in l)));
});

test('what Gemini reads is checked: bad lines are left out with a warning', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  props.GEMINI_MODEL = 'gemini-3.1-flash-lite';
  gemini = geminiSays({
    date: '10/12',
    pricesIncludeTax: false,
    total: 'x',
    lines: [
      { name: 'A', price: 100.5, taxRate: 8 },
      { name: '', price: 100, taxRate: 8 },
      { name: 'B'.repeat(150), price: 200, discountYen: 200, taxRate: 10 },
      { name: 'C', price: 300, taxRate: 5 },
      { name: '<b>D</b>', price: 50, discountPercent: 150, taxRate: 10 },
      null,
    ],
    notes: [' ', 7],
  });
  const r = app.readReceipt(photo);
  assert.match(fetches[0].url, /models\/gemini-3\.1-flash-lite:generateContent$/);
  assert.equal(r.date, '');
  assert.equal(r.total, null);
  assert.deepEqual(r.lines, [
    { w: 'B'.repeat(100), a: '200', off: '', offYen: '' },
    { w: 'C', a: '300', off: '', offYen: '' },
    { w: '<b>D</b>', a: '50', off: '', offYen: '' },
  ]);
  assert.deepEqual(r.warnings, [
    'Bỏ qua dòng 1 vì không đọc được tên hoặc giá.',
    'Bỏ qua dòng 2 vì không đọc được tên hoặc giá.',
    'Dòng 3 trên ảnh: tiền giảm không nhỏ hơn giá, đã bỏ phần giảm.',
    'Bỏ qua dòng 6 vì không đọc được tên hoặc giá.',
  ]);
});

test('trying to read photos before the key is set up uses no reads', () => {
  app.getData();
  for (let k = 0; k < 8; k++) assert.throws(() => app.readReceipt(photo), /Chưa cài khoá Gemini/);
  props.GEMINI_API_KEY = 'k';
  gemini = geminiSays({ lines: [{ name: 'A', price: 100 }] });
  assert.equal(app.readReceipt(photo).lines.length, 1);
});

test('a 100% discount read from a photo is left out with a warning, since it could not be saved', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  gemini = geminiSays({
    lines: [
      { name: 'A', price: 100, discountPercent: 100 },
      { name: 'B', price: 100, discountPercent: 99 },
    ],
  });
  const r = app.readReceipt(photo);
  assert.deepEqual(
    r.lines.map((l) => l.off),
    ['', '99'],
  );
  assert.deepEqual(r.warnings, ['Dòng 1 trên ảnh: giảm 100% không hợp lệ, đã bỏ phần giảm.']);
});

test('a long receipt fills only the first 30 lines and says so', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  const lines = Array.from({ length: 32 }, (_, k) => ({ name: 'M' + k, price: 10, taxRate: 8 }));
  gemini = geminiSays({ lines });
  const r = app.readReceipt(photo);
  assert.equal(r.lines.length, 30);
  assert.deepEqual(r.warnings, ['Hoá đơn dài hơn 30 món: chỉ điền 30 món đầu.']);
});

test('reading a photo is refused without a key, with a bad photo or model, and Gemini errors say what to do', () => {
  app.getData();
  assert.throws(() => app.readReceipt(photo), /Chưa cài khoá Gemini/);
  props.GEMINI_API_KEY = 'k';
  for (const bad of [null, 'x', { type: 'image/gif', data: 'aGVsbG8=' }, { type: 'image/jpeg', data: 'a b' }]) {
    assert.throws(() => app.readReceipt(bad), /Ảnh không hợp lệ/, JSON.stringify(bad));
  }
  assert.throws(() => app.readReceipt({ type: 'image/png', data: 'A'.repeat(4 * 1024 * 1024 + 4) }), /Ảnh quá lớn/);
  props.GEMINI_MODEL = '../other?x=1';
  assert.throws(() => app.readReceipt(photo), /GEMINI_MODEL .* không hợp lệ/);
  delete props.GEMINI_MODEL;
  assert.equal(fetches.length, 0); // none of these reach Gemini
  const cases = [
    [429, /hết lượt đọc ảnh miễn phí/],
    [402, /gói trả phí/],
    [403, /Kiểm tra GEMINI_API_KEY/],
    [503, /Gemini đang quá tải \(mã 503\), đã thử 3 lần/],
    [502, /Gemini đang lỗi \(mã 502\)/],
  ];
  for (const [code, msg] of cases) {
    cache.clear(); // stay under the per-person photo limit
    gemini = () => [code, '{"error":{"message":"secret detail"}}'];
    assert.throws(
      () => app.readReceipt(photo),
      (e) => msg.test(e.message) && !/secret detail/.test(e.message),
      String(code),
    );
  }
});

test('when Gemini is overloaded the request is tried again after 1 and 3 seconds', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  // Busy twice, then an answer: the photo is read on the third try.
  const answers = [() => [503, ''], () => [500, ''], geminiSays({ lines: [{ name: 'A', price: 100, taxRate: 8 }] })];
  gemini = (...a) => answers.shift()(...a);
  assert.equal(app.readReceipt(photo).lines.length, 1);
  assert.equal(fetches.length, 3);
  assert.deepEqual(sleeps, [1000, 3000]);
  assert.equal(fetches[2].opt.payload, fetches[0].opt.payload); // the same request each time
  // Still busy after three tries: give up with a clear message.
  fetches = [];
  sleeps = [];
  gemini = () => [504, ''];
  assert.throws(() => app.readReceipt(photo), /quá tải \(mã 504\), đã thử 3 lần/);
  assert.equal(fetches.length, 3);
  // Other errors are not tried again.
  for (const code of [400, 402, 429]) {
    fetches = [];
    gemini = () => [code, ''];
    assert.throws(() => app.readReceipt(photo));
    assert.equal(fetches.length, 1, String(code));
  }
});

test('an answer that is not the receipt JSON is asked again once, logged, and explained by its reason', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  const say =
    (parts, extra = {}) =>
    () => [200, JSON.stringify({ candidates: [{ content: { parts }, ...extra }] })];
  const good = '{"lines":[{"name":"A","price":100,"taxRate":8}]}';
  // Text around the JSON and the model's thoughts are skipped.
  gemini = say([
    { text: 'thinking {not json}', thought: true },
    { text: 'Here it is:\n```json\n' + good + '\n```\nDone.' },
  ]);
  assert.equal(app.readReceipt(photo).lines[0].w, 'A');
  assert.equal(fetches.length, 1);
  // A bad answer, then a good one: the second is used.
  fetches = [];
  const answers = [say([{ text: 'Sorry, I cannot.' }]), say([{ text: good }])];
  gemini = (...a) => answers.shift()(...a);
  assert.equal(app.readReceipt(photo).lines.length, 1);
  assert.equal(fetches.length, 2);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^Gemini: câu trả lời không dùng được \(lần 1\): /);
  assert.deepEqual(JSON.parse(logs[0].slice(logs[0].indexOf('{'))), {
    why: 'format',
    finishReason: null,
    blockReason: null,
    textLength: 16,
  });
  // Each reason has its own message. Cut answers and wrong shapes are asked twice; blocked ones once.
  const cases = [
    [say([{ text: '{"lines":[{"name":"A","pri' }], { finishReason: 'MAX_TOKENS' }), /bị cắt giữa chừng/, 2],
    [() => [200, '{"promptFeedback":{"blockReason":"SAFETY"}}'], /bộ lọc an toàn/, 1],
    [say([], { finishReason: 'IMAGE_SAFETY' }), /bộ lọc an toàn/, 1],
    [() => [200, 'not json'], /không đúng dạng, đã thử 2 lần/, 2],
    [geminiSays({ lines: 'x' }), /không đúng dạng/, 2],
  ];
  for (const [answer, msg, tries] of cases) {
    cache.clear(); // stay under the per-person photo limit
    fetches = [];
    logs = [];
    gemini = answer;
    assert.throws(() => app.readReceipt(photo), msg, String(msg));
    assert.equal(fetches.length, tries, String(msg));
    assert.equal(logs.length, tries, String(msg));
  }
  // The log never holds the key, the photo or what was read.
  assert.ok(logs.every((l) => !/k"|aGVsbG8|lines/.test(l)));
});

test("everyone, the sheet's editors included, can read only a few photos in a row, so nobody can use up the free quota", () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  gemini = geminiSays({ lines: [{ name: 'A', price: 100, taxRate: 8 }] });
  for (let k = 0; k < 6; k++) app.readReceipt(photo);
  assert.throws(() => app.readReceipt(photo), /Bạn đã bấm đọc ảnh 6 lần \(kể cả lần bị lỗi\) trong 10 phút qua/);
  assert.equal(fetches.length, 6); // the refused read never reaches Gemini
  // Someone else still can.
  userKey = 'user-b';
  app.readReceipt(photo);
  assert.equal(fetches.length, 7);
  // A bad photo is refused before it counts.
  assert.throws(() => app.readReceipt({ type: 'image/gif', data: 'aGVsbG8=' }), /Ảnh không hợp lệ/);
  assert.equal(JSON.parse(cache.get('photo:user-b')).length, 1);
});

test('reading a photo first reads the sheet, so people the sheet is not shared with cannot use the key', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  sheets['Cài đặt'].getRange = () => {
    throw new Error('You do not have permission to access the requested document.');
  };
  assert.throws(() => app.readReceipt(photo), /permission/);
  assert.equal(fetches.length, 0);
});

test('over many random receipts the item taxes always add up to the receipt tax for each rate', () => {
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let round = 0; round < 200; round++) {
    beforeEachReset();
    const n = 1 + rnd(8);
    const lines = Array.from({ length: n }, (_, k) => [
      'M' + k,
      1 + rnd(5000),
      [0, 8, 10, 5][rnd(4)],
      [false, false, false],
    ]);
    const d = receipt(lines);
    for (const rate of [5, 8, 10]) {
      const idx = lines.map((l, k) => k).filter((k) => lines[k][2] === rate);
      const sum = idx.reduce((t, k) => t + lines[k][1], 0);
      const taxes = idx.map((k) => d.items[k].a - lines[k][1]);
      assert.equal(
        taxes.reduce((t, x) => t + x, 0),
        Math.floor((sum * rate) / 100),
      );
      // Each item's tax is within ¥1 of its exact share.
      idx.forEach((k, j) => assert.ok(Math.abs(taxes[j] - (lines[k][1] * Math.floor((sum * rate) / 100)) / sum) < 1));
    }
    lines.forEach((l, k) => {
      if (!l[2]) assert.equal(d.items[k].a, l[1]);
    });
  }
});

test('every sheet of the app gets a warning-only protection once, and existing protections are kept', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  sheets['Lịch sử chốt'].protections = [{ warningOnly: false, description: 'của chủ sheet' }];
  app.addItem(item(0, 100));
  app.addItem(item(0, 100));
  for (const name of ['Khoản mua', 'Cài đặt', 'Chi tiêu - An', 'Chi tiêu - Bình', 'Chi tiêu - Chi']) {
    const pr = sheets[name].protections;
    assert.equal(pr.length, 1, name);
    assert.equal(pr[0].warningOnly, true, name);
    assert.match(pr[0].description, /web app/);
  }
  assert.deepEqual(sheets['Lịch sử chốt'].protections, [{ warningOnly: false, description: 'của chủ sheet' }]);
});

test('a protection removed by hand comes back when the settings are saved, not on every write', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  sheets['Khoản mua'].protections = [];
  app.addItem(item(0, 100));
  assert.deepEqual(sheets['Khoản mua'].protections, []); // ordinary writes skip the check, to stay fast
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  assert.equal(sheets['Khoản mua'].protections.length, 1);
  assert.equal(sheets['Khoản mua'].protections[0].warningOnly, true);
});

test('a spending sheet deleted by hand is made again, protected, on the next write', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300)));
  delete sheets['Chi tiêu - Bình'];
  app.addItem(item(1, 60));
  assert.equal(sheets['Chi tiêu - Bình'].protections.length, 1);
  assert.ok(personRows('Bình').length > 3);
});

test('a main sheet made again by the app is protected too', () => {
  app.getData();
  delete sheets['Lịch sử chốt']; // the book has never been written to, so the app may make it again
  app.addItem(item(0, 100));
  assert.equal(sheets['Lịch sử chốt'].protections.length, 1);
});

test('an empty spending sheet someone made by hand is protected when the app fills it', () => {
  app.getData();
  const s = new FakeSheet('Chi tiêu - Tôi');
  s.book = sheets;
  sheets['Chi tiêu - Tôi'] = s;
  app.addItem(item(0, 100));
  assert.ok(s.rows.length > 0);
  assert.equal(s.protections.length, 1);
});

test('a history sheet with a column moved before G is refused when settling, before anything is deleted', () => {
  const d = payAll(addSample());
  sheets['Lịch sử chốt'].rows[0][6] = 'Ghi chú';
  assert.throws(() => app.settle(d.version, shownOf(d)), /Lịch sử chốt/);
  assert.equal(sheets['Cài đặt'].rows[9][1], ''); // no settle plan was written
  assert.equal(app.getData().items.length, d.items.length);
});

test('a note far to the right of the sheets does not change what is read', () => {
  const d = app.addItem(item(0, 300));
  sheets['Khoản mua'].rows[0][25] = 'ghi chú';
  sheets['Khoản mua'].rows[1][20] = 'x';
  sheets['Lịch sử chốt'].rows[0][15] = 'ghi chú';
  const g = app.getData();
  assert.deepEqual(g.items, d.items);
  assert.deepEqual(g.result, d.result);
});

test('a column inserted by hand while a write is running is caught before anything is written', () => {
  app.addItem(item(0, 300));
  const s = sheets['Khoản mua'];
  const pending = ctx.pending_;
  let once = true;
  // pending_ runs right after the layout check at the start of the write.
  ctx.pending_ = () => {
    if (once) {
      once = false;
      s.rows.forEach((r, i) => r.splice(5, 0, i === 0 ? 'Ghi chú' : 'x'));
    }
    return pending();
  };
  const before = s.rows.length;
  assert.throws(() => app.addItem(item(1, 90)), /Cột F–H/);
  assert.equal(s.rows.length, before);
});

test('a sheet the app makes is protected at once, even if that call then fails', () => {
  app.getData();
  delete sheets['Cài đặt']; // nothing settled yet, so the app may make it again
  const head = sheets['Khoản mua'].rows[0];
  head[5] = 'Ghi chú';
  assert.throws(() => app.addItem(item(0, 100)), /Cột F–H/);
  assert.equal(sheets['Cài đặt'].protections.length, 1);
});

test('every call checks the sheet layout again, even right after a call that passed', () => {
  app.addItem(item(0, 100));
  sheets['Khoản mua'].rows[0][5] = 'Ghi chú'; // a column inserted by hand in F
  assert.throws(() => app.addItem(item(0, 100)), /Cột F–H/);
  assert.throws(() => app.getData(), /Cột F–H/);
});

test('saving the same names keeps the spending sheets as they are; a new name rebuilds them', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300)));
  const s = sheets['Chi tiêu - An'];
  s.rows[5][1] = 'sửa tay';
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  assert.equal(s.rows[5][1], 'sửa tay');
  app.saveSettings({ names: ['An', 'Bình', 'Chí'] });
  assert.notEqual(s.rows[5][1], 'sửa tay');
});

const groupsOf = (s) => s.groups.map((g) => [g.start, g.n, g.collapsed]).sort((a, b) => a[0] - b[0]);

test('each settle in a spending sheet is a row group: only the newest is open, and rebuilding never stacks groups', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300, undefined, 'Gạo')));
  settleAll(app.addItem(item(1, 60, [false, true, true], 'Kem')));
  app.addItem(item(2, 90, undefined, 'Trà'));
  const d = settleAll(app.addItem(item(2, 30, [true, false, false], 'Bánh')));
  const s = sheets['Chi tiêu - An'];
  const rows = personRows('An');
  // Block headers stay outside the groups and show the total, so closed groups still read well.
  assert.deepEqual(rows[2], ['Chốt sổ 2026-12-05 10:00', '', '', '', 'Phải chịu', '¥30']);
  assert.deepEqual(groupsOf(s), [
    [4, 3, false], // newest: column headers, Trà, total (An doesn't use Bánh)
    [9, 3, true], // column headers, Kem, total
    [14, 3, true], // column headers, Gạo, total
  ]);
  for (const g of s.groups) assert.match(String(s.rows[g.start - 2][0]), /^Chốt sổ /);
  assert.equal(s.groupControl, 'BEFORE');
  assert.equal(s.getMaxRows(), s.rows.length); // the grid is rebuilt to fit
  app.saveSettings({ names: ['An', 'Bình', 'Chi Mới'] }); // rebuilds every sheet
  assert.equal(s.groups.length, 3);
  assert.equal(d.history.length, 3);
});

test('a settle adds only its own block: other groups keep how the user left them, and a rerun adds nothing', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300, undefined, 'Gạo')));
  settleAll(app.addItem(item(1, 60, undefined, 'Kem')));
  const s = sheets['Chi tiêu - An'];
  assert.deepEqual(groupsOf(s), [
    [4, 3, false],
    [9, 3, true],
  ]);
  s.getRowGroup(9, 1).expand(); // the user opens the older settle
  const calls = s.groupCalls;
  settleAll(app.addItem(item(2, 90, undefined, 'Trà')));
  assert.equal(s.groupCalls, calls + 1); // one new group, however long the history is
  assert.deepEqual(groupsOf(s), [
    [4, 3, false], // Trà: new and open
    [9, 3, true], // Kem: was the newest, now closed
    [14, 3, false], // Gạo: still open, as the user left it
  ]);
  const ids = sheets['Lịch sử chốt'].rows.slice(1).map((r) => r[7]);
  assert.deepEqual(
    [3, 8, 13].map((r) => s.rows[r - 1][6]),
    ids.slice().reverse(),
  );
  assert.deepEqual(
    [...s.boldRows].sort((a, b) => a - b),
    [1, 3, 4, 6, 8, 9, 11, 13, 14, 16],
  );
  assert.equal(s.hidden, 7);
  // Running the same settle again (as after a stop) changes nothing.
  const before = JSON.stringify([s.rows, s.groups]);
  ctx.writePersonSheets_(ids[2]);
  assert.equal(JSON.stringify([s.rows, s.groups]), before);
  // The same rows as a rebuild from the history.
  const added = personRows('An');
  ctx.writePersonSheets_();
  assert.deepEqual(personRows('An'), added);
});

test('a block insert stopped before its settle ID is written is redone as a full rebuild', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300, undefined, 'Gạo')));
  const d = payAll(app.addItem(item(1, 60, undefined, 'Kem')));
  const s = sheets['Chi tiêu - An'];
  const getRowGroup = s.getRowGroup.bind(s);
  s.getRowGroup = () => {
    s.getRowGroup = getRowGroup;
    throw new Error('Exceeded maximum execution time');
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /maximum execution time/);
  assert.ok(!s.rows[2][6]); // the new block is there, but without its ID
  app.getData();
  assert.equal(sheets['Cài đặt'].rows[9][1], '');
  assert.deepEqual(groupsOf(s), [
    [4, 3, false],
    [9, 3, true],
  ]);
  assert.equal(personRows('An').filter((r) => String(r[0]).startsWith('Chốt sổ')).length, 2);
});

test('a spending sheet left empty by a stopped rebuild is written again on the next load', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300, undefined, 'Gạo')));
  sheets['Chi tiêu - Bình'].rows = []; // cleared, then the script stopped
  app.getData();
  assert.equal(personRows('Bình')[0][0], 'Chi tiêu của Bình');
  assert.equal(personRows('Bình')[4][1], 'Gạo');
});

test('blank rows in the settle history are not counted or shown', () => {
  settleAll(app.addItem(item(0, 100)));
  settleAll(app.addItem(item(0, 200)));
  sheets['Lịch sử chốt'].rows.push(['', '', '', '', '', '', '', '']);
  const d = app.getData();
  assert.equal(d.historyCount, 2);
  assert.deepEqual(
    d.history.map((h) => h.total),
    [200, 100],
  );
});

test('numbers edited by hand in the settle history reach the page as null, never as text', () => {
  settleAll(app.addItem(item(0, 100)));
  const row = sheets['Lịch sử chốt'].rows[1];
  row[1] = '<b>3</b>';
  row[2] = 1.5;
  row[5] = '["<img src=x>",0,0]';
  let h = app.getData().history[0];
  assert.equal(h.n, null);
  assert.equal(h.total, null);
  assert.equal(h.carry, null);
  // A carry that doesn't add up to zero is left out too.
  row[5] = '[1,1,1]';
  h = app.getData().history[0];
  assert.equal(h.carry, null);
});

test('the page gets only the three latest settles, newest first, and how many there are in all', () => {
  for (const a of [100, 200, 300, 400]) settleAll(app.addItem(item(0, a)));
  const d = app.getData();
  assert.deepEqual(
    d.history.map((h) => h.total),
    [400, 300, 200],
  );
  assert.equal(d.historyCount, 4);
});

const KEY = '0123456789abcdef0123456789abcdef';

test('saving again after an error that hid a saved row does not add it twice', () => {
  app.addItem({ ...item(0, 100), key: KEY });
  let d = app.addItem({ ...item(0, 100), key: KEY });
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].id, KEY);
  // The same purchase saved on purpose has its own key.
  d = app.addItem({ ...item(0, 100), key: 'f'.repeat(32) });
  assert.equal(d.items.length, 2);

  const receipt = {
    date: '2026-12-01',
    p: 0,
    lines: ['a', 'b'].map((w) => ({ w, a: 50, tax: 0, ex: [false, false, false] })),
    taxes: {},
    key: 'a'.repeat(32),
  };
  app.addReceipt(receipt);
  d = app.addReceipt(receipt);
  assert.equal(d.items.length, 4);
  assert.deepEqual(
    d.items.slice(2).map((it) => it.id),
    ['a'.repeat(32) + '-1', 'a'.repeat(32) + '-2'],
  );
  // Settled by someone else in between: still not added again.
  settleAll(d);
  d = app.addReceipt({ ...receipt, retry: true });
  assert.equal(d.items.length, 0);
});

test('a write stopped right after the rows were added is recognised on the next try', () => {
  app.getData();
  const s = sheets['Cài đặt'];
  const real = s.getRange;
  s.getRange = function (r, ...a) {
    if (r === 8 && a[0] === 2) throw new Error('Exceeded maximum execution time'); // the data version
    return real.call(this, r, ...a);
  };
  assert.throws(() => app.addItem({ ...item(0, 100), key: KEY }), /maximum execution time/);
  s.getRange = real;
  const before = app.getData();
  assert.equal(before.items.length, 1);
  const d = app.addItem({ ...item(0, 100), key: KEY });
  assert.equal(d.items.length, 1);
  assert.ok(d.version > before.version, 'pages opened before see that the data changed');
});

test('a key that is not 32 hex characters is refused, so it can never look like a transfer', () => {
  for (const key of ['pay:0:1:100:x', '', 'A'.repeat(32), KEY + '0', 5, null, [KEY], '=1']) {
    assert.throws(() => app.addItem({ ...item(0, 100), key }), /Mã lần lưu không hợp lệ/, String(key));
  }
  assert.equal(app.getData().items.length, 0);
});

test('a renamed main sheet is reported in a used book instead of starting an empty one', () => {
  for (const name of ['Lịch sử chốt', 'Khoản mua']) {
    beforeEachReset();
    app.addItem(item(0, 100));
    const s = sheets[name];
    s.setName(name + ' cũ');
    assert.throws(() => app.getData(), new RegExp('Không thấy trang "' + name + '"'));
    assert.throws(() => app.addItem(item(0, 100)), /Không thấy trang/);
    assert.ok(!sheets[name]);
    s.setName(name);
    assert.equal(app.getData().items.length, 1);
  }
});

test('a first run stopped at any point is finished by the next one', () => {
  app.addItem(item(0, 100));
  const want = Object.keys(sheets).sort();
  for (let stop = 1; stop < 40; stop++) {
    beforeEachReset();
    let left = stop;
    const real = FakeSheet.prototype.getRange;
    FakeSheet.prototype.getRange = function (...a) {
      const range = real.apply(this, a);
      const set = range.setValues;
      range.setValues = function (v) {
        if (--left < 0) throw new Error('Exceeded maximum execution time');
        return set.call(this, v);
      };
      return range;
    };
    try {
      app.getData();
    } catch (e) {
      assert.match(e.message, /maximum execution time/);
    } finally {
      FakeSheet.prototype.getRange = real;
    }
    const d = app.addItem(item(0, 100));
    assert.equal(d.items.length, 1);
    assert.deepEqual(Object.keys(sheets).sort(), want, 'stopped after ' + stop);
  }
});

test('use columns moved by hand, or names swapped in the settings sheet, are reported instead of splitting wrongly', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  app.addItem(item(0, 100, [false, true, true]));
  const rows = sheets['Khoản mua'].rows;
  const swap = () => rows.forEach((r) => ([r[5], r[6]] = [r[6], r[5]]));
  swap();
  assert.throws(() => app.getData(), /Thứ tự các cột/);
  assert.throws(() => app.addItem(item(0, 100)), /Thứ tự các cột/);
  swap();
  const s = sheets['Cài đặt'].rows;
  [s[0][1], s[1][1]] = [s[1][1], s[0][1]];
  assert.throws(() => app.getData(), /Thứ tự các cột/);
  [s[0][1], s[1][1]] = [s[1][1], s[0][1]];
  // One name changed by hand is not an order: the app keeps working.
  s[0][1] = 'An Mới';
  assert.deepEqual(app.getData().items[0].ex, [false, true, true]);
});

test("swapping two names stopped at any write never leaves a sheet with the other person's purchases", () => {
  const setup = () => {
    beforeEachReset();
    app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
    app.addItem(item(0, 90, [true, true, false], 'Chỉ Chi'));
    settleAll(app.addItem(item(0, 300, [false, true, true], 'Chỉ An')));
  };
  setup();
  app.saveSettings({ names: ['Bình', 'An', 'Chi'] });
  const want = JSON.stringify(['An', 'Bình', 'Chi'].map((n) => sheets['Chi tiêu - ' + n].rows));
  let stopped = 0;
  for (let stop = 0; stop < 60; stop++) {
    setup();
    let left = stop;
    let hit = false;
    const real = FakeSheet.prototype.getRange;
    const realName = FakeSheet.prototype.setName;
    const realClear = FakeSheet.prototype.clear;
    const tick = () => {
      if (--left < 0) {
        hit = true;
        throw new Error('Exceeded maximum execution time');
      }
    };
    FakeSheet.prototype.getRange = function (...a) {
      const range = real.apply(this, a);
      const set = range.setValues;
      range.setValues = function (v) {
        tick();
        return set.call(this, v);
      };
      return range;
    };
    FakeSheet.prototype.setName = function (n) {
      tick();
      return realName.call(this, n);
    };
    FakeSheet.prototype.clear = function () {
      tick();
      return realClear.call(this);
    };
    try {
      app.saveSettings({ names: ['Bình', 'An', 'Chi'] });
    } catch (e) {
      assert.match(e.message, /maximum execution time/);
    } finally {
      FakeSheet.prototype.getRange = real;
      FakeSheet.prototype.setName = realName;
      FakeSheet.prototype.clear = realClear;
    }
    if (hit) stopped++;
    const names = app.getData().names;
    assert.ok(['An,Bình,Chi', 'Bình,An,Chi'].includes(names.join()), names.join());
    assert.deepEqual(
      sheets['Khoản mua'].rows[0].slice(5),
      names.map((n) => n + ' dùng'),
      'headers follow the names, stop ' + stop,
    );
    // The first call that takes the lock finishes the job, without saving the names again.
    app.addItem(item(0, 100));
    const sheet = (n) => sheets['Chi tiêu - ' + n].rows;
    names.forEach((n, i) => {
      assert.equal(sheet(n)[0][0], 'Chi tiêu của ' + n, 'title, stop ' + stop);
      assert.equal(JSON.stringify(sheet(n)).includes('Chỉ An'), i === 0, 'purchases, stop ' + stop);
      const row = sheet(n).find((r) => r[1] === 'Chỉ Chi');
      assert.equal(row && row[2], i === 2 ? names[0] : undefined, 'payer in a sheet not renamed, stop ' + stop);
    });
    app.saveSettings({ names: ['Bình', 'An', 'Chi'] });
    assert.equal(
      JSON.stringify(['An', 'Bình', 'Chi'].map((n) => sheets['Chi tiêu - ' + n].rows)),
      want,
      'stop ' + stop,
    );
    assert.deepEqual(
      Object.keys(sheets).filter((n) => n.startsWith('~')),
      [],
      'no temporary sheet is left, stop ' + stop,
    );
  }
  assert.ok(stopped > 8, 'the loop really stopped the save midway');
});

test('a spending sheet whose row groups were removed by hand still gets the next settlement', () => {
  settleAll(app.addItem(item(0, 300)));
  // The stand-in throws, like Sheets, when asked for the group of a row that has none.
  sheets['Chi tiêu - Tôi'].groups = [];
  const d = settleAll(app.addItem(item(0, 600)));
  assert.equal(d.historyCount, 2);
  assert.equal(sheets['Chi tiêu - Tôi'].groups.length, 1);
});

test('the photo limits slide with the clock and the page is told how many reads are left', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  gemini = geminiSays({ lines: [{ name: 'A', price: 100 }] });
  let now = 1_800_000_000_000;
  vm.runInContext('Date', ctx).now = () => now;
  const minutes = (n) => (now += n * 60000);
  assert.deepEqual(app.readReceipt(photo).left, [5, 39]);
  minutes(9);
  for (let k = 0; k < 5; k++) app.readReceipt(photo);
  assert.throws(
    () => app.readReceipt(photo),
    /6 lần \(kể cả lần bị lỗi\) trong 10 phút qua\. Thử lại sau khoảng 1 phút/,
  );
  minutes(1);
  assert.deepEqual(app.readReceipt(photo).left, [0, 33]); // the first read is now over 10 minutes old
  assert.throws(() => app.readReceipt(photo), /Thử lại sau khoảng 9 phút/);
  minutes(10);
  let reads = 7;
  while (reads < 40) {
    minutes(2);
    app.readReceipt(photo);
    reads++;
  }
  minutes(20);
  assert.throws(
    () => app.readReceipt(photo),
    /40 lần \(kể cả lần bị lỗi\) trong 6 giờ qua\. Thử lại sau khoảng \d giờ/,
  );
  assert.equal(fetches.length, 40);
  minutes(360);
  assert.deepEqual(app.readReceipt(photo).left, [5, 39]);
  assert.equal(JSON.parse(cache.get('photo:user-a')).length, 1, 'old reads are forgotten');
});

test('a quota error that is not about the free tier warns that the key may cost money', () => {
  app.getData();
  props.GEMINI_API_KEY = 'k';
  const quota = (...ids) => ({
    error: { message: 'secret detail', details: [{}, null, { violations: ids.map((quotaId) => ({ quotaId })) }] },
  });
  const free = 'GenerateRequestsPerDayPerProjectPerModel-FreeTier';
  const paid = 'GenerateRequestsPerMinutePerProjectPerModel';
  const cases = [
    [quota(free), false],
    [quota(free, paid), false],
    [quota(paid), true],
    [quota(), false],
    [{ error: { message: 'Your project has exceeded its monthly spending cap.' } }, true],
    [{}, false],
    [null, false],
    ['x', false],
  ];
  for (const [body, isPaid] of cases) {
    cache.clear();
    gemini = () => [429, JSON.stringify(body)];
    assert.throws(
      () => app.readReceipt(photo),
      (e) => /có thể bị tính tiền/.test(e.message) === isPaid && !/secret/.test(e.message),
      JSON.stringify(body),
    );
  }
});

test('the Gemini key is only ever in the request header', () => {
  app.getData();
  const secret = 'AIza-very-distinct-key';
  props.GEMINI_API_KEY = secret;
  const seen = [];
  for (const answer of [
    geminiSays({ lines: [{ name: 'A', price: 100 }] }),
    () => [200, 'not json'],
    () => [400, '{"error":{"message":"API key not valid: ' + secret + '"}}'],
    () => [403, secret],
    () => [429, secret],
    () => [500, secret],
  ]) {
    cache.clear();
    gemini = answer;
    try {
      seen.push(JSON.stringify(app.readReceipt(photo)));
    } catch (e) {
      seen.push(e.message);
    }
  }
  fetches.forEach((f) => {
    assert.equal(f.opt.headers['x-goog-api-key'], secret);
    seen.push(f.url, f.opt.payload);
  });
  const everything = [
    ...seen,
    ...logs,
    JSON.stringify([...cache]),
    JSON.stringify(Object.values(sheets).map((s) => s.rows)),
  ];
  assert.ok(!everything.join('\n').includes(secret));
});

test('only a rounding step of 1, 10 or 100 is saved or used', () => {
  for (const step of [0, 5, 7, 1000, '', 'x', null, -1]) {
    assert.throws(() => app.saveSettings({ names: ['A', 'B', 'C'], step }), /Bước làm tròn/, String(step));
  }
  assert.equal(app.getData().step, 1);
  sheets['Cài đặt'].rows[3][1] = 7;
  assert.throws(() => app.getData(), /Chuyển tiền tròn đến/);
});

test('history items edited by hand never break a spending sheet or add wrong shares', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  settleAll(app.addItem(item(0, 300, undefined, 'Gạo')));
  const row = sheets['Lịch sử chốt'].rows[1];
  const good = JSON.parse(row[6])[0];
  const bad = [null, 5, {}, { ...good, ex: 'x' }, { ...good, a: '300' }, { ...good, a: -3 }, { ...good, a: 1.5 }];
  bad.push({ ...good, ex: [false, false, false, false] });
  row[6] = JSON.stringify([...bad, good]);
  app.saveSettings({ names: ['An', 'Bình', 'Chi 2'] });
  const rows = personRows('An');
  assert.equal(rows.filter((r) => r[1] === 'Gạo').length, 1);
  assert.equal(rows[2][5], '¥100');
  row[6] = '[broken';
  app.saveSettings({ names: ['An', 'Bình', 'Chi'] });
  assert.ok(personRows('An').some((r) => /Không đọc được danh sách/.test(r[1])));
});

test('a purchase from a page that still shows other names is refused', () => {
  const names = ['An', 'Bình', 'Chi'];
  app.saveSettings({ names });
  const receipt = (x) => ({
    date: '2026-12-01',
    p: 0,
    lines: [{ w: 'a', a: 50, tax: 0, ex: [false, false, false] }],
    ...x,
  });
  assert.equal(app.addItem({ ...item(0, 100), names }).items.length, 1);
  assert.equal(app.addReceipt(receipt({ names })).items.length, 2);
  app.saveSettings({ names: ['Bình', 'An', 'Chi'] });
  for (const bad of [names, ['An', 'Bình', 'Chi 2'], 'An', null]) {
    assert.throws(() => app.addItem({ ...item(0, 100), names: bad }), /Tên người trong sổ vừa thay đổi/);
    assert.throws(() => app.addReceipt(receipt({ names: bad })), /Tên người trong sổ vừa thay đổi/);
  }
  assert.throws(() => app.addItem({ ...item(0, 100), names: ['An', 'Bình'] }), /Số người trong sổ vừa thay đổi/);
  assert.equal(app.getData().items.length, 2);
});

test('a lost settings sheet is reported as soon as the book has a purchase, even before the first settle', () => {
  app.saveSettings({ names: ['An', 'Bình', 'Chi'], step: 100 });
  app.addItem(item(0, 5000));
  const s = sheets['Cài đặt'];
  s.setName('Cài đặt cũ');
  assert.throws(() => app.getData(), /Không thấy trang "Cài đặt"/);
  assert.throws(() => app.addItem(item(0, 100)), /Không thấy trang "Cài đặt"/);
  assert.ok(!sheets['Cài đặt']);
  s.setName('Cài đặt');
  const d = app.getData();
  assert.deepEqual([d.names, d.step, d.items.length], [['An', 'Bình', 'Chi'], 100, 1]);
});

test('a name that looks like a temporary header is refused', () => {
  assert.throws(() => app.saveSettings({ names: ['(đang đổi tên 1)', 'B', 'C'] }), /Tên không được bắt đầu/);
});
