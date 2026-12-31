// Tax and split checked against an independent calculation: every expected value is worked out here with
// BigInt, without reusing the app's formulas, and compared with what the app writes to the stand-in sheet.
// Random inputs come from a fixed seed, so a failure always repeats.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { FakeSheet } = require('./fake-sheets');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

let seed = 1;
const rnd = (n) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};
const pick = (a) => a[rnd(a.length)];

function fresh() {
  const sheets = {};
  let uid = 0;
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    getSheets: () => Object.values(sheets),
    insertSheet: (n) => {
      sheets[n] = new FakeSheet(n);
      sheets[n].book = sheets;
      return sheets[n];
    },
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  const ctx = {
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
  const app = {};
  for (const f of ['getData', 'addItem', 'addReceipt', 'settle', 'markPaid', 'saveSettings']) {
    app[f] = (...a) => JSON.parse(JSON.stringify(ctx[f](...JSON.parse(JSON.stringify(a)))));
  }
  app.getData();
  return { app, sheets, ctx };
}
const shownOf = (d) => ({ step: d.step, transfers: d.result.transfers, newCarry: d.result.newCarry });
const B = BigInt;
const floorDiv = (a, b) => (a >= 0n ? a / b : -((-a + b - 1n) / b)); // b > 0

test('tax on a single purchase is the price after discount plus tax, both rounded down', () => {
  seed = 1;
  let app, sheets;
  for (let t = 0; t < 3000; t++) {
    if (t % 100 === 0) ({ app, sheets } = fresh()); // one period holds a limited number of rows
    const a = pick([1, 2, 99, 100, 101, 999, 1000, 9999, 12345, 999999, 1e7, 1 + rnd(1e7)]);
    const rate = pick([0, 1, 5, 8, 10, 33, 99, 100, rnd(101)]);
    const pct = rnd(3) ? 0 : pick([1, 5, 10, 20, 30, 50, 99, rnd(100)]);
    const before = sheets['Khoản mua'].rows.length;
    let off = '',
      offYen = '';
    if (pct) off = String(pct);
    if (rnd(4) === 0) offYen = String(rnd(a)); // a printed discount, 0..a-1
    const input = {
      date: '2026-12-01',
      w: 'x',
      p: rnd(3),
      a: String(a),
      ex: [false, false, false],
      tax: String(rate),
      off,
      offYen,
    };
    const disc = offYen !== '' ? B(offYen) : (B(a) * B(pct)) / 100n;
    if (disc >= B(a)) {
      assert.throws(() => app.addItem(input));
      continue;
    }
    app.addItem(input);
    const row = sheets['Khoản mua'].rows[before];
    const net = B(a) - disc;
    const want = net + (net * B(rate)) / 100n;
    assert.equal(B(row[4]), want, JSON.stringify({ a, rate, pct, offYen, got: row[4] }));
  }
});

test('receipt tax: once per rate, split so the items add up, each item within ¥1 of its exact share', () => {
  seed = 2;
  for (let t = 0; t < 4000; t++) {
    const { app, sheets } = fresh();
    const n = 1 + rnd(30);
    const rates = [0, 8, 10, pick([5, 3, 100, rnd(101)])];
    const lines = [];
    for (let k = 0; k < n; k++) {
      const a = pick([1, 2, 3, 7, 99, 100, 101, 298, 1 + rnd(500), 1 + rnd(5000), 1 + rnd(300000)]);
      const pct = rnd(4) ? 0 : pick([5, 10, 20, 30, 50, 99]);
      lines.push({
        w: 'M' + k,
        a: String(a),
        off: pct ? String(pct) : '',
        offYen: '',
        tax: String(pick(rates)),
        ex: [false, rnd(3) === 0, false],
      });
    }
    // Expected, line by line, in BigInt.
    const net = lines.map((l) => B(l.a) - (B(l.a) * B(l.off || 0)) / 100n);
    const used = [...new Set(lines.map((l) => Number(l.tax)).filter(Boolean))];
    const sums = new Map(used.map((r) => [r, lines.reduce((s, l, k) => (Number(l.tax) === r ? s + net[k] : s), 0n)]));
    const tooBig = [...sums.values()].some((s) => s > 10000000n);
    // Sometimes a printed tax within ¥1 per line of the exact one, sometimes one that is too far off.
    const taxes = {};
    let refuse = tooBig;
    for (const r of used) {
      if (rnd(3)) continue;
      const s = sums.get(r);
      const cnt = B(lines.filter((l) => Number(l.tax) === r).length);
      const exact100 = s * B(r); // exact tax × 100
      const lo = floorDiv(exact100 - 100n * cnt + 99n, 100n); // smallest T with |100T − exact100| ≤ 100·cnt
      const hi = floorDiv(exact100 + 100n * cnt, 100n);
      let T = lo < 0n ? 0n : lo;
      T += B(rnd(Number(hi - T) + 1));
      if (rnd(8) === 0) {
        T = hi + 1n;
        refuse = true;
      }
      taxes[r] = String(T);
    }
    const input = { date: '2026-12-01', p: rnd(3), lines, taxes };
    if (refuse) {
      assert.throws(() => app.addReceipt(input));
      assert.equal(sheets['Khoản mua'].rows.length, 1, 'nothing written on refusal');
      continue;
    }
    app.addReceipt(input);
    const rows = sheets['Khoản mua'].rows.slice(1);
    assert.equal(rows.length, n);
    // Per rate: item taxes add up to the receipt tax, each is floor or floor+1 of its exact share,
    // and the +1s go to the largest remainders (so no other split is closer).
    for (const r of used) {
      const idx = lines.map((_, k) => k).filter((k) => Number(lines[k].tax) === r);
      const s = sums.get(r);
      const T = taxes[r] !== undefined ? B(taxes[r]) : (s * B(r)) / 100n;
      const got = idx.map((k) => B(rows[k][4]) - net[k]);
      assert.equal(
        got.reduce((x, y) => x + y, 0n),
        T,
        'rate total',
      );
      const base = idx.map((k) => (net[k] * T) / s);
      const rem = idx.map((k) => (net[k] * T) % s);
      got.forEach((g, j) => assert.ok(g === base[j] || g === base[j] + 1n, 'within ¥1 of exact share'));
      const up = got.map((g, j) => g - base[j]);
      for (let i = 0; i < idx.length; i++)
        for (let j = 0; j < idx.length; j++)
          if (up[i] === 1n && up[j] === 0n)
            assert.ok(rem[i] > rem[j] || (rem[i] === rem[j] && i < j), 'largest remainder');
    }
    lines.forEach((l, k) => {
      if (l.tax === '0') assert.equal(B(rows[k][4]), net[k], 'no tax line unchanged');
      assert.deepEqual(
        [rows[k][5], rows[k][6], rows[k][7]],
        l.ex.map((x) => !x),
        'who uses',
      );
      assert.equal(rows[k][3], input.p + 1, 'payer');
    });
  }
});

test('split and settle over many periods always match an exact ledger, to a sixth of a yen', () => {
  seed = 3;
  for (let run = 0; run < 6; run++) {
    const { app } = fresh();
    let d = app.getData();
    // Exact money each person is owed (+) or owes (−) since the start, in sixths of a yen.
    const exact = [0n, 0n, 0n];
    // Money that really moved between people (transfers recorded), in yen ×6.
    const moved = [0n, 0n, 0n];
    for (let t = 0; t < 400; t++) {
      if (rnd(40) === 0) d = app.saveSettings({ names: d.names, step: pick([1, 10, 100]) });
      const count = rnd(6);
      for (let j = 0; j < count; j++) {
        const ex = [0, 1, 2].map(() => rnd(3) === 0);
        if (ex.every(Boolean)) ex[rnd(3)] = false;
        const a = pick([1, 2, 5, 7, 10, 11, 100, 101, 1 + rnd(30000), 1e9, 1 + rnd(1e9)]);
        const p = rnd(3);
        d = app.addItem({ date: '2026-12-01', w: 'x', p, a: String(a), ex });
        const users = ex.filter((x) => !x).length;
        exact[p] += 6n * B(a);
        ex.forEach((x, i) => {
          if (!x) exact[i] -= (6n * B(a)) / B(users);
        });
      }
      // The shares each person sees add up to what was spent.
      const R = d.result;
      assert.equal(B(R.owe[0]) + B(R.owe[1]) + B(R.owe[2]), 6n * B(R.total), 'shares add up');
      assert.equal(B(R.net[0]) + B(R.net[1]) + B(R.net[2]), 0n, 'balances add up to 0');
      // Each person's balance before rounding is exactly the ledger minus what was already settled.
      for (let i = 0; i < 3; i++) assert.equal(B(R.net[i]), exact[i] + moved[i], 'net = exact + paid out');
      // Rounded amounts: multiples of the step, add up to 0, within one step of the exact balance.
      const S = 6 * d.step;
      let sumR = 0n;
      R.r.forEach((r, i) => {
        assert.equal(Math.abs(r % d.step), 0, 'multiple of step');
        assert.ok(Math.abs(R.net[i] - 6 * r) < S, 'within one step');
        assert.equal(B(R.newCarry[i]), B(R.net[i]) - 6n * B(r), 'carry is the rest');
        sumR += B(r);
      });
      assert.equal(sumR, 0n);
      // The round-ups go to the largest leftovers, so nobody is rounded further than needed.
      const SB = B(S);
      const fr = R.net.map((x) => B(x) - floorDiv(B(x), SB) * SB);
      const upd = R.r.map((r, i) => B(6 * r) - B(R.net[i]) + fr[i] > 0n);
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) if (upd[i] && !upd[j]) assert.ok(fr[i] >= fr[j], 'round up the largest leftovers');
      // Transfers settle exactly the rounded amounts, at most 2 of them.
      const bal = [0, 0, 0];
      R.transfers.forEach((x) => {
        assert.ok(x.amt > 0 && x.from !== x.to);
        bal[x.from] += x.amt;
        bal[x.to] -= x.amt;
      });
      assert.ok(R.transfers.length <= 2);
      R.r.forEach((r, i) => assert.equal(bal[i] + r, 0, 'transfers match balances'));
      if (!d.items.length && !R.transfers.length) continue;
      if (rnd(3) !== 0) continue; // settle only sometimes, so periods hold many purchases
      // Pay everything (sometimes a different amount first), then settle.
      let guard = 0;
      while (d.result.transfers.length && guard++ < 50) {
        const x = d.result.transfers[0];
        let amt = rnd(4) === 0 && x.amt > 1 ? 1 + rnd(x.amt + 50) : x.amt;
        amt = Math.min(amt, 1e9); // the app records at most ¥1,000,000,000 at a time
        d = app.markPaid(d.version, shownOf(d), { from: x.from, to: x.to, amt, date: '2026-12-05' });
        moved[x.from] += 6n * B(amt);
        moved[x.to] -= 6n * B(amt);
      }
      const carryBefore = d.result.newCarry;
      d = app.settle(d.version, shownOf(d));
      assert.deepEqual(d.carry, carryBefore, 'carry saved as shown');
      // After a settle, only the carry is left, and it equals exact − money moved.
      for (let i = 0; i < 3; i++) assert.equal(B(d.carry[i]), exact[i] + moved[i], 'carry = exact + paid out');
      assert.equal(d.carry[0] + d.carry[1] + d.carry[2], 0);
    }
  }
});

