// Books of 2 to 6 people: choosing the number while the book is empty, the sheet layout, settling, and books made
// before the number could be chosen.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { FakeSheet } = require('./fake-sheets');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');
const ITEMS = 'Khoản mua';
const SETTINGS = 'Cài đặt';
const HISTORY = 'Lịch sử chốt';
const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Em', 'Phúc'];

let app, sheets, ctx;
beforeEach(() => {
  sheets = {};
  let uid = 0;
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    getSheets: () => Object.values(sheets),
    insertSheet: (n) => {
      if (sheets.failInsert) throw new Error('Exceeded maximum execution time');
      sheets[n] = new FakeSheet(n);
      sheets[n].book = sheets;
      return sheets[n];
    },
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  Object.defineProperty(sheets, 'failInsert', { value: false, writable: true, enumerable: false });
  ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      newDataValidation: () => ({ requireCheckbox: () => ({ build: () => 'checkbox' }) }),
      ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
      GroupControlTogglePosition: { BEFORE: 'BEFORE', AFTER: 'AFTER' },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { getUuid: () => 'id-' + ++uid, formatDate: () => '2026-12-05 10:00', sleep() {} },
    HtmlService: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    console: { log() {} },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    Session: { getTemporaryActiveUserKey: () => 'u' },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  app = {};
  for (const f of ['getData', 'addItem', 'addReceipt', 'deleteItem', 'settle', 'markPaid', 'saveSettings']) {
    app[f] = (...a) => JSON.parse(JSON.stringify(ctx[f](...JSON.parse(JSON.stringify(a)))));
  }
});

const rowsOf = (name) => sheets[name].rows.map((r) => [...r]);
const snapshot = () => JSON.stringify(Object.keys(sheets).map((k) => [k, sheets[k].rows]));
const resize = (n, extra = {}) => {
  const d = app.getData();
  return app.saveSettings({ names: NAMES.slice(0, n), people: n, version: d.version, ...extra });
};
const shownOf = (d) => ({ step: d.step, transfers: d.result.transfers, newCarry: d.result.newCarry });
const item = (n, p, a, ex = Array(n).fill(false)) => ({ date: '2026-12-01', w: 'Món', p, a, ex });
const payAll = (d) => {
  while (d.result.transfers.length) {
    const t = d.result.transfers[0];
    d = app.markPaid(d.version, shownOf(d), { ...t, date: '2026-12-02' });
  }
  return d;
};
const useHeads = () => sheets[ITEMS].rows[0].slice(5).filter((x) => x !== '');

test('a new book has three people and none of the extra rows, exactly as before', () => {
  const d = app.getData();
  assert.equal(d.names.length, 3);
  assert.equal(d.canResize, true);
  assert.equal(sheets[SETTINGS].rows.length, 10);
  assert.equal(sheets[ITEMS].rows[0].length, 8);
  assert.equal(sheets[HISTORY].rows[0][4], 'Phần lẻ trước (⅙ ¥)');
});

