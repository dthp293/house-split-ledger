// Every Google Sheets call is a round trip over the network, so the number of calls is most of the time a
// write takes. These tests count the calls on the stand-in sheet and fail if an action starts making many more.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { FakeSheet } = require('./fake-sheets');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

let counting = false;
let calls = 0;
let reads = 0; // values read from a sheet: the calls that wait for Google
let ranges = []; // A1 ranges read, to see which columns a call reads
let reading = false;
const hit = () => {
  if (counting) calls++;
};
// Calls that change what the sheets hold, counted to check that the app never uses values it read before a write.
const WRITES = new Set([
  'setValue',
  'setValues',
  'appendRow',
  'deleteRow',
  'deleteRows',
  'insertRowsAfter',
  'clear',
  'setName',
]);
let writes = 0;
let personWrites = 0;
const wrote = (sheet, m) => {
  if (!WRITES.has(m)) return;
  writes++;
  if (sheet.name.startsWith('Chi tiêu')) personWrites++;
};
// Count every call on a sheet and on the ranges it returns.
for (const m of Object.getOwnPropertyNames(FakeSheet.prototype)) {
  if (m === 'constructor') continue;
  const f = FakeSheet.prototype[m];
  FakeSheet.prototype[m] = function (...args) {
    hit();
    if (counting && m === 'getRange' && typeof args[0] === 'string') ranges.push(this.name + '!' + args[0]);
    wrote(this, m);
    const sheet = this;
    const r = f.apply(this, args);
    if (m === 'getRange') {
      for (const k of Object.keys(r)) {
        if (typeof r[k] !== 'function') continue;
        const g = r[k];
        if (k === 'getValues' || k === 'getValue') {
          r[k] = (...b) => {
            hit();
            if (reading) return g.apply(r, b);
            if (counting) reads++;
            reading = true;
            try {
              return g.apply(r, b);
            } finally {
              reading = false;
            }
          };
        } else r[k] = (...b) => (hit(), wrote(sheet, k), g.apply(r, b));
      }
    }
    return r;
  };
}

