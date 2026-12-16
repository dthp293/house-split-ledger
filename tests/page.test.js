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