for (const n of [2, 4, 5, 6]) {
  test(`a book of ${n}: layout, purchases, transfers and settling`, () => {
    let d = resize(n);
    assert.deepEqual(d.names, NAMES.slice(0, n));
    assert.equal(d.unit, n > 3 ? 60 : 6);
    assert.deepEqual(d.carry, Array(n).fill(0));
    assert.deepEqual(
      useHeads(),
      d.names.map((x) => x + ' dùng'),
    );
    const s = sheets[SETTINGS].rows;
    assert.deepEqual([s[10][0], s[10][1]], ['Số người', n]);
    assert.equal(s[4][0], n > 3 ? 'Phần lẻ người 1 (1/60 ¥)' : 'Phần lẻ người 1 (⅙ ¥)');
    assert.equal(sheets[HISTORY].rows[0][5], n > 3 ? 'Phần lẻ sau (1/60 ¥)' : 'Phần lẻ sau (⅙ ¥)');
    d.names.forEach((x) => assert.ok(sheets['Chi tiêu - ' + x], x));

    d = app.addItem(item(n, n - 1, 1000));
    assert.equal(d.canResize, false);
    const row = sheets[ITEMS].rows[1];
    assert.equal(row[3], n);
    assert.deepEqual(row.slice(5), Array(n).fill(true));
    const onlyLast = Array.from({ length: n }, (_, i) => i !== n - 1);
    d = app.addReceipt({ date: '2026-12-01', p: 0, lines: [{ w: 'R', a: '101', tax: '8', ex: onlyLast }], taxes: {} });
    assert.equal(d.result.owe[n - 1], (1000 * d.unit) / n + 109 * d.unit);
    d = payAll(d);
    const want = d.result.newCarry;
    d = app.settle(d.version, shownOf(d));
    assert.deepEqual(d.carry, want);
    assert.deepEqual(d.history[0].carry, want);
    assert.equal(d.canResize, false);
    assert.deepEqual(d, app.getData());
    const last = rowsOf('Chi tiêu - ' + NAMES[n - 1]);
    assert.equal(last.filter((r) => r[0] === '2026-12-01').length, 2);
    // Renaming the last person changes their cell, column and sheet, and nobody else's.
    const names = [...d.names.slice(0, -1), 'Mới'];
    d = app.saveSettings({ names });
    assert.deepEqual(d.names, names);
    assert.deepEqual(
      useHeads(),
      names.map((x) => x + ' dùng'),
    );
    assert.ok(sheets['Chi tiêu - Mới'] && !sheets['Chi tiêu - ' + NAMES[n - 1]]);
    assert.deepEqual(d.carry, want);
  });
}

test('many periods with 2 to 6 people match an exact ledger through the sheet', () => {
  let seed = 7;
  const rnd = (k) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * k);
  };
  for (const n of [2, 4, 5, 6]) {
    for (const k of Object.keys(sheets)) delete sheets[k];
    let d = resize(n, { step: [1, 10, 100][n % 3] });
    const U = 60n;
    const exact = Array(n).fill(0n); // owed (+) or owing (−), in sixtieths
    for (let t = 0; t < 40; t++) {
      for (let k = 1 + rnd(5); k > 0; k--) {
        const ex = Array.from({ length: n }, () => rnd(3) === 0);
        if (ex.every(Boolean)) ex[rnd(n)] = false;
        const p = rnd(n);
        const a = 1 + rnd(30000);
        d = app.addItem(item(n, p, a, ex));
        const users = BigInt(ex.filter((x) => !x).length);
        exact[p] += U * BigInt(a);
        ex.forEach((x, i) => {
          if (!x) exact[i] -= (U * BigInt(a)) / users;
        });
      }
      while (d.result.transfers.length) {
        const x = d.result.transfers[0];
        d = app.markPaid(d.version, shownOf(d), { ...x, date: '2026-12-02' });
        exact[x.from] += U * BigInt(x.amt);
        exact[x.to] -= U * BigInt(x.amt);
      }
      d = app.settle(d.version, shownOf(d));
      const scale = 60n / BigInt(d.unit);
      d.carry.forEach((c, i) => assert.equal(BigInt(c) * scale, exact[i], `${n} people, period ${t}`));
    }
  }
});

test('the number can change back and forth while empty, and 3 people gives the original layout again', () => {
  const plain = (app.getData(), sheets[SETTINGS].rows.map((r) => r[0]));
  resize(6);
  resize(2);
  let d = resize(5);
  assert.deepEqual(d.names, NAMES.slice(0, 5));
  d = resize(3);
  assert.equal(d.unit, 6);
  assert.deepEqual(
    sheets[SETTINGS].rows.map((r) => r[0]).filter((x) => x !== ''),
    plain,
  );
  assert.equal(useHeads().length, 3);
  assert.equal(sheets[HISTORY].rows[0][4], 'Phần lẻ trước (⅙ ¥)');
  d = app.addItem(item(3, 0, 100));
  assert.equal(d.result.ok, true);
});

