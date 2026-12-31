// Runs src/index.html in jsdom against the real src/Code.js (on the in-memory Sheets stand-in), so the page's
// behaviour is tested, not only its source text.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { FakeSheet } = require('./fake-sheets');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const CODE = fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.js'), 'utf8');

// The server: src/Code.js with a stand-in spreadsheet and a Gemini that reads two lines.
function server() {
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
  const cache = new Map();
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'GEMINI_API_KEY' ? 'k' : null) }) },
    console: { log() {} },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    Session: { getTemporaryActiveUserKey: () => 'user' },
    UrlFetchApp: {
      fetch: () => {
        const answer = {
          date: '2026-12-07',
          total: null,
          lines: [
            { name: '牛乳', price: 200 },
            { name: '洗剤', price: 300 },
          ],
        };
        const body = { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] };
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return { ctx, sheets };
}

// Opens the page. Calls named in `hold` wait until the test releases them, to play out slow answers.
// patch(ctx) can replace server functions, and people is how many names the page should show.
async function openPage(hold = {}, patch = null, people = 3) {
  const { ctx, sheets } = server();
  if (patch) patch(ctx);
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.message));
  const dom = new JSDOM(HTML, {
    runScripts: 'dangerously',
    virtualConsole,
    beforeParse(window) {
      // google.script.run: answers come later, as JSON, like the real one.
      const runner = (ok, fail) =>
        new Proxy(
          {},
          {
            get: (_, fn) =>
              fn === 'withSuccessHandler'
                ? (f) => runner(f, fail)
                : fn === 'withFailureHandler'
                  ? (f) => runner(ok, f)
                  : (...args) => {
                      const go = () => {
                        try {
                          ok(JSON.parse(JSON.stringify(ctx[fn](...JSON.parse(JSON.stringify(args))))));
                        } catch (e) {
                          fail(new window.Error(e.message));
                        }
                      };
                      if (hold[fn]) hold[fn].push(go);
                      else window.setTimeout(go, 0);
                    },
          },
        );
      window.google = { script: { run: runner() } };
    },
  });
  const w = dom.window;
  const page = {
    w,
    sheets,
    errors,
    $: (id) => w.document.getElementById(id),
    all: (sel) => [...w.document.querySelectorAll(sel)],
    // Waits until cond() is true, letting the page's timers and promises run.
    async until(cond, what) {
      for (let k = 0; k < 200; k++) {
        if (cond()) return;
        await new Promise((r) => w.setTimeout(r, 5));
      }
      assert.fail('timed out waiting for ' + what);
    },
    type(el, v) {
      el.value = v;
      el.dispatchEvent(new w.Event('input', { bubbles: true }));
    },
    click(el) {
      el.click();
    },
  };
  // The first load has run once the server has made its sheets and the page shows the names.
  await page.until(() => sheets['Khoản mua'] && page.all('#r-p option').length === people, 'the page to load');
  return page;
}

const lineTaxes = (page) => page.all('#r-lines .r-t').map((t) => t.value);
const lineNames = (page) => page.all('#r-lines .r-w').map((t) => t.value);

test('page: the receipt form starts fresh each time it opens', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  assert.deepEqual(lineTaxes(page), ['8']);
  page.type(page.$('r-taxall'), '10');
  assert.deepEqual(lineTaxes(page), ['10']);
  page.$('r-photo-msg').textContent = 'Đã điền 2 món từ ảnh.';
  page.click(page.$('r-cancel'));
  page.click(page.$('r-open'));
  assert.equal(page.$('r-taxall').value, '8');
  assert.deepEqual(lineTaxes(page), ['8']);
  assert.equal(page.$('r-photo-msg').textContent, '');
  assert.deepEqual(page.errors, []);
});

test('page: a line whose tax was changed by hand keeps it when the receipt tax changes', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  page.click(page.$('r-add'));
  const [t0] = page.all('#r-lines .r-t');
  page.type(t0, '10');
  page.type(page.$('r-taxall'), '');
  assert.deepEqual(lineTaxes(page), ['10', '']);
  page.type(t0, ''); // back to the receipt's rate: follows it again
  page.type(page.$('r-taxall'), '8');
  assert.deepEqual(lineTaxes(page), ['8', '8']);
});