const sheets = {};
let uid = 0;
const spreadsheet = {
  getSheetByName: (n) => (hit(), sheets[n] || null),
  getSheets: () => (hit(), Object.values(sheets)),
  insertSheet: (n) => {
    hit();
    writes++;
    personWrites++;
    sheets[n] = new FakeSheet(n);
    sheets[n].book = sheets;
    return sheets[n];
  },
  getSpreadsheetTimeZone: () => 'Asia/Tokyo',
};
const ctx = {
  SpreadsheetApp: {
    getActiveSpreadsheet: () => (hit(), spreadsheet),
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
// Each call keeps the values it read until it writes; every write must be followed by dirty_() before the next read.
let cleanAt = 0;
let personCleanAt = 0;
for (const [fn, wrap] of [
  ['begin_', () => ((cleanAt = writes), (personCleanAt = personWrites))],
  ['dirty_', (people) => ((cleanAt = writes), people && (personCleanAt = personWrites))],
  ['vals_', (name) => assert.equal(writes, cleanAt, 'read "' + name + '" after a write without dirty_()')],
  ['personSheet_', (t) => assert.equal(personWrites, personCleanAt, 'read "' + t + '" after it changed')],
]) {
  const f = ctx[fn];
  ctx[fn] = (...a) => (wrap(...a), f(...a));
}
const J = (x) => JSON.parse(JSON.stringify(x));
const call = (fn, ...args) => J(ctx[fn](...J(args)));
const shownOf = (d) => ({ step: d.step, transfers: d.result.transfers, newCarry: d.result.newCarry });
const item = (p, a) => ({ date: '2026-12-01', w: 'Món', p, a: String(a), ex: [false, false, false] });
const payAll = (d) => {
  while (d.result.transfers.length) {
    const t = d.result.transfers[0];
    d = call('markPaid', d.version, shownOf(d), { ...t, date: '2026-12-05' });
  }
  return d;
};
function count(fn) {
  calls = 0;
  reads = 0;
  ranges = [];
  counting = true;
  try {
    return fn();
  } finally {
    counting = false;
  }
}

let d;
// A book in use for a while: 20 settles in the history and 25 open purchases.
before(() => {
  call('getData');
  d = call('saveSettings', { names: ['An', 'Bình', 'Chi'], step: 10 });
  for (let s = 0; s < 20; s++) {
    for (let k = 0; k < 6; k++) d = call('addItem', item(k % 3, 500 + k * 37));
    d = payAll(d);
    d = call('settle', d.version, shownOf(d));
  }
  for (let k = 0; k < 25; k++) d = call('addItem', item(k % 3, 300 + k * 11));
});

test('loading the page reads each sheet once', () => {
  count(() => call('getData'));
  // 3 main sheets, A1 of the 3 spending sheets, and "Cài đặt" again to see whether anyone wrote meanwhile.
  assert.equal(reads, 7);
  // Column G of the history holds every settled item (up to 49,000 characters a settle): not read just to load.
  assert.deepEqual(ranges, ['Cài đặt!A1:B', 'Khoản mua!A1:I', 'Lịch sử chốt!A1:F', 'Cài đặt!A1:B']);
  assert.ok(calls <= 32, String(calls));
});

test('adding, deleting and recording a transfer each make a small, fixed number of calls', () => {
  d = count(() => call('addItem', item(0, 1234)));
  // The 3 main sheets before the lock work, again before writing (to catch a column inserted meanwhile) and again
  // for the answer, plus A1 of the 3 spending sheets.
  assert.equal(reads, 12, 'addItem reads');
  assert.ok(!ranges.includes('Lịch sử chốt!A1:H'), ranges.join());
  assert.ok(calls <= 60, 'addItem ' + calls);
  const lines = [1, 2, 3, 4, 5].map((k) => ({ w: 'M' + k, a: String(100 * k), tax: '8', ex: [false, false, false] }));
  d = count(() => call('addReceipt', { date: '2026-12-01', p: 1, lines, taxes: {} }));
  assert.equal(reads, 12, 'addReceipt reads');
  assert.ok(calls <= 60, 'addReceipt ' + calls);
  const id = d.items[0].id;
  d = count(() => call('deleteItem', id));
  assert.ok(reads <= 15, 'deleteItem reads ' + reads);
  assert.ok(calls <= 60, 'deleteItem ' + calls);
  const t = d.result.transfers[0];
  d = count(() => call('markPaid', d.version, shownOf(d), { ...t, date: '2026-12-05' }));
  assert.equal(reads, 12, 'markPaid reads');
  assert.ok(calls <= 60, 'markPaid ' + calls);
});

// The page sends a key with every save. Only a retry may look for it in the settled items.
test('saving with a key reads no more than without one', () => {
  const key = (c) => c.repeat(32);
  d = count(() => call('addItem', { ...item(0, 1234), names: d.names, key: key('a'), retry: false }));
  assert.equal(reads, 12);
  assert.ok(!ranges.includes('Lịch sử chốt!A1:H'), ranges.join());
  const lines = [{ w: 'M', a: '100', tax: '8', ex: [false, false, false] }];
  d = count(() => call('addReceipt', { date: '2026-12-01', p: 1, lines, taxes: {}, key: key('b'), retry: false }));
  assert.equal(reads, 12);
  assert.ok(!ranges.includes('Lịch sử chốt!A1:H'), ranges.join());
  d = count(() => call('addItem', { ...item(0, 1234), key: key('c'), retry: true }));
  assert.ok(ranges.includes('Lịch sử chốt!A1:H'), ranges.join());
});

test('settling deletes the whole book in one call instead of row by row', () => {
  d = payAll(d);
  const rows = d.items.length;
  assert.ok(rows > 25);
  const book = sheets['Khoản mua'];
  const deletes = [];
  const deleteRow = book.deleteRow;
  const deleteRows = book.deleteRows;
  book.deleteRow = (...a) => (deletes.push(['deleteRow', ...a]), deleteRow.apply(book, a));
  book.deleteRows = (...a) => (deletes.push(['deleteRows', ...a]), deleteRows.apply(book, a));
  try {
    d = count(() => call('settle', d.version, shownOf(d)));
  } finally {
    delete book.deleteRow;
    delete book.deleteRows;
  }
  assert.equal(d.items.length, 0);
  assert.deepEqual(deletes, [['deleteRows', 2, rows]]);
  assert.ok(ranges.includes('Lịch sử chốt!A1:H')); // settling writes the spending sheets from the whole history
  assert.ok(calls <= 175, String(calls));
});

test('saving the same names does not rebuild the spending sheets', () => {
  d = count(() => call('saveSettings', { names: d.names }));
  assert.ok(calls <= 70, String(calls));
});

// Each call keeps what it read until it writes. An answer built from data read before a write would differ from
// what a fresh load shows.
test('every answer matches what loading the page right after shows', () => {
  const fresh = () => call('getData');
  const same = (got, label) => assert.deepEqual(got, fresh(), label);
  d = call('addItem', item(1, 777));
  same(d, 'addItem');
  const lines = [1, 2].map((k) => ({ w: 'R' + k, a: String(150 * k), tax: '8', ex: [false, true, false] }));
  d = call('addReceipt', { date: '2026-12-02', p: 2, lines, taxes: {} });
  same(d, 'addReceipt');
  d = call('deleteItem', d.items[0].id);
  same(d, 'deleteItem');
  const t = d.result.transfers[0];
  d = call('markPaid', d.version, shownOf(d), { ...t, date: '2026-12-05' });
  same(d, 'markPaid');
  d = payAll(d);
  d = call('settle', d.version, shownOf(d));
  same(d, 'settle');
  d = call('saveSettings', { names: ['An', 'Bảo', 'Chi'] });
  same(d, 'saveSettings');
  d = call('addItem', item(1, 50));
  same(d, 'addItem after a rename');
});

// The same checks (no value used after a write, answers equal a fresh load) on the paths that run before an action.
test('a stopped settle, old use columns and a deleted spending sheet are handled on fresh data', () => {
  const book = sheets['Khoản mua'];
  d = call('addItem', item(0, 600));
  d = call('addItem', item(1, 300));
  d = payAll(d);
  book.rows.splice(2, 0, []); // two blocks, so the settle can stop between two deletes
  book.failDeleteAfter = 1;
  assert.throws(() => call('settle', d.version, shownOf(d)), /maximum execution time/);
  book.failDeleteAfter = Infinity;
  d = call('getData');
  assert.equal(d.items.length, 0);
  assert.deepEqual(d, call('getData'));

  d = call('addItem', item(2, 900));
  const headers = book.rows[0].slice(5, 8);
  book.rows[0].splice(5, 3, 'Người 1 không dùng', 'Người 2 không dùng', 'Người 3 không dùng');
  book.rows.slice(1).forEach((r) => {
    if (r[0]) [5, 6, 7].forEach((c) => (r[c] = r[c] !== true));
  });
  const migrated = call('getData');
  assert.deepEqual(book.rows[0].slice(5, 8), headers);
  assert.deepEqual(migrated.items, d.items);
  assert.deepEqual(migrated, call('getData'));

  const title = 'Chi tiêu - ' + d.names[2];
  delete sheets[title];
  d = call('addItem', item(1, 120));
  assert.ok(sheets[title].rows.length > 0);
  assert.deepEqual(d, call('getData'));
});