test('the number is refused once the book has a purchase, a settle or notes in the way', () => {
  let d = app.addItem(item(3, 0, 300));
  let before = snapshot();
  assert.throws(() => resize(6), /sổ còn trống/);
  assert.equal(snapshot(), before);
  d = app.deleteItem(d.items[0].id);
  assert.equal(d.canResize, true);
  // Notes the user typed where the new cells would go are never overwritten.
  sheets[ITEMS].rows[3] = ['', '', '', '', '', '', '', '', '', 'ghi chú'];
  before = snapshot();
  assert.throws(() => resize(6), /đang có nội dung/);
  assert.equal(snapshot(), before);
  sheets[ITEMS].rows.length = 1;
  sheets[SETTINGS].rows[12] = ['', 'ghi chú'];
  before = snapshot();
  assert.throws(() => resize(6), /Dòng 11–17/);
  assert.equal(snapshot(), before);
  sheets[SETTINGS].rows.length = 10;
  d = payAll(app.addItem(item(3, 0, 300)));
  app.settle(d.version, shownOf(d));
  assert.throws(() => resize(6), /sổ còn trống/);
});

test('a page opened before the number changed cannot write, or change it back', () => {
  const old = app.getData();
  let d = resize(6);
  const before = snapshot();
  assert.throws(() => app.addItem(item(3, 0, 300)), /Số người trong sổ vừa thay đổi/);
  assert.throws(
    () => app.saveSettings({ names: ['A', 'B', 'C'], people: 3, version: old.version }),
    /vừa có người thay đổi/,
  );
  assert.throws(() => app.saveSettings({ names: ['A', 'B', 'C'] }));
  assert.equal(snapshot(), before);
  d = resize(2);
  assert.throws(() => app.saveSettings({ names: ['A', 'B', 'C'] }), /vừa thay đổi/);
  assert.throws(() => app.addItem(item(2, 2, 300)), /Người trả/);
  for (const people of [1, 7, 2.5, 'x', null]) {
    assert.throws(() => app.saveSettings({ names: NAMES, people, version: d.version }), /Số người phải từ 2 đến 6/);
  }
});

test('a change of number stopped midway is finished by the next load', () => {
  for (const [from, to] of [
    [3, 6],
    [6, 3],
    [3, 2],
    [2, 5],
  ]) {
    for (const stop of [ITEMS, HISTORY, 'insert']) {
      for (const k of Object.keys(sheets)) delete sheets[k];
      resize(from);
      const old = Object.keys(sheets);
      if (stop === 'insert') sheets.failInsert = true;
      else sheets[stop].failSetValues = true;
      try {
        resize(to);
      } catch (e) {
        assert.match(e.message, /timed out|execution time/);
      }
      sheets.failInsert = false;
      if (stop !== 'insert') sheets[stop].failSetValues = false;
      const d = app.getData();
      const label = `${from} → ${to}, stopped at ${stop} (${old.length} sheets)`;
      assert.equal(d.names.length, to, label);
      assert.equal(useHeads().length, to, label);
      assert.equal(sheets[HISTORY].rows[0][4], `Phần lẻ trước (${to > 3 ? '1/60' : '⅙'} ¥)`, label);
      d.names.forEach((x) => assert.ok(sheets['Chi tiêu - ' + x], label));
      assert.equal(app.addItem(item(to, 0, 100)).result.ok, true, label);
    }
  }
});

test('a settle of six people stopped at any delete or remainder write is finished once', () => {
  let d = resize(6);
  d = app.addItem(item(6, 5, 1001));
  d = payAll(app.addItem(item(6, 3, 77, [true, false, false, false, false, true])));
  const want = d.result.newCarry;
  const s = sheets[SETTINGS];
  const getRange = s.getRange.bind(s);
  s.getRange = (r, c, ...rest) => {
    const range = getRange(r, c, ...rest);
    if (r === 5 && c === 2) range.setValues = () => assert.fail('Google stopped the script');
    return range;
  };
  assert.throws(() => app.settle(d.version, shownOf(d)), /Google stopped/);
  delete s.getRange;
  d = app.getData();
  assert.deepEqual(d.carry, want);
  assert.equal(d.historyCount, 1);
  assert.equal(d.items.length, 0);
});