test('page: a photo read that comes back after the form was reopened does not overwrite it', async () => {
  const hold = { readReceipt: [] };
  const page = await openPage(hold);
  page.w.shrinkPhoto = async () => ({ type: 'image/jpeg', data: 'aGVsbG8=' }); // jsdom has no canvas
  const pick = () => {
    const input = page.$('r-photo');
    Object.defineProperty(input, 'files', { value: [new page.w.File(['x'], 'a.jpg')], configurable: true });
    input.dispatchEvent(new page.w.Event('change'));
  };
  page.click(page.$('r-open'));
  pick();
  await page.until(() => hold.readReceipt.length === 1, 'the photo to be sent');
  page.click(page.$('r-cancel'));
  page.click(page.$('r-open'));
  page.type(page.all('#r-lines .r-w')[0], 'Gõ tay');
  hold.readReceipt.shift()(); // the late answer arrives
  await new Promise((r) => page.w.setTimeout(r, 20));
  assert.deepEqual(lineNames(page), ['Gõ tay']);
  assert.equal(page.$('r-photo-msg').textContent, '');
  assert.equal(page.$('r-photo-btn').disabled, false);
  // A read that is still current fills the form.
  pick();
  await page.until(() => hold.readReceipt.length === 1, 'the photo to be sent');
  hold.readReceipt.shift()();
  await page.until(() => lineNames(page).length === 2, 'the lines from the photo');
  assert.deepEqual(lineNames(page), ['牛乳', '洗剤']);
  assert.deepEqual(lineTaxes(page), ['8', '8']); // tax comes from the receipt's rate, not from the photo
  assert.match(page.$('r-photo-msg').textContent, /Đã điền 2 món/);
});

test('page: a tax amount typed to match the receipt is kept only while its total stays the same', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  page.type(page.all('#r-lines .r-w')[0], 'A');
  const price = page.all('#r-lines .r-a')[0];
  page.type(price, '225');
  const tax = () => page.$('r-taxes').querySelector('.r-tx');
  assert.equal(tax().value, '18');
  page.type(tax(), '19');
  // Clearing the price to retype it keeps the typed tax.
  page.type(price, '');
  page.type(price, '225');
  assert.equal(tax().value, '19');
  // The rate gone and back, with the same total, still keeps it.
  page.type(page.$('r-taxall'), '10');
  page.type(page.$('r-taxall'), '8');
  assert.equal(tax().value, '19');
  // A different total drops it and computes again.
  page.type(price, '300');
  assert.equal(tax().value, '24');
  page.type(price, '225');
  assert.equal(tax().value, '18');
});

test('page: no more than 30 lines can be added to a receipt', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  for (let k = 0; k < 40; k++) page.click(page.$('r-add'));
  assert.equal(page.all('#r-lines .r-line').length, 30);
  assert.equal(page.$('r-add').disabled, true);
  page.click(page.all('#r-lines .r-del')[0]);
  assert.equal(page.$('r-add').disabled, false);
});

test('page: a saved receipt reaches the sheet as one row per line, with the receipt tax', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  page.click(page.$('r-add'));
  const names = page.all('#r-lines .r-w');
  const prices = page.all('#r-lines .r-a');
  page.type(names[0], '牛乳');
  page.type(prices[0], '200');
  page.type(names[1], '洗剤');
  page.type(prices[1], '300');
  page.type(page.all('#r-lines .r-t')[1], '10');
  page.click(page.$('r-submit'));
  await page.until(() => page.$('receipt-form').hidden, 'the receipt to be saved');
  const rows = page.sheets['Khoản mua'].rows.slice(1);
  assert.deepEqual(
    rows.map((r) => [r[2], r[4]]),
    [
      ['牛乳 (¥200 + 8%: ¥16)', 216],
      ['洗剤 (¥300 + 10%: ¥30)', 330],
    ],
  );
  assert.match(page.$('f-ok').textContent, /Đã thêm hoá đơn 2 món/);
});

