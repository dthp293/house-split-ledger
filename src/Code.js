/**
 * Sổ chia tiền nhà: web app cho 3 người, dữ liệu lưu trong chính Google Sheet này.
 * Mọi số tiền tính bằng số nguyên theo đơn vị 1/6 yên, nên chia cho 1, 2 hoặc 3 người luôn chính xác.
 *
 * @OnlyCurrentDoc
 */

const SHEET_ITEMS = 'Khoản mua';
const SHEET_SETTINGS = 'Cài đặt';
const SHEET_HISTORY = 'Lịch sử chốt';
const ITEM_HEADERS = [
  'ID',
  'Ngày',
  'Món / nơi mua',
  'Ai trả (người số)',
  'Số tiền (¥)',
  'Người 1 không dùng',
  'Người 2 không dùng',
  'Người 3 không dùng',
];
const HISTORY_HEADERS = [
  'Thời điểm chốt',
  'Số khoản',
  'Tổng chi (¥)',
  'Lệnh chuyển',
  'Phần lẻ trước (⅙ ¥)',
  'Phần lẻ sau (⅙ ¥)',
  'Các khoản đã chốt (JSON)',
];
const STEPS = [1, 10, 100];
const MAX_AMOUNT = 1e9;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Sổ chia tiền nhà')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- Hàm gọi từ giao diện ---------- */

function getData() {
  return pack_(read_());
}