test('cells edited by hand in a book of six stop the app instead of splitting wrongly', () => {
  resize(6);
  app.addItem(item(6, 0, 600));
  const good = structuredClone(sheets[SETTINGS].rows);
  const head = [...sheets[ITEMS].rows[0]];
  const bad = (row, col, v, re) => {
    sheets[SETTINGS].rows = structuredClone(good);
    sheets[SETTINGS].rows[row - 1][col - 1] = v;
    const before = snapshot();
    assert.throws(() => app.getData(), re, `row ${row}: ${v}`);
    assert.throws(() => app.addItem(item(6, 0, 1)), re);
    assert.equal(snapshot(), before);
  };
  bad(11, 2, 5, /Cột F–J/);
  bad(11, 2, 3, /không đúng cấu trúc/);
  bad(11, 2, '6', /B11/);
  bad(11, 1, '', /không đúng cấu trúc|Cột F–H/);
  bad(12, 1, 'x', /không đúng cấu trúc/);
  bad(15, 2, 1, /B15–B17/);
  bad(17, 2, '', /B15–B17/);
  bad(14, 2, 'x'.repeat(31), /ô B14/);
  sheets[SETTINGS].rows = good;
  sheets[ITEMS].rows.forEach((r, i) => r.splice(9, 0, i ? '' : 'Ghi chú'));
  assert.throws(() => app.getData(), /Cột F–K/);
  sheets[ITEMS].rows.forEach((r) => r.splice(9, 1));
  assert.deepEqual(sheets[ITEMS].rows[0], head);
  assert.equal(app.getData().result.ok, true);
});

test('an empty book whose use columns were wiped by hand is reported, not quietly rebuilt', () => {
  resize(6);
  sheets[ITEMS].rows[0].fill('', 5);
  const before = snapshot();
  assert.throws(() => app.getData(), /Cột F–K/);
  assert.equal(snapshot(), before);
});

test('names that look like the old headers never flip the use columns of a bigger book', () => {
  const old = ['Người 1 không', 'Người 2 không', 'Người 3 không'];
  const d = app.getData();
  const names = [...old, 'Dũng'];
  assert.throws(() => app.saveSettings({ names, people: 4, version: d.version }), /kiểu cũ/);
});

test('a settings sheet with few rows left still loads and can hold more people', () => {
  app.getData();
  sheets[SETTINGS].maxRows = 10;
  assert.equal(app.getData().names.length, 3);
  assert.equal(resize(6).names.length, 6);
});

test('names 4 to 6 are saved with names 1 to 3 in one write, and never run as formulas', () => {
  const odd = ['=1+1', '+2', '-3', '@4', '2026-12-01', 'TRUE'];
  resize(6, { names: odd }); // the stand-in throws on text without a leading apostrophe
  assert.deepEqual(app.getData().names, odd);
  let d = app.addItem(item(6, 0, 1000));
  d = payAll(d);
  d = app.settle(d.version, shownOf(d));
  const kept = rowsOf(SETTINGS).slice(3, 11).concat(rowsOf(SETTINGS).slice(14));
  const next = ['=A1', '=B1', '=C1', '=D1', '=E1', '=F1'];
  let writes = 0;
  const real = sheets[SETTINGS].getRange;
  sheets[SETTINGS].getRange = function (r, c, ...rest) {
    const range = real.call(this, r, c, ...rest);
    const set = range.setValues;
    range.setValues = function (v) {
      if (r <= 3 || (r >= 12 && r <= 14)) writes++;
      return set.call(this, v);
    };
    return range;
  };
  const after = app.saveSettings({ names: next });
  assert.equal(writes, 1);
  assert.deepEqual(after.names, next);
  assert.deepEqual(after.carry, d.carry);
  const now = rowsOf(SETTINGS).slice(3, 11).concat(rowsOf(SETTINGS).slice(14));
  now[4][1] = kept[4][1]; // the data version went up
  assert.deepEqual(now, kept);
});