test('page: history numbers the server could not read show as ?', async () => {
  const page = await openPage();
  page.sheets['Lịch sử chốt'].rows.push([
    '2026-12-01 10:00',
    'x',
    1.5,
    'Không ai phải chuyển',
    '[0,0,0]',
    '[0,0,0]',
    '[]',
    'h1',
  ]);
  page.click(page.$('reload'));
  await page.until(() => page.w.document.body.textContent.includes('? khoản'), 'the history');
  assert.match(page.w.document.body.textContent, /\? khoản · tổng \?/);
});

test('page: people, ticks and name fields follow the number of people the server sends', async () => {
  const names = ['A', 'B', 'C', 'D', '<b>E</b>'];
  const sent = [];
  const patch = (ctx) => {
    const getData = ctx.getData;
    const answer = () => {
      getData(); // makes the sheets
      const item = { id: 'i1', date: '2026-12-01', w: 'Gạo', p: 3, a: 101, ex: [false, false, false, false, false] };
      const carry = [0, 0, 0, 0, 0];
      const unit = ctx.unit_(5);
      const result = ctx.compute_({ items: [item], carry, step: 1 });
      return {
        names,
        unit,
        step: 1,
        carry,
        version: 1,
        items: [item],
        warnings: [],
        history: [],
        historyCount: 0,
        result,
      };
    };
    ctx.getData = answer;
    ctx.addItem = (input) => (sent.push(input), answer());
    ctx.saveSettings = (input) => (sent.push(input), answer());
  };
  const page = await openPage({}, patch, 5);
  assert.equal(page.all('#people .person:not(.total)').length, 5);
  assert.equal(page.all('#detail details').length, 5);
  assert.equal(page.all('#f-use input').length, 5);
  assert.deepEqual(
    page.all('#s-names input').map((x) => x.value),
    names,
  );
  assert.equal(page.all('#people b, #detail b, #items b').length, 0, 'names stay text');
  assert.match(page.$('people').textContent, /¥20⅕/);
  page.click(page.$('r-open'));
  assert.equal(page.all('#r-lines .r-u').length, 5);
  page.type(page.$('f-w'), 'Trứng');
  page.type(page.$('f-a'), '300');
  page.click(page.$('f-use4'));
  page.click(page.$('f-submit'));
  await page.until(() => sent.length === 1, 'the purchase to be sent');
  assert.deepEqual([...sent[0].ex], [false, false, false, false, true]);
  await page.until(() => page.$('f-w').value === '', 'the form to clear');
  page.type(page.$('s-n3'), ' ');
  page.click(page.$('s-save'));
  assert.equal(page.$('s-msg').textContent, 'Nhập đủ tên 5 người.');
  page.type(page.$('s-n3'), 'Đ');
  page.click(page.$('s-save'));
  await page.until(() => sent.length === 2, 'the names to be sent');
  assert.deepEqual([...sent[1].names], ['A', 'B', 'C', 'Đ', '<b>E</b>']);
  assert.deepEqual(page.errors, []);
});

