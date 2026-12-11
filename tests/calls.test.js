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
const hit = () => {
  if (counting) calls++;
};
// Count every call on a sheet and on the ranges it returns.
for (const m of Object.getOwnPropertyNames(FakeSheet.prototype)) {
  if (m === 'constructor') continue;
  const f = FakeSheet.prototype[m];
  FakeSheet.prototype[m] = function (...args) {
    hit();
    const r = f.apply(this, args);
    if (m === 'getRange') {
      for (const k of Object.keys(r)) {
        if (typeof r[k] !== 'function') continue;
        const g = r[k];
        r[k] = (...b) => (hit(), g.apply(r, b));
      }
    }
    return r;
  };
}

const sheets = {};
let uid = 0;
const spreadsheet = {
  getSheetByName: (n) => (hit(), sheets[n] || null),
  insertSheet: (n) => {
    hit();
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
  assert.ok(calls <= 60, String(calls));
});

test('adding, deleting and recording a transfer each make a small, fixed number of calls', () => {
  d = count(() => call('addItem', item(0, 1234)));
  assert.ok(calls <= 75, 'addItem ' + calls);
  const lines = [1, 2, 3, 4, 5].map((k) => ({ w: 'M' + k, a: String(100 * k), tax: '8', ex: [false, false, false] }));
  d = count(() => call('addReceipt', { date: '2026-12-01', p: 1, lines, taxes: {} }));
  assert.ok(calls <= 75, 'addReceipt ' + calls);
  const id = d.items[0].id;
  d = count(() => call('deleteItem', id));
  assert.ok(calls <= 75, 'deleteItem ' + calls);
  const t = d.result.transfers[0];
  d = count(() => call('markPaid', d.version, shownOf(d), { ...t, date: '2026-12-05' }));
  assert.ok(calls <= 75, 'markPaid ' + calls);
});

test('settling deletes the whole book in one call instead of row by row', () => {
  d = payAll(d);
  const rows = d.items.length;
  assert.ok(rows > 25);
  d = count(() => call('settle', d.version, shownOf(d)));
  assert.equal(d.items.length, 0);
  assert.ok(calls <= 170, String(calls));
});

test('saving the same names does not rebuild the spending sheets', () => {
  d = count(() => call('saveSettings', { names: d.names }));
  assert.ok(calls <= 85, String(calls));
});