test('a page that still shows three people cannot save its names into a book of four', () => {
  resize(4);
  assert.throws(() => app.saveSettings({ names: ['A', 'B', 'C'] }), /Tải lại|tải lại/);
  assert.deepEqual(app.getData().names, NAMES.slice(0, 4));
});

test('a book whose empty columns on the right were deleted can still grow to six people', () => {
  app.getData();
  sheets[ITEMS].maxColumns = 8;
  resize(6);
  assert.equal(sheets[ITEMS].maxColumns, 12);
  assert.equal(app.addItem(item(6, 5, 600)).result.owe[5], 6000);
});

test('a purchase cleared with the Delete key leaves FALSE ticks but the book is empty', () => {
  app.getData();
  sheets[ITEMS].rows.push(['', '', '', '', '', false, false, false]);
  assert.equal(app.getData().canResize, true);
  assert.equal(resize(5).names.length, 5);
});

test('the reason given when the number is refused is the real one', () => {
  const old = app.getData();
  app.addItem(item(3, 0, 300));
  assert.throws(() => app.saveSettings({ names: NAMES.slice(0, 4), people: 4, version: old.version }), /sổ còn trống/);
});

test('a number of people typed into B11 by hand is named as the problem', () => {
  resize(4);
  sheets[SETTINGS].rows[10][1] = 5;
  assert.throws(() => app.getData(), /Số người ở ô B11/);
  sheets[SETTINGS].rows[10][1] = 4;
  assert.equal(app.getData().names.length, 4);
});

// "Chi tiêu - Dũng" stays when the book goes back to 3 people; later Chi is renamed to Dũng.
test('renaming onto the tab of a removed person, stopped at any write, rebuilds it and leaves no temporary tab', () => {
  const OPS = ['setName', 'clear', 'deleteRows', 'insertRowsAfter', 'getRange'];
  const real = Object.fromEntries(OPS.map((m) => [m, FakeSheet.prototype[m]]));
  const start = () => {
    for (const k of Object.keys(sheets)) delete sheets[k];
    resize(4);
    resize(3);
    let d = app.addItem(item(3, 0, 900));
    while (d.result.transfers.length) {
      d = app.markPaid(d.version, shownOf(d), { ...d.result.transfers[0], date: '2026-12-05' });
    }
    app.settle(d.version, shownOf(d));
  };
  const rows = (name) => JSON.stringify(sheets['Chi tiêu - ' + name].rows).replace(/id-\d+/g, 'id');
  const names = ['An', 'Bình', 'Dũng'];
  start();
  app.saveSettings({ names });
  const tabs = Object.keys(sheets).sort();
  const want = names.map(rows);
  assert.match(want[2], /900/);
  let stopped = 0;
  for (let stop = 1; ; stop++) {
    start();
    let left = stop;
    for (const m of OPS) {
      FakeSheet.prototype[m] = function (...a) {
        if (--left === 0) throw new Error('Exceeded maximum execution time');
        return real[m].apply(this, a);
      };
    }
    let done = false;
    try {
      app.saveSettings({ names });
      done = true;
    } catch (e) {
      assert.match(e.message, /execution time|timed out/);
      stopped++;
    } finally {
      Object.assign(FakeSheet.prototype, real);
    }
    const d = app.getData();
    assert.ok(!Object.keys(sheets).some((k) => k.startsWith('~')), 'stop ' + stop + ': ' + Object.keys(sheets));
    if (d.names[2] === 'Dũng') {
      assert.deepEqual(names.map(rows), want, 'stop ' + stop);
      assert.deepEqual(Object.keys(sheets).sort(), tabs, 'stop ' + stop);
    }
    if (done) break;
  }
  assert.ok(stopped > 20, String(stopped));
});