test('page: the number of people is chosen while the book is empty, then locked', async () => {
  const page = await openPage();
  const count = page.$('s-count');
  const choose = (n) => {
    count.value = String(n);
    count.dispatchEvent(new page.w.Event('change', { bubbles: true }));
  };
  const fields = () => page.all('#s-names input');
  assert.equal(count.value, '3');
  assert.equal(count.disabled, false);
  page.click(page.$('r-open'));
  choose(6);
  assert.equal(fields().length, 6);
  assert.deepEqual(
    fields().map((x) => x.value),
    ['Tôi', 'Bạn A', 'Bạn B', '', '', ''],
  );
  page.click(page.$('s-save'));
  assert.equal(page.$('s-msg').textContent, 'Nhập đủ tên 6 người.');
  // A reload keeps the choice and the names being typed.
  ['D', 'E', 'F'].forEach((x, i) => page.type(fields()[3 + i], x));
  page.click(page.$('reload'));
  await new Promise((r) => page.w.setTimeout(r, 30));
  assert.equal(count.value, '6');
  assert.equal(fields()[5].value, 'F');
  page.click(page.$('s-save'));
  await page.until(() => page.$('s-msg').textContent === 'Đã lưu.', 'the settings to be saved');
  assert.equal(page.all('#f-use input').length, 6);
  assert.equal(page.all('#people .person:not(.total)').length, 6);
  assert.equal(page.all('#r-lines .r-u').length, 6, 'the open receipt gets the new people');
  page.type(page.$('f-w'), 'Gạo');
  page.type(page.$('f-a'), '1000');
  page.click(page.$('f-submit'));
  await page.until(() => count.disabled, 'the number to lock');
  assert.match(page.$('s-count-note').textContent, /khi sổ còn trống/);
  assert.match(page.$('people').textContent, /¥166⅔/);
  assert.deepEqual(page.sheets['Khoản mua'].rows[1].slice(5), [true, true, true, true, true, true]);
  assert.deepEqual(page.errors, []);
});

test('page: an unsaved number is dropped when someone else starts using the book', async () => {
  let server;
  const page = await openPage({}, (ctx) => (server = ctx));
  const count = page.$('s-count');
  count.value = '5';
  count.dispatchEvent(new page.w.Event('change', { bubbles: true }));
  server.addItem({ date: '2026-12-01', w: 'x', p: 0, a: 100, ex: [false, false, false] });
  page.click(page.$('reload'));
  await page.until(() => count.disabled, 'the reload');
  assert.equal(count.value, '3');
  assert.equal(page.all('#s-names input').length, 3);
  assert.match(page.$('s-msg').textContent, /Sổ vừa thay đổi/);
});

const add = (page, w, a) => {
  page.type(page.$('f-w'), w);
  page.type(page.$('f-a'), a);
  page.click(page.$('f-submit'));
};
const rowCount = (page) => page.sheets['Khoản mua'].rows.length - 1;

test('page: text from the sheet is shown as text everywhere, never as HTML', async () => {
  let server;
  const page = await openPage({}, (ctx) => (server = ctx));
  const bad = (k) => `<img src=x onerror=alert(${k})>"'`.slice(0, 30);
  const d = server.saveSettings({ names: [bad(1), bad(2), bad(3)] });
  assert.equal(d.names.length, 3);
  server.addItem({ date: '2026-12-01', w: '<b id="pwn">x</b>', p: 0, a: 300, ex: [false, false, false] });
  const cells = page.sheets['Khoản mua'].rows;
  const id = `"><i id="pwn"></i>'`;
  cells.push([id, '<u id="pwn">', '<s id="pwn">', 9, 100, true, true, true]);
  cells.push(['pay:0:1:<i id="pwn">', '<u id="pwn">', '<s id="pwn">', 1, 100, false, true, false]);
  page.sheets['Lịch sử chốt'].rows.push(['<i id="pwn">', 1, 100, '<i id="pwn">', '', '[0,0,0]', '[]', 'x']);
  page.click(page.$('reload'));
  await page.until(() => page.all('#items .item').length === 2, 'the rows');
  page.click(page.$('settle'));
  assert.equal(page.$('pwn'), null);
  assert.equal(page.all('img').length, 0);
  assert.match(page.$('history').textContent, /<i id="pwn">/);
  // The ID survives the trip through the attribute, so the right row is deleted.
  page.click(page.all('#items [data-del]').find((b) => b.dataset.del === id));
  page.click(page.$('items').querySelector('[data-del-yes]'));
  await page.until(() => !cells.some((r) => r[0] === id), 'the row to be deleted');
  assert.deepEqual(page.errors, []);
});