test('the split is exact for any number of people from 1 to 6', () => {
  seed = 4;
  const { ctx } = fresh();
  for (let people = 1; people <= 6; people++) {
    const U = B(ctx.unit_(people));
    for (let n = 1n; n <= B(people); n++) assert.equal(U % n, 0n, 'the unit divides by every number of users');
    const all = [...Array(people).keys()];
    let carry = all.map(() => 0);
    const exact = all.map(() => 0n); // owed (+) or owing (−) since the start, less the rounded amounts settled
    for (let t = 0; t < 600; t++) {
      const step = pick([1, 10, 100]);
      const items = [];
      for (let k = rnd(8); k > 0; k--) {
        if (people > 1 && rnd(5) === 0) {
          const from = rnd(people);
          const to = (from + 1 + rnd(people - 1)) % people;
          const a = 1 + rnd(50000);
          const id = `pay:${from + 1}:${to + 1}:${a}:${t}-${k}`;
          items.push({ id, w: 'x', p: from, a, ex: all.map((i) => i !== to), pay: true });
          exact[from] += U * B(a);
          exact[to] -= U * B(a);
          continue;
        }
        const ex = all.map(() => rnd(3) === 0);
        if (ex.every(Boolean)) ex[rnd(people)] = false;
        const a = pick([1, 2, 7, 11, 101, 1 + rnd(30000), 1e9]);
        const p = rnd(people);
        items.push({ id: `i${t}-${k}`, w: 'x', p, a, ex, pay: false });
        const users = B(ex.filter((x) => !x).length);
        exact[p] += U * B(a);
        ex.forEach((x, i) => {
          if (!x) exact[i] -= (U * B(a)) / users;
        });
      }
      const R = JSON.parse(JSON.stringify(ctx.compute_({ items, carry, step })));
      const add = (xs) => xs.reduce((x, y) => x + B(y), 0n);
      assert.equal(R.ok, true, JSON.stringify(R.errors));
      assert.equal(R.r.length, people);
      assert.equal(add(R.owe), U * B(R.total), 'shares add up to what was spent');
      assert.equal(add(R.r), 0n, 'rounded amounts add up to 0');
      assert.equal(add(R.newCarry), 0n, 'leftovers add up to 0');
      const S = U * B(step);
      const up = [];
      const left = [];
      all.forEach((i) => {
        assert.equal(B(R.net[i]), exact[i], 'balance matches the exact ledger');
        assert.equal(Math.abs(R.r[i] % step), 0, 'multiple of the step');
        assert.equal(B(R.newCarry[i]), exact[i] - U * B(R.r[i]), 'leftover is the rest');
        const low = floorDiv(exact[i], S);
        left[i] = exact[i] - low * S;
        up[i] = B(R.r[i]) / B(step) - low;
        assert.ok(up[i] === 0n || up[i] === 1n, 'rounded down or up by one step');
      });
      all.forEach((i) =>
        all.forEach((j) => {
          if (up[i] && !up[j]) assert.ok(left[i] > left[j] || (left[i] === left[j] && i < j), 'largest leftovers');
        }),
      );
      const bal = R.r.map(B);
      R.transfers.forEach((x) => {
        assert.ok(x.amt > 0 && x.from !== x.to);
        bal[x.from] += B(x.amt);
        bal[x.to] -= B(x.amt);
      });
      assert.ok(
        bal.every((b) => b === 0n),
        'transfers settle the rounded amounts',
      );
      assert.ok(R.transfers.length <= people - 1, 'at most one transfer fewer than people');
      assert.equal(ctx.validCarry_(R.newCarry, people), true);
      all.forEach((i) => (exact[i] -= U * B(R.r[i])));
      carry = R.newCarry;
    }
  }
  assert.throws(() => ctx.unit_(0));
  assert.throws(() => ctx.unit_(7));
});

test('a transfer naming someone who is not in the book is an error', () => {
  const { ctx } = fresh();
  const pay = { id: 'pay:4:1:500:x', w: 'x', p: 3, a: 500, pay: true };
  const run = (n) =>
    ctx.compute_({
      items: [{ ...pay, ex: [...Array(n).keys()].map((i) => i !== 0) }],
      carry: Array(n).fill(0),
      step: 1,
    });
  assert.equal(run(3).ok, false);
  assert.deepEqual([...run(3).sent], [0, 0, 0]);
  assert.equal(run(4).ok, true);
  assert.deepEqual([...run(4).sent], [0, 0, 0, 500]);
});