function addItem(input) {
  return withLock_(() => {
    const st = read_();
    const it = cleanItem_(input);
    sheet_(SHEET_ITEMS).appendRow([
      Utilities.getUuid(),
      "'" + it.date,
      txt_(it.w),
      it.p + 1,
      it.a,
      it.ex[0],
      it.ex[1],
      it.ex[2],
    ]);
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

function deleteItem(id) {
  return withLock_(() => {
    const st = read_();
    const removed = deleteRowsById_([String(id)]);
    if (removed) setVersion_(st.version + 1);
    return pack_(read_());
  });
}

function saveSettings(input) {
  return withLock_(() => {
    const st = read_();
    const names = [0, 1, 2].map((i) => cleanText_(input && input.names && input.names[i], 30, 'Tên người ' + (i + 1)));
    const step = Number(input && input.step);
    if (!STEPS.includes(step)) throw new Error('Bước làm tròn phải là 1, 10 hoặc 100 yên.');
    sheet_(SHEET_SETTINGS)
      .getRange(1, 2, 4, 1)
      .setValues([[txt_(names[0])], [txt_(names[1])], [txt_(names[2])], [step]]);
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

function settle(expectedVersion) {
  return withLock_(() => {
    const st = read_();
    if (st.version !== Number(expectedVersion)) {
      throw new Error('Dữ liệu vừa có người thay đổi. Trang đã tải lại số mới, hãy xem lại rồi chốt lại.');
    }
    const r = compute_(st);
    if (!r.ok) throw new Error('Còn khoản mua bị lỗi. Sửa hoặc xoá khoản đó trước khi chốt.');
    if (!st.items.length && !r.transfers.length) throw new Error('Chưa có gì để chốt.');

    const txText = r.transfers.length
      ? r.transfers
          .map((t) => st.names[t.from] + ' → ' + st.names[t.to] + ' ¥' + t.amt.toLocaleString('en-US'))
          .join('; ')
      : 'Không ai phải chuyển';
    const when = Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm');

    // 1. Ghi lịch sử trước, kèm toàn bộ khoản mua để có thể khôi phục nếu cần.
    sheet_(SHEET_HISTORY).appendRow([
      "'" + when,
      st.items.length,
      r.total,
      txt_(txText),
      JSON.stringify(st.carry),
      JSON.stringify(r.newCarry),
      JSON.stringify(st.items),
    ]);
    // 2. Lưu phần lẻ mới.
    sheet_(SHEET_SETTINGS)
      .getRange(5, 2, 3, 1)
      .setValues(r.newCarry.map((v) => [v]));
    // 3. Xoá đúng các khoản vừa chốt.
    deleteRowsById_(st.items.map((it) => it.id));
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

/* ---------- Tính toán (không đụng tới sheet) ---------- */

function compute_(st) {
  const paid = [0, 0, 0],
    owe = [0, 0, 0],
    detail = [[], [], []],
    errors = {};
  st.items.forEach((it) => {
    const n = it.ex.filter((x) => !x).length;
    const e = itemError_(it, n);
    if (e) {
      errors[it.id] = e;
      return;
    }
    paid[it.p] += it.a;
    const sh = (6 * it.a) / n; // luôn là số nguyên vì n là 1, 2 hoặc 3
    [0, 1, 2].forEach((i) => {
      if (!it.ex[i]) {
        owe[i] += sh;
        detail[i].push({ w: it.w, a: it.a, n: n, sh: sh });
      }
    });
  });
  const net = [0, 1, 2].map((i) => st.carry[i] + 6 * paid[i] - owe[i]);
  const S = 6 * st.step;
  const q = net.map((x) => Math.floor(x / S));
  const fr = net.map((x, i) => x - q[i] * S);
  const k = -(q[0] + q[1] + q[2]);
  [0, 1, 2]
    .sort((a, b) => fr[b] - fr[a] || a - b)
    .slice(0, k)
    .forEach((i) => {
      q[i]++;
    });
  const r = q.map((x) => x * st.step);
  const newCarry = net.map((x, i) => x - 6 * r[i]);
  const transfers = [];
  const cr = r
    .map((b, i) => ({ i: i, b: b }))
    .filter((x) => x.b > 0)
    .sort((a, b) => b.b - a.b);
  const db = r
    .map((b, i) => ({ i: i, b: -b }))
    .filter((x) => x.b > 0)
    .sort((a, b) => b.b - a.b);
  let x = 0,
    y = 0;
  while (x < db.length && y < cr.length) {
    const m = Math.min(db[x].b, cr[y].b);
    transfers.push({ from: db[x].i, to: cr[y].i, amt: m });
    db[x].b -= m;
    cr[y].b -= m;
    if (!db[x].b) x++;
    if (!cr[y].b) y++;
  }
  return {
    paid: paid,
    owe: owe,
    net: net,
    r: r,
    newCarry: newCarry,
    transfers: transfers,
    detail: detail,
    errors: errors,
    ok: Object.keys(errors).length === 0,
    total: paid[0] + paid[1] + paid[2],
  };
}

function itemError_(it, n) {
  if (!(Number.isInteger(it.p) && it.p >= 0 && it.p <= 2)) return 'Người trả không hợp lệ.';
  if (!(Number.isInteger(it.a) && it.a > 0 && it.a <= MAX_AMOUNT)) return 'Số tiền phải là số nguyên dương.';
  if (n === 0) return 'Phải có ít nhất 1 người dùng.';
  return '';
}

/* ---------- Đọc / ghi sheet ---------- */

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  return ss_().getSheetByName(name);
}

function setup_() {
  const ss = ss_();
  if (!ss.getSheetByName(SHEET_SETTINGS)) {
    const s = ss.insertSheet(SHEET_SETTINGS);
    s.getRange(1, 1, 9, 2).setValues([
      ['Tên người 1', 'Tôi'],
      ['Tên người 2', 'Bạn A'],
      ['Tên người 3', 'Bạn B'],
      ['Chuyển tiền tròn đến (¥)', 1],
      ['Phần lẻ người 1 (⅙ ¥)', 0],
      ['Phần lẻ người 2 (⅙ ¥)', 0],
      ['Phần lẻ người 3 (⅙ ¥)', 0],
      ['Phiên bản dữ liệu', 0],
      ['Ghi chú', 'Trang này do web app quản lý. Không sửa tay phần lẻ hoặc phiên bản.'],
    ]);
  }
  if (!ss.getSheetByName(SHEET_ITEMS)) {
    const s = ss.insertSheet(SHEET_ITEMS);
    s.getRange(1, 1, 1, ITEM_HEADERS.length).setValues([ITEM_HEADERS]);
    s.setFrozenRows(1);
  }
  if (!ss.getSheetByName(SHEET_HISTORY)) {
    const s = ss.insertSheet(SHEET_HISTORY);
    s.getRange(1, 1, 1, HISTORY_HEADERS.length).setValues([HISTORY_HEADERS]);
    s.setFrozenRows(1);
  }
}

function read_() {
  setup_();
  const sv = sheet_(SHEET_SETTINGS)
    .getRange(1, 2, 8, 1)
    .getValues()
    .map((r) => r[0]);
  const names = [0, 1, 2].map((i) => String(sv[i] || 'Người ' + (i + 1)));
  const step = Number(sv[3]);
  const carry = [4, 5, 6].map((i) => Number(sv[i]));
  const version = Number(sv[7]) || 0;
  if (!STEPS.includes(step)) throw new Error('Ô "Chuyển tiền tròn đến" ở trang Cài đặt phải là 1, 10 hoặc 100.');
  if (!carry.every(Number.isInteger) || carry[0] + carry[1] + carry[2] !== 0) {
    throw new Error('Phần lẻ ở trang Cài đặt không hợp lệ: phải là số nguyên và tổng bằng 0.');
  }
  const items = rows_(SHEET_ITEMS, 8)
    .filter((r) => r[0] !== '')
    .map((r) => ({
      id: String(r[0]),
      date: String(r[1]),
      w: String(r[2]),
      p: Number(r[3]) - 1,
      a: Number(r[4]),
      ex: [r[5] === true, r[6] === true, r[7] === true],
    }));
  const history = rows_(SHEET_HISTORY, 6)
    .slice(-20)
    .reverse()
    .map((r) => ({
      d: String(r[0]),
      n: Number(r[1]),
      total: Number(r[2]),
      tx: String(r[3]),
      carry: safeJson_(r[5]),
    }));
  return { names: names, step: step, carry: carry, version: version, items: items, history: history };
}

function rows_(name, cols) {
  const s = sheet_(name);
  const n = s.getLastRow() - 1;
  return n > 0 ? s.getRange(2, 1, n, cols).getValues() : [];
}

function deleteRowsById_(ids) {
  const s = sheet_(SHEET_ITEMS);
  const set = {};
  ids.forEach((id) => {
    set[id] = true;
  });
  const col = rows_(SHEET_ITEMS, 1);
  let removed = 0;
  for (let i = col.length - 1; i >= 0; i--) {
    if (set[String(col[i][0])]) {
      s.deleteRow(i + 2);
      removed++;
    }
  }
  return removed;
}

function setVersion_(v) {
  sheet_(SHEET_SETTINGS).getRange(8, 2).setValue(v);
}

function pack_(st) {
  return {
    names: st.names,
    step: st.step,
    carry: st.carry,
    version: st.version,
    items: st.items,
    history: st.history,
    result: compute_(st),
  };
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Có người khác đang ghi. Thử lại sau vài giây.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Kiểm tra dữ liệu nhập ---------- */

function cleanItem_(input) {
  if (!input || typeof input !== 'object') throw new Error('Dữ liệu khoản mua không hợp lệ.');
  const w = cleanText_(input.w, 100, 'Món / nơi mua');
  const p = Number(input.p);
  const a = Number(String(input.a).replace(/[,\s¥]/g, ''));
  const ex = [0, 1, 2].map((i) => !!(input.ex && input.ex[i] === true));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date))
    ? String(input.date)
    : Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const it = { w: w, p: p, a: a, ex: ex, date: date };
  const e = itemError_(it, ex.filter((x) => !x).length);
  if (e) throw new Error(e);
  return it;
}

function cleanText_(v, max, label) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw new Error('Nhập ' + label + '.');
  if (s.length > max) throw new Error(label + ' dài quá ' + max + ' ký tự.');
  return s;
}

// Luôn ghi chữ dưới dạng văn bản: Sheets không hiểu nhầm thành công thức (=, +, -, @), ngày hay số.
function txt_(s) {
  return "'" + String(s);
}

function safeJson_(v) {
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}