test('page: an error after the row was saved does not lead to a second row', async () => {
  let lose = true;
  const page = await openPage({}, (ctx) => {
    for (const fn of ['addItem', 'addReceipt']) {
      const real = ctx[fn];
      ctx[fn] = (x) => {
        const d = real(x);
        if (lose) throw new Error('Mất kết nối');
        return d;
      };
    }
  });
  add(page, 'Gạo', '1000');
  await page.until(() => !page.$('f-submit').disabled, 'the save to end');
  // The reload finds the row, so the page treats it as saved.
  assert.equal(rowCount(page), 1);
  assert.equal(page.$('f-msg').textContent, '');
  assert.equal(page.$('f-w').value, '');
  // The same purchase again, on purpose, is a new row.
  lose = false;
  add(page, 'Gạo', '1000');
  await page.until(() => rowCount(page) === 2 && !page.$('f-submit').disabled, 'the second purchase');

  lose = true;
  page.click(page.$('r-open'));
  page.type(page.all('#r-lines .r-w')[0], 'Sữa');
  page.type(page.all('#r-lines .r-a')[0], '200');
  page.click(page.$('r-submit'));
  await page.until(() => page.$('receipt-form').hidden, 'the receipt form to close');
  assert.equal(rowCount(page), 3);
});

test('page: when the reload after an error fails too, saving again sends the same key', async () => {
  let down = false;
  const keys = [];
  const retries = [];
  const page = await openPage({}, (ctx) => {
    const add0 = ctx.addItem;
    const get0 = ctx.getData;
    ctx.addItem = (x) => {
      keys.push(x.key);
      retries.push(x.retry);
      const d = add0(x);
      if (down) throw new Error('Mất kết nối');
      return d;
    };
    ctx.getData = () => {
      if (down) throw new Error('Mất kết nối');
      return get0();
    };
  });
  down = true;
  add(page, 'Gạo', '1000');
  await page.until(() => !page.$('f-submit').disabled, 'the save to end');
  assert.equal(page.$('f-msg').textContent, 'Mất kết nối');
  assert.equal(page.$('f-w').value, 'Gạo');
  down = false;
  page.click(page.$('f-submit'));
  await page.until(() => page.$('f-w').value === '', 'the retry');
  assert.equal(rowCount(page), 1);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.deepEqual(retries, [false, true]);
  assert.match(keys[0], /^[0-9a-f]{32}$/);
  assert.equal(page.$('top-err').hidden, true, 'the old loading error is gone');
});

test('page: the next purchase typed while one is being saved is kept', async () => {
  const hold = { addItem: [] };
  const page = await openPage(hold);
  add(page, 'Gạo', '1000');
  await page.until(() => hold.addItem.length, 'the save to start');
  page.type(page.$('f-w'), 'Trứng');
  page.type(page.$('f-a'), '250');
  hold.addItem.shift()();
  await page.until(() => !page.$('f-submit').disabled, 'the save to end');
  assert.equal(page.$('f-w').value, 'Trứng');
  assert.equal(page.$('f-a').value, '250');
  assert.equal(rowCount(page), 1);
});

test('page: a discount in yen typed without a percentage stays when the price is corrected', async () => {
  const page = await openPage();
  page.type(page.$('f-a'), '1000');
  page.type(page.$('f-offy'), '50');
  page.type(page.$('f-a'), '1200');
  assert.equal(page.$('f-offy').value, '50');
  page.type(page.$('f-off'), '10');
  assert.equal(page.$('f-offy').value, '120');
  page.type(page.$('f-offy'), '99');
  page.type(page.$('f-a'), '1500');
  assert.equal(page.$('f-offy').value, '150', 'counted again from 10%');
  page.click(page.$('r-open'));
  const cell = (c) => page.$('r-lines').querySelector(c);
  page.type(cell('.r-a'), '500');
  page.type(cell('.r-oy'), '30');
  page.type(cell('.r-a'), '600');
  assert.equal(cell('.r-oy').value, '30');
});

test('page: ticks of an open receipt stay with their person when the number of people grows', async () => {
  let server;
  const page = await openPage({}, (ctx) => (server = ctx));
  page.click(page.$('r-open'));
  page.all('#r-lines .r-u')[1].checked = false;
  const d = server.getData();
  server.saveSettings({ names: ['A', 'B', 'C', 'D'], people: 4, version: d.version });
  page.click(page.$('reload'));
  await page.until(() => page.all('#r-lines .r-u').length === 4, 'the new person');
  assert.deepEqual(
    page.all('#r-lines .r-u').map((c) => c.checked),
    [true, false, true, true],
  );
});

test('page: choosing fewer people and then more again keeps the names', async () => {
  const page = await openPage();
  const choose = (n) => {
    page.$('s-count').value = String(n);
    page.$('s-count').dispatchEvent(new page.w.Event('change', { bubbles: true }));
  };
  choose(2);
  choose(3);
  assert.deepEqual(
    page.all('#s-names input').map((x) => x.value),
    ['Tôi', 'Bạn A', 'Bạn B'],
  );
});

test('page: keyboard focus follows a purchase from delete to confirm and back', async () => {
  const page = await openPage();
  add(page, 'Gạo', '1000');
  await page.until(() => page.all('#items [data-del]').length === 1, 'the purchase');
  const focus = () => page.w.document.activeElement;
  page.all('#items [data-del]')[0].focus();
  page.click(focus());
  assert.ok(focus().dataset.delYes, 'the confirm button');
  page.$('items').querySelector('[data-del-no]').focus();
  page.click(focus());
  assert.ok(focus().dataset.del, 'the delete button');
  page.click(focus());
  page.click(focus());
  await page.until(() => !page.all('#items .item').length, 'the purchase to be deleted');
  assert.equal(focus().id, 'h-items');

  page.click(page.$('r-open'));
  page.type(page.all('#r-lines .r-w')[0], 'Sữa');
  page.type(page.all('#r-lines .r-a')[0], '300');
  page.click(page.$('r-submit'));
  await page.until(() => page.$('receipt-form').hidden, 'the receipt');
  assert.equal(focus().id, 'r-open');
  page.click(page.all('#tx [data-pay]')[0]);
  page.click(page.$('p-submit'));
  await page.until(() => page.$('pay-form').hidden, 'the transfer');
  assert.equal(focus().id, 'pay-other');
});

test('page: the default date follows the day while the tab stays open, unless it was changed', async () => {
  const page = await openPage();
  const RealDate = page.w.Date;
  const show = () => page.w.document.dispatchEvent(new page.w.Event('visibilitychange'));
  Object.defineProperty(page.w.document, 'visibilityState', { value: 'visible', configurable: true });
  const setDay = (iso) => {
    page.w.Date = class extends RealDate {
      constructor(...a) {
        super(...(a.length ? a : [iso + 'T12:00:00']));
      }
    };
  };
  setDay('2027-03-04');
  show();
  assert.equal(page.$('f-date').value, '2027-03-04');
  page.$('f-date').value = '2027-03-01';
  setDay('2027-03-05');
  show();
  assert.equal(page.$('f-date').value, '2027-03-01');
});

test('page: the photo part says where photos go, how many can be read and when it costs money', async () => {
  const page = await openPage();
  page.click(page.$('r-open'));
  const code = CODE.match(/PHOTO_LIMITS = \[\s*\[(\d+), ([\d* ]+)\],\s*\[(\d+), ([\d* ]+)\]/);
  const num = (x) => x.split('*').reduce((p, v) => p * Number(v), 1);
  const text = page.$('r-photo-info').textContent.replace(/\s+/g, ' ');
  assert.ok(
    text.includes(`${code[1]} ảnh trong ${num(code[2]) / 60} phút và ${code[3]} ảnh trong ${num(code[4]) / 3600} giờ`),
  );
  assert.match(text, /Gemini \(Google\)/);
  assert.match(page.$('r-photo-cost').textContent.replace(/\s+/g, ' '), /có thể bị tính tiền/);
  // Choosing a photo: jsdom has no canvas, so stand in for the drawing.
  page.w.createImageBitmap = async () => ({ width: 10, height: 10 });
  page.w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  page.w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,AAAA';
  Object.defineProperty(page.$('r-photo'), 'files', { value: [new page.w.File(['x'], 'a.jpg')] });
  page.$('r-photo').dispatchEvent(new page.w.Event('change'));
  await page.until(() => /Đã điền 2 món/.test(page.$('r-photo-msg').textContent), 'the photo');
  assert.match(page.$('r-photo-msg').textContent, /còn đọc được 5 ảnh trong 10 phút này và 39 ảnh trong 6 giờ/);
  assert.ok(page.$('r-photo-info').textContent && !page.$('r-photo-cost').hidden, 'both notes stay');
});

test('page: buttons that could close a form are off while its write is running', async () => {
  const hold = { addReceipt: [], markPaid: [], settle: [] };
  const page = await openPage(hold);
  page.click(page.$('r-open'));
  page.type(page.all('#r-lines .r-w')[0], 'Sữa');
  page.type(page.all('#r-lines .r-a')[0], '300');
  page.click(page.$('r-submit'));
  await page.until(() => hold.addReceipt.length, 'the receipt to be sent');
  assert.equal(page.$('receipt-form').inert, true);
  hold.addReceipt.shift()();
  await page.until(() => page.$('receipt-form').hidden, 'the receipt');
  assert.equal(page.$('receipt-form').inert, false);

  // An empty amount marks the form; opening it again starts clean.
  page.click(page.$('pay-other'));
  page.click(page.$('p-submit'));
  assert.ok(page.$('pay-form').classList.contains('tried'));
  page.click(page.$('p-cancel'));
  while (page.all('#tx [data-pay]').length) {
    const left = page.all('#tx [data-pay]').length;
    page.click(page.all('#tx [data-pay]')[0]);
    assert.ok(!page.$('pay-form').classList.contains('tried'));
    page.click(page.$('p-submit'));
    await page.until(() => hold.markPaid.length, 'the transfer to be sent');
    assert.equal(page.$('p-cancel').disabled, true);
    hold.markPaid.shift()();
    await page.until(
      () => page.all('#tx [data-pay]').length === left - 1 && !page.$('p-cancel').disabled,
      'the transfer',
    );
  }
  page.click(page.$('settle'));
  page.click(page.$('confirm-yes'));
  await page.until(() => hold.settle.length, 'the settle to be sent');
  assert.equal(page.$('confirm-no').disabled, true);
  hold.settle.shift()();
  await page.until(() => /Đã chốt sổ/.test(page.$('settle-msg').textContent), 'the settle');
  assert.equal(page.$('confirm-no').disabled, false);
  assert.deepEqual(page.errors, []);
});

test('page: a loading error goes away after the next automatic reload, the error of a write does not', async () => {
  let down = false;
  const page = await openPage({}, (ctx) => {
    const real = ctx.getData;
    ctx.getData = () => {
      if (down) throw new Error('Mất kết nối');
      return real();
    };
    ctx.deleteItem = () => {
      throw new Error('Không xoá được');
    };
  });
  Object.defineProperty(page.w.document, 'visibilityState', { value: 'visible', configurable: true });
  const back = () => page.w.document.dispatchEvent(new page.w.Event('visibilitychange'));
  const wait = () => new Promise((r) => page.w.setTimeout(r, 30));
  down = true;
  back();
  await page.until(() => !page.$('top-err').hidden, 'the error');
  down = false;
  back();
  await page.until(() => page.$('top-err').hidden, 'the error to go away');
  add(page, 'Gạo', '1000');
  await page.until(() => page.all('#items [data-del]').length === 1, 'the purchase');
  page.w.HTMLElement.prototype.scrollIntoView = () => {};
  page.click(page.all('#items [data-del]')[0]);
  page.click(page.$('items').querySelector('[data-del-yes]'));
  await wait();
  back();
  await wait();
  assert.equal(page.$('top-err').hidden, false);
  assert.equal(page.$('top-err').textContent, 'Không xoá được');
});

test('page: a save that turns out to have worked is explained, and saving again then adds a second one', async () => {
  let down = false;
  const page = await openPage({}, (ctx) => {
    const add0 = ctx.addItem;
    const get0 = ctx.getData;
    const lost = (d) => {
      if (down) throw new Error('Mất kết nối');
      return d;
    };
    ctx.addItem = (x) => lost(add0(x));
    ctx.getData = () => lost(get0());
  });
  down = true;
  add(page, 'Nước', '150');
  await page.until(() => !page.$('f-submit').disabled, 'the save to end');
  assert.equal(page.$('f-msg').textContent, 'Mất kết nối');
  down = false;
  page.click(page.$('reload'));
  await page.until(() => page.all('#items .item').length === 1, 'the reload');
  assert.match(page.$('f-msg').textContent, /đã vào sổ từ lần bấm trước/);
  page.click(page.$('f-submit'));
  await page.until(() => page.$('f-w').value === '', 'the second save');
  assert.equal(rowCount(page), 2);
  assert.equal(page.$('f-msg').textContent, '');
});

test('page: the payer and the ticks stay with the person when two people swap names elsewhere', async () => {
  let server;
  const page = await openPage({}, (ctx) => (server = ctx));
  const swap = (names) => server.saveSettings({ names });
  const payer = () => page.$('f-p').selectedOptions[0].textContent;
  page.click(page.$('r-open'));
  page.all('#r-lines .r-u')[0].checked = false; // Tôi doesn't use it
  page.$('f-use0').checked = false;
  page.type(page.$('f-w'), 'Gạo');
  page.type(page.$('f-a'), '1000');
  assert.equal(payer(), 'Tôi');
  swap(['Bạn A', 'Tôi', 'Bạn B']);
  page.click(page.$('f-submit'));
  await page.until(() => !page.$('f-submit').disabled, 'the refusal');
  assert.match(page.$('f-msg').textContent, /Tên người trong sổ vừa thay đổi/);
  assert.equal(rowCount(page), 0);
  assert.equal(payer(), 'Tôi');
  assert.equal(page.$('r-p').selectedOptions[0].textContent, 'Tôi');
  const ticks = [true, false, true];
  assert.deepEqual(
    [0, 1, 2].map((i) => page.$('f-use' + i).checked),
    ticks,
  );
  assert.deepEqual(
    page.all('#r-lines .r-u').map((c) => c.checked),
    ticks,
  );
  page.click(page.$('f-submit'));
  await page.until(() => rowCount(page) === 1 && !page.$('f-submit').disabled, 'the save');
  const row = page.sheets['Khoản mua'].rows[1];
  assert.deepEqual([row[3], ...row.slice(5, 8)], [2, true, false, true]);
  // Only renamed: the choice stays in its place.
  swap(['Bạn A', 'Tôi mới', 'Bạn B']);
  page.$('f-p').value = '1';
  page.click(page.$('reload'));
  await page.until(() => page.$('f-p').textContent.includes('Tôi mới'), 'the new name');
  assert.equal(payer(), 'Tôi mới');
  assert.deepEqual(page.errors, []);
});

test('page: with 5 or 6 people the names break after the third one, with fewer they do not', async () => {
  const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Em', 'Phúc'];
  for (const people of [2, 3, 4, 5, 6]) {
    const page = await openPage(
      {},
      (ctx) => {
        const { version } = ctx.getData();
        ctx.saveSettings({ names: NAMES.slice(0, people), people, version });
      },
      people,
    );
    add(page, 'Gạo', '1000');
    await page.until(() => rowCount(page) === 1 && page.all('#items .item').length === 1, 'the purchase');
    page.click(page.$('r-open'));
    const want = people > 4 ? [3, people - 3] : [people];
    for (const box of ['#items .chips', '#f-use', '#r-lines .r-use']) {
      const rows = [0];
      for (const el of page.all(box)[0].children) {
        if (el.className === 'brk') rows.push(0);
        else rows[rows.length - 1]++;
      }
      assert.deepEqual(rows, want, people + ' people, ' + box);
    }
    assert.equal(page.$('app').classList.contains('rows3'), people > 4);
    assert.deepEqual(page.errors, []);
  }
});
