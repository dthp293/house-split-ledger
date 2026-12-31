/**
 * Sổ chia tiền: web app cho 2 đến 6 người (mặc định 3), dữ liệu lưu trong chính Google Sheet này.
 * Mọi số tiền tính bằng số nguyên theo đơn vị 1/6 yên (sổ 4–6 người: 1/60 yên), nên chia cho bao nhiêu người trong
 * sổ cũng luôn chính xác (xem unit_).
 *
 * @OnlyCurrentDoc
 */

const SHEET_ITEMS = 'Khoản mua';
const SHEET_SETTINGS = 'Cài đặt';
const SHEET_HISTORY = 'Lịch sử chốt';
const ITEM_HEADERS = ['ID', 'Ngày', 'Món / nơi mua', 'Ai trả (người số)', 'Số tiền (¥)'];
// Từ cột F, mỗi người một cột ô đánh dấu "<tên> dùng" (đánh dấu = người đó dùng chung món); sổ 3 người là F–H, sổ 6
// người là F–K. Tiêu đề lấy tên ở trang Cài đặt.
// Sheet tạo trước đây có tiêu đề cũ "Người X không dùng" (đánh dấu = không dùng): app tự đổi sang kiểu mới.
const OLD_USE_HEADERS = ['Người 1 không dùng', 'Người 2 không dùng', 'Người 3 không dùng'];
// Tiêu đề tạm của các cột đó trong lúc đổi tên.
const TEMP_USE = '(đang đổi tên ';
// unit: ký hiệu đơn vị của phần lẻ, xem unitText_.
const historyHeaders_ = (unit) => [
  'Thời điểm chốt',
  'Số khoản',
  'Tổng chi (¥)',
  'Lệnh chuyển',
  'Phần lẻ trước (' + unit + ' ¥)',
  'Phần lẻ sau (' + unit + ' ¥)',
  'Các khoản đã chốt (JSON)',
  'Mã lần chốt',
];
const settingsLabels_ = (unit) => [
  'Tên người 1',
  'Tên người 2',
  'Tên người 3',
  'Chuyển tiền tròn đến (¥)',
  'Phần lẻ người 1 (' + unit + ' ¥)',
  'Phần lẻ người 2 (' + unit + ' ¥)',
  'Phần lẻ người 3 (' + unit + ' ¥)',
  'Phiên bản dữ liệu',
];
// Dòng 11–17 của "Cài đặt", chỉ có ở sổ khác 3 người. Không có các dòng này là sổ 3 người, như mọi sổ tạo trước đây.
const COUNT_LABEL = 'Số người';
const extraLabels_ = (unit) => [
  COUNT_LABEL,
  'Tên người 4',
  'Tên người 5',
  'Tên người 6',
  'Phần lẻ người 4 (' + unit + ' ¥)',
  'Phần lẻ người 5 (' + unit + ' ¥)',
  'Phần lẻ người 6 (' + unit + ' ¥)',
];
const SETTINGS_ROWS = 17;
const PENDING_LABEL = 'Lần chốt đang ghi (app tự quản lý)';
// Mỗi người một trang liệt kê các khoản mình dùng, nhóm theo từng lần chốt. App viết lại cả trang từ
// "Lịch sử chốt" sau mỗi lần chốt hay đổi tên, nên trang luôn khớp lịch sử; ô A1 đánh dấu trang do app ghi.
const PERSON_PREFIX = 'Chi tiêu - ';
const PERSON_MARK = 'Chi tiêu của ';
// Tên tạm của trang chi tiêu trong lúc đổi tên người.
const PARKED = '~Đang đổi tên ';
const PERSON_HEADERS = ['Ngày', 'Món / nơi mua', 'Ai trả', 'Số tiền (¥)', 'Số người dùng'];
// Một ô của Google Sheets chứa tối đa 50.000 ký tự.
const MAX_CELL_TEXT = 49000;
const STEPS = [1, 10, 100];
// Số người trong sổ, chọn khi sổ còn trống (xem resize_). Đọc bằng peopleCount_().
const DEFAULT_PEOPLE = 3;
const MIN_PEOPLE = 2;
const MAX_PEOPLE = 6;
const STALE_PEOPLE = 'Số người trong sổ vừa thay đổi. Bấm Tải lại rồi nhập lại.';
const MAX_AMOUNT = 1e9;
// Một lần chuyển tiền giữa hai người được ghi thành một dòng ở "Khoản mua" với ID
// pay:<người chuyển>:<người nhận>:<số tiền>:<mã>, người đánh số từ 1. Người chuyển ở cột "Ai trả", chỉ người nhận được
// đánh dấu. Dòng này chỉ đổi số dư, không tính vào tổng chi. ID mang sẵn số liệu nên sửa tay lệch là bị phát hiện.
const PAY_PREFIX = 'pay:';
const PAY_ID = /^pay:([1-9]):([1-9]):([1-9][0-9]{0,9}):[^:]+$/;
// Giới hạn độ dài JSON các khoản khi thêm khoản mua, chừa chỗ cho các lần chuyển và phần còn lại của dòng lịch sử.
const MAX_ITEMS_TEXT = 40000;
// Hoá đơn: tối đa bao nhiêu món, và tổng trước thuế tối đa (giữ tích số tiền × thuế trong phạm vi số nguyên chính xác).
const MAX_RECEIPT_LINES = 30;
const MAX_RECEIPT_TOTAL = 1e7;
const DUP_ID_MESSAGE = 'ID này nằm ở nhiều dòng (dòng bị chép). Xoá dòng thừa ngay trong sheet "Khoản mua".';
// Tên người gõ tay trong trang Cài đặt cũng phải ngắn như khi lưu từ trang web, vì tên trang chi tiêu có giới hạn độ dài.
const MAX_NAME = 30;
// Đọc ảnh hoá đơn bằng Gemini API (gói miễn phí). Khoá đặt ở Script Properties (GEMINI_API_KEY), không bao giờ
// nằm trong code hay gửi về trang. Model đổi được bằng GEMINI_MODEL, khi Google ngừng model mặc định.
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
// Ảnh gửi từ trang (base64): trang đã thu nhỏ còn vài trăm KB; giới hạn này chặn ảnh gốc gửi nhầm.
const MAX_PHOTO_BASE64 = 4 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Thời gian đợi trước mỗi lần thử lại khi Gemini quá tải.
const GEMINI_RETRY_WAITS_MS = [1000, 3000];
// Số lần đọc ảnh tối đa của mỗi người: [số lần, trong bao nhiêu giây]. Chặn một người (kể cả người chỉ có quyền xem
// sheet) gọi liên tục làm hết lượt miễn phí của cả nhà.
const PHOTO_LIMITS = [
  [6, 10 * 60],
  [40, 6 * 60 * 60],
];
// Thông báo khi Gemini trả lời nhưng không dùng được câu trả lời, theo lý do.
const GEMINI_UNUSABLE = {
  blocked: 'Gemini từ chối đọc ảnh này (bộ lọc an toàn của Google). Thử ảnh khác hoặc nhập tay.',
  cut: 'Câu trả lời của Gemini bị cắt giữa chừng, thường do hoá đơn quá dài; đã thử 2 lần. Chụp gần hơn cho chữ rõ, hoặc nhập tay.',
  format: 'Gemini trả lời không đúng dạng, đã thử 2 lần. Bấm đọc lại, hoặc nhập tay nếu vẫn lỗi.',
};
const RECEIPT_PROMPT = [
  'This is a photo of a Japanese shop receipt. Read it and answer with JSON only, in this shape:',
  '{"date": "YYYY-MM-DD or empty", "total": number or null,',
  ' "lines": [{"name": string, "price": number, "discountPercent": number or null,',
  ' "discountYen": number or null}], "notes": [string]}',
  'Rules:',
  '- One entry in "lines" per purchased item, in receipt order. "name" is the item name as printed.',
  '- "price" is the whole-yen amount printed for that item line (already multiplied by the quantity),',
  '  before any discount.',
  '- A discount line (値引, 割引, 引) right under an item belongs to that item: "discountYen" is the yen',
  '  amount taken off (a positive number) and "discountPercent" the percentage if printed. Never list it',
  '  as its own item.',
  '- "total" is the amount printed as 合計 (what was paid), not 小計, お預り or お釣り.',
  '- Put anything you could not place in "notes" in short Japanese, for example a discount on the whole',
  '  receipt, a coupon, points used, or a line you could not read. Leave "notes" empty otherwise.',
  '- Do not guess numbers you cannot read: leave that item out and add a note instead.',
].join('\n');

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Sổ chia tiền nhà')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- Hàm gọi từ giao diện ---------- */

function getData() {
  begin_();
  // Sổ mới tạo: tạo các trang trong khoá, để hai người cùng mở lần đầu không cùng tạo một trang.
  if (CORE_SHEETS.some((name) => !sheet_(name))) return withLock_(() => pack_(read_()));
  setup_();
  // Một lần chốt trước bị dừng giữa chừng, hoặc sheet còn cột kiểu cũ: xử lý xong rồi mới trả dữ liệu.
  // Cột "… dùng" không theo thứ tự tên: có thể chỉ do đọc đúng lúc ai đó đổi tên, nên đọc lại trong khoá.
  if (pending_() || needsMigration_() || staleHeaders_() || movedUse_() || personSheetsMissing_())
    return withLock_(() => pack_(read_()));
  // Đọc không khoá: nếu đúng lúc đó có người đang chốt, các trang có thể bị đọc ở hai thời điểm khác nhau.
  // Khi phiên bản đổi hoặc một lần chốt bắt đầu trong lúc đọc, đọc lại trong khoá cho chắc.
  const st = read_(true);
  // Đọc lại "Cài đặt" (1 lệnh) để biết có ai ghi trong lúc đọc không.
  dirty_();
  if (pending_() || readVersion_() !== st.version) return withLock_(() => pack_(read_()));
  return pack_(st);
}

// input.tax (tuỳ chọn): thuế % khi số tiền chưa gồm thuế. Thuế được bỏ phần lẻ, như một hoá đơn một món.
// input.off / input.offYen (tuỳ chọn): giảm giá (値引), xem discount_. Giảm trước, rồi mới tính thuế.
function addItem(input) {
  return withLock_(() => {
    const st = read_();
    const key = requestKey_(input);
    if (alreadySaved_(st, key, input.retry === true)) return pack_(read_());
    sameNames_(st, input.names);
    const it = discount_(cleanItem_(input), input.off, input.offYen, '');
    const tax = taxRate_(input && input.tax);
    const lines = tax ? receiptLines_([{ w: it.w, a: it.a, rate: tax, ex: it.ex }], {}) : [it];
    appendItems_(st, it.date, it.p, lines, key);
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

// Một hoá đơn nhiều món: ngày và người trả chung, mỗi món có số tiền trước thuế, giảm giá (tuỳ chọn, xem
// discount_), thuế % (0 = đã gồm thuế) và người dùng. Thuế tính một lần cho mỗi mức trên tổng các món của mức đó (bỏ phần lẻ, như hoá đơn ở Nhật), hoặc
// theo số in trên hoá đơn (input.taxes, ví dụ { "8": 115 }), rồi chia cho từng món để tổng khớp đúng hoá đơn.
function addReceipt(input) {
  return withLock_(() => {
    const st = read_();
    if (!input || typeof input !== 'object' || !Array.isArray(input.lines)) {
      throw new Error('Dữ liệu hoá đơn không hợp lệ.');
    }
    const key = requestKey_(input);
    if (alreadySaved_(st, key, input.retry === true)) return pack_(read_());
    sameNames_(st, input.names);
    if (input.lines.length < 1 || input.lines.length > MAX_RECEIPT_LINES) {
      throw new Error('Hoá đơn phải có từ 1 đến ' + MAX_RECEIPT_LINES + ' món.');
    }
    let head = null;
    const raw = input.lines.map((l, k) => {
      const it = discount_(
        cleanItem_({ w: l && l.w, a: l && l.a, ex: l && l.ex, p: input.p, date: input.date }, 'Món ' + (k + 1)),
        l.off,
        l.offYen,
        'Món ' + (k + 1) + ': ',
      );
      head = head || it;
      return { w: it.w, a: it.a, rate: taxRate_(l && l.tax), ex: it.ex };
    });
    appendItems_(st, head.date, head.p, receiptLines_(raw, input.taxes || {}), key);
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

// Đọc ảnh hoá đơn, trả về các món để điền vào form "Nhập cả hoá đơn". Không ghi gì vào sheet: người dùng kiểm
// tra, sửa rồi mới bấm lưu (addReceipt kiểm tra lại mọi thứ như khi gõ tay).
// image: { data: base64 không có tiền tố "data:", type: 'image/jpeg' | 'image/png' | 'image/webp' }.
function readReceipt(image) {
  // Web app mở cho mọi người có URL: đọc sheet trước, để chỉ người được chia sẻ sheet mới dùng được khoá Gemini.
  begin_();
  names_();
  if (
    !image ||
    typeof image !== 'object' ||
    PHOTO_TYPES.indexOf(image.type) < 0 ||
    typeof image.data !== 'string' ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
  ) {
    throw new Error('Ảnh không hợp lệ. Chọn ảnh JPEG, PNG hoặc WebP.');
  }
  if (image.data.length > MAX_PHOTO_BASE64) throw new Error('Ảnh quá lớn. Chọn ảnh khác hoặc chụp lại.');
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('GEMINI_API_KEY');
  if (!key) {
    throw new Error(
      'Chưa cài khoá Gemini. Chủ sheet thêm GEMINI_API_KEY vào Script Properties (xem README, mục đọc ảnh hoá đơn).',
    );
  }
  const model = props.getProperty('GEMINI_MODEL') || GEMINI_MODEL;
  if (!/^[a-z0-9][a-z0-9.-]{0,63}$/.test(model)) throw new Error('GEMINI_MODEL trong Script Properties không hợp lệ.');
  // Đếm lượt sau khi chắc chắn sẽ gọi Gemini: thử khi chưa cài khoá thì không mất lượt.
  const left = photoQuota_();
  const request = {
    method: 'post',
    contentType: 'application/json',
    // Khoá đi trong header, không đặt trong URL (URL có thể bị ghi vào log).
    headers: { 'x-goog-api-key': key },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ parts: [{ text: RECEIPT_PROMPT }, { inline_data: { mime_type: image.type, data: image.data } }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  };
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
  // Gemini không trả lời giống nhau mỗi lần: câu trả lời không dùng được thì hỏi lại một lần, trừ khi bị chặn.
  let why = 'format';
  for (let k = 1; k <= 2; k++) {
    const got = geminiReceipt_(askGemini_(url, request));
    if (got.receipt) return Object.assign(receiptFromGemini_(got.receipt), { left: left });
    why = got.why;
    // Ghi vào nhật ký (trang Lần thực thi trong trình soạn thảo) để biết vì sao. Không ghi ảnh, khoá hay chữ trên hoá đơn.
    console.log('Gemini: câu trả lời không dùng được (lần ' + k + '): ' + JSON.stringify(got.log));
    if (why === 'blocked') break;
  }
  throw new Error(GEMINI_UNUSABLE[why]);
}

// Đếm số lần đọc ảnh của người đang dùng trong bộ nhớ đệm của script, theo khoá tạm của người đó (không cần
// email hay quyền mới). Lưu thời điểm của từng lần, nên "trong 10 phút qua" luôn tính lùi từ lúc bấm. Vẫn chỉ là mức gần
// đúng: hai lần gọi cùng lúc có thể cùng lọt qua, và Google có thể xoá bộ nhớ đệm sớm.
// Trả về số lượt còn lại sau lần này, theo thứ tự của PHOTO_LIMITS.
function photoQuota_() {
  const cache = CacheService.getScriptCache();
  const key = 'photo:' + (Session.getTemporaryActiveUserKey() || 'anon');
  const now = Math.floor(Date.now() / 1000);
  const longest = Math.max(...PHOTO_LIMITS.map(([, secs]) => secs));
  const saved = safeJson_(cache.get(key));
  const times = (Array.isArray(saved) ? saved : []).filter((t) => t > now - longest);
  const left = PHOTO_LIMITS.map(([max, secs]) => {
    const recent = times.filter((t) => t > now - secs);
    if (recent.length >= max) {
      const wait = Math.ceil((recent[recent.length - max] + secs - now) / 60);
      throw new Error(
        'Bạn đã bấm đọc ảnh ' +
          max +
          ' lần (kể cả lần bị lỗi) trong ' +
          (secs >= 3600 ? secs / 3600 + ' giờ' : secs / 60 + ' phút') +
          ' qua. Thử lại sau khoảng ' +
          (wait > 90 ? Math.ceil(wait / 60) + ' giờ' : wait + ' phút') +
          ', hoặc nhập tay.',
      );
    }
    return max - recent.length - 1;
  });
  cache.put(key, JSON.stringify(times.concat([now])), longest);
  return left;
}

// Gửi yêu cầu tới Gemini và trả về phần thân đã đọc JSON (null nếu không phải JSON). Gemini quá tải (503) hay lỗi
// tạm (500, 504) thường hết sau vài giây: đợi rồi thử lại, tối đa 2 lần. Lỗi không bị tính phí, chỉ tính vào lượt
// miễn phí.
function askGemini_(url, request) {
  let res = UrlFetchApp.fetch(url, request);
  for (const wait of GEMINI_RETRY_WAITS_MS) {
    if ([500, 503, 504].indexOf(res.getResponseCode()) < 0) break;
    Utilities.sleep(wait);
    res = UrlFetchApp.fetch(url, request);
  }
  const code = res.getResponseCode();
  if (code === 429 && paidQuota_(res.getContentText())) {
    throw new Error(
      'Gemini báo hết lượt, nhưng không phải lượt của gói miễn phí: project của khoá này có vẻ đã gắn thanh toán, nên mỗi lần đọc ảnh có thể bị tính tiền. Kiểm tra Billing Tier ở AI Studio → Projects, và dùng khoá của một project ghi Free.',
    );
  }
  if (code === 429) {
    throw new Error(
      'Đã hết lượt đọc ảnh miễn phí của Gemini (giới hạn mỗi phút hoặc mỗi ngày). Thử lại sau hoặc nhập tay.',
    );
  }
  if (code === 402) {
    // Chỉ project đã gắn thanh toán (trả trước) mới gặp lỗi này: gói miễn phí không có số dư.
    throw new Error(
      'Gemini báo hết tiền trả trước (mã 402): project của khoá này đang ở gói trả phí. Hãy dùng khoá của một project chưa gắn thanh toán.',
    );
  }
  if (code === 400 || code === 401 || code === 403 || code === 404) {
    throw new Error(
      'Gemini từ chối yêu cầu (mã ' + code + '). Kiểm tra GEMINI_API_KEY và GEMINI_MODEL trong Script Properties.',
    );
  }
  if (code === 500 || code === 503 || code === 504) {
    throw new Error('Gemini đang quá tải (mã ' + code + '), đã thử 3 lần. Đợi vài phút rồi thử lại, hoặc nhập tay.');
  }
  if (code !== 200) throw new Error('Gemini đang lỗi (mã ' + code + '). Thử lại sau hoặc nhập tay.');
  return safeJson_(res.getContentText());
}

// Lỗi hết lượt (429) có phải của gói trả phí không: mọi giới hạn bị vượt đều không có chữ "FreeTier" trong mã, hoặc
// project đã chạm mức chi tối đa. Google không cho biết gói của khoá khi đọc thành công, nên đây là lúc duy nhất (cùng
// với lỗi 402) app nhận ra được; trang web luôn hiện lời nhắc kiểm tra. Không rõ thì coi là gói miễn phí.
function paidQuota_(text) {
  const e = (safeJson_(text) || {}).error || {};
  const ids = (Array.isArray(e.details) ? e.details : [])
    .flatMap((d) => (d && Array.isArray(d.violations) ? d.violations : []))
    .map((v) => String((v && v.quotaId) || ''))
    .filter(Boolean);
  return (ids.length > 0 && ids.every((id) => !/FreeTier/i.test(id))) || /spend(ing)? (cap|limit)/i.test(e.message);
}

// Lấy JSON hoá đơn từ câu trả lời của Gemini. Bỏ phần "suy nghĩ" của model (thought: true) và lấy từ dấu { đầu
// tiên tới dấu } cuối cùng, vì đôi khi model thêm chữ hay dấu ``` quanh JSON. Không dùng được thì trả về lý do:
// blocked (bị bộ lọc chặn), cut (bị cắt giữa chừng) hoặc format (sai dạng).
function geminiReceipt_(body) {
  const cand = body && Array.isArray(body.candidates) ? body.candidates[0] : null;
  const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
  const text = parts
    .filter((x) => x && typeof x.text === 'string' && !x.thought)
    .map((x) => x.text)
    .join('');
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  const r = a >= 0 && b > a ? safeJson_(text.slice(a, b + 1)) : null;
  if (r && typeof r === 'object' && Array.isArray(r.lines)) return { receipt: r };
  const short = (v) => (typeof v === 'string' ? v.slice(0, 40) : null);
  const block = short(body && body.promptFeedback && body.promptFeedback.blockReason);
  const finish = short(cand && cand.finishReason);
  const why =
    block || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/.test(finish || '')
      ? 'blocked'
      : finish === 'MAX_TOKENS'
        ? 'cut'
        : 'format';
  return { why, log: { why, finishReason: finish, blockReason: block, textLength: text.length } };
}

// Đổi câu trả lời của Gemini thành các món cho form. Không tin gì trong đó: số phải là số nguyên trong giới hạn,
// chữ bị cắt ngắn, món không dùng được thì bỏ và ghi lại trong cảnh báo.
function receiptFromGemini_(r) {
  const whole = (v, max) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  const warnings = [];
  const lines = [];
  r.lines.forEach((l, k) => {
    const name = l && typeof l.name === 'string' ? l.name.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    const price = l ? whole(l.price, MAX_RECEIPT_TOTAL) : null;
    if (!name || !price) {
      warnings.push('Bỏ qua dòng ' + (k + 1) + ' vì không đọc được tên hoặc giá.');
      return;
    }
    if (lines.length >= MAX_RECEIPT_LINES) {
      if (lines.length === MAX_RECEIPT_LINES)
        warnings.push('Hoá đơn dài hơn ' + MAX_RECEIPT_LINES + ' món: chỉ điền ' + MAX_RECEIPT_LINES + ' món đầu.');
      lines.push(null);
      return;
    }
    // Giảm 100% không lưu được (tiền giảm phải nhỏ hơn giá), nên bỏ ngay ở đây và báo.
    const pct = whole(l.discountPercent, 99);
    if (pct === null && whole(l.discountPercent, 100) === 100) {
      warnings.push('Dòng ' + (k + 1) + ' trên ảnh: giảm 100% không hợp lệ, đã bỏ phần giảm.');
    }
    let yen = whole(l.discountYen, price - 1);
    if (whole(l.discountYen, MAX_RECEIPT_TOTAL) !== null && yen === null) {
      warnings.push('Dòng ' + (k + 1) + ' trên ảnh: tiền giảm không nhỏ hơn giá, đã bỏ phần giảm.');
    }
    lines.push({
      w: name,
      a: String(price),
      off: pct ? String(pct) : '',
      offYen: yen ? String(yen) : '',
    });
  });
  // Thuế không lấy từ Gemini: mỗi siêu thị in khác nhau, nên người dùng đặt một mức cho cả hoá đơn trên trang
  // và sửa riêng từng món nếu cần.
  const notes = Array.isArray(r.notes)
    ? r.notes
        .filter((n) => typeof n === 'string' && n.trim())
        .slice(0, 10)
        // Ghi chú là chữ Gemini tự viết, có thể bị chữ in trên hoá đơn "dặn" viết sai: ghi rõ nguồn để người đọc
        // không coi đó là thông báo của app.
        .map((n) => 'Gemini ghi chú (chưa kiểm tra): ' + n.trim().slice(0, 200))
    : [];
  return {
    date: typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '',
    total: whole(r.total, 2 * MAX_RECEIPT_TOTAL),
    lines: lines.filter(Boolean),
    warnings: warnings.concat(notes),
  };
}

function deleteItem(id) {
  // ID rỗng khớp với mọi dòng gõ tay chưa có ID, nên phải từ chối trước khi tìm dòng để xoá.
  if (typeof id !== 'string' || !id.trim()) throw new Error('Thiếu ID của dòng cần xoá.');
  return withLock_(() => {
    const st = read_();
    // ID bị trùng (dòng bị chép rồi sửa): app không biết dòng nào là thật, nên không xoá dòng nào.
    if (st.items.filter((it) => it.id === String(id)).length > 1) {
      throw new Error(DUP_ID_MESSAGE);
    }
    const removed = deleteRowsById_([String(id)], true);
    // Không còn dòng nào: thường là vừa có người chốt sổ. Báo ra, vì lần chuyển ghi nhầm đã nằm trong lịch sử.
    if (!removed) {
      throw new Error(
        'Dòng này không còn trong kỳ hiện tại (có thể vừa có người chốt sổ). Nếu một lần chuyển đã bị ghi nhầm, hãy ghi một lần chuyển ngược lại ở kỳ này.',
      );
    }
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

// Ghi một lần chuyển tiền thật. Số tiền và cặp người có thể khác lệnh đang hiện (chuyển lệch số, chuyển nhầm
// người); phần còn thiếu được tính lại. expectedVersion và shown chặn trang cũ và lần bấm lặp lại.
function markPaid(expectedVersion, shown, input) {
  return withLock_(() => {
    const st = read_();
    if (st.version !== Number(expectedVersion)) {
      throw new Error('Dữ liệu vừa có người thay đổi (có thể ai đó vừa ghi lần chuyển này). Xem lại số mới.');
    }
    if (st.badRows.length) throw new Error(badRowsMessage_(st.badRows));
    const r = compute_(st);
    if (!r.ok) throw new Error('Còn dòng bị lỗi. Sửa hoặc xoá dòng đó trước khi ghi lần chuyển.');
    if (!sameNumbers_(shown, st.step, r)) {
      throw new Error('Số tiền vừa thay đổi trong sheet. Trang đã tải lại số mới, hãy xem lại.');
    }
    const pay = cleanPay_(input);
    if (itemsJson_(st.items).length > MAX_CELL_TEXT - 1000) {
      throw new Error('Sổ đã quá dài. Hoàn tác các lần ghi chuyển bị trùng hoặc nhầm rồi thử lại.');
    }
    const id = PAY_PREFIX + (pay.from + 1) + ':' + (pay.to + 1) + ':' + pay.amt + ':' + Utilities.getUuid();
    sheet_(SHEET_ITEMS).appendRow(
      [
        id,
        "'" + pay.date,
        txt_('Đã chuyển: ' + st.names[pay.from] + ' → ' + st.names[pay.to]),
        pay.from + 1,
        pay.amt,
      ].concat(st.names.map((_, i) => i === pay.to)),
    );
    dirty_();
    checkboxes_(sheet_(SHEET_ITEMS).getLastRow(), 1, st.names.length);
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

function saveSettings(input) {
  return withLock_(() => {
    const st = read_();
    const given = input && Array.isArray(input.names) ? input.names : [];
    // Đổi số người phải gửi rõ people, và chỉ khi trang đang thấy số liệu mới nhất: trang mở từ trước khi người khác
    // đổi số người mà bấm lưu tên thì bị từ chối, không đổi ngược số người lại.
    const people = input && input.people !== undefined ? Number(input.people) : st.names.length;
    if (!(Number.isInteger(people) && people >= MIN_PEOPLE && people <= MAX_PEOPLE)) {
      throw new Error('Số người phải từ ' + MIN_PEOPLE + ' đến ' + MAX_PEOPLE + '.');
    }
    const resized = people !== st.names.length;
    if (given.length !== people) throw new Error(STALE_PEOPLE);
    if (resized && !st.empty) {
      throw new Error('Chỉ đổi được số người khi sổ còn trống (chưa có khoản mua, lần chuyển hay lần chốt nào).');
    }
    if (resized && Number(input.version) !== st.version) {
      throw new Error('Sổ vừa có người thay đổi. Bấm Tải lại, xem lại số người và tên rồi lưu lại.');
    }
    const names = Array.from({ length: people }, (_, i) => cleanText_(given[i], MAX_NAME, 'Tên người ' + (i + 1)));
    // Trang web chỉ đổi tên; bước làm tròn sửa ở trang Cài đặt trong sheet (ô B4), không gửi thì giữ nguyên.
    const step = input && input.step !== undefined ? Number(input.step) : st.step;
    if (!STEPS.includes(step)) throw new Error('Bước làm tròn phải là 1, 10 hoặc 100 yên.');
    // Tiêu đề cột sẽ trùng tiêu đề kiểu cũ và bị đọc ngược.
    if (new Set(names.map((n) => n.toLowerCase())).size < names.length) {
      throw new Error('Tên ' + names.length + ' người phải khác nhau, để không nhầm người chuyển và người nhận.');
    }
    if (names.some((n) => n.indexOf(TEMP_USE) === 0))
      throw new Error('Tên không được bắt đầu bằng "' + TEMP_USE + '".');
    if (OLD_USE_HEADERS.every((h, i) => names[i] + ' dùng' === h)) {
      throw new Error('Bộ tên này trùng tiêu đề cột kiểu cũ. Hãy đặt tên khác.');
    }
    if (resized) {
      resize_(st, names, step);
      return pack_(read_());
    }
    // Tên xuất hiện khắp các trang chi tiêu, nên chỉ dựng lại khi tên thật sự đổi (mỗi lần chốt cũ là một nhóm dòng,
    // tốn một lệnh gọi Google cho mỗi nhóm). Trang bị mất thì withLock_ đã tạo lại.
    if (names.some((n, i) => n !== st.names[i])) {
      // Mỗi bước dừng giữa chừng đều được lần gọi sau làm nốt: trang chi tiêu đang mang tên tạm là trang thiếu và được
      // dựng lại; tiêu đề tạm được thay bằng tên trong "Cài đặt" (staleNames_).
      parkPersonSheets_(st.names, names);
      writeUseHeaders_(names.map((_, i) => TEMP_USE + (i + 1) + ') dùng'));
      writeNames_(names, step);
      writeUseHeaders_(useHeaders_(names));
      writePersonSheets_();
    } else {
      writeNames_(names, step);
      writeUseHeaders_(useHeaders_(names));
    }
    // Bảo vệ được đặt khi tạo trang; lưu cài đặt thì kiểm tra lại mọi trang, phòng khi ai đó đã gỡ bảo vệ.
    protectSheets_();
    setVersion_(st.version + 1);
    return pack_(read_());
  });
}

// shown: bước làm tròn, lệnh chuyển và phần lẻ mà hộp xác nhận đang hiện (bắt buộc). Sửa tay trong sheet
// (ví dụ ô B4) không đổi phiên bản dữ liệu, nên so cả các số này để không chốt khác số người bấm đã xem.
function settle(expectedVersion, shown) {
  return withLock_(() => {
    const st = read_();
    if (st.version !== Number(expectedVersion)) {
      throw new Error('Dữ liệu vừa có người thay đổi. Trang đã tải lại số mới, hãy xem lại rồi chốt lại.');
    }
    if (st.badRows.length) throw new Error(badRowsMessage_(st.badRows));
    const r = compute_(st);
    if (!r.ok) throw new Error('Còn khoản mua bị lỗi. Sửa hoặc xoá khoản đó trước khi chốt.');
    if (!st.items.length && !r.transfers.length) throw new Error('Chưa có gì để chốt.');
    if (!sameNumbers_(shown, st.step, r)) {
      throw new Error(
        'Số tiền vừa thay đổi trong sheet (ví dụ bước làm tròn). Trang đã tải lại số mới, hãy xem lại rồi chốt lại.',
      );
    }

    // Chỉ chốt khi mọi lần chuyển đã được ghi, nên lịch sử chỉ chứa tiền đã chuyển thật.
    if (r.transfers.length) {
      throw new Error(
        'Còn ' + r.transfers.length + ' lệnh chuyển chưa ghi "Đã chuyển". Ghi từng lần chuyển rồi mới chốt sổ.',
      );
    }
    const pays = st.items.filter((it) => it.pay);
    const txText = pays.length
      ? 'Đã chuyển: ' +
        pays
          .map((it) => {
            const t = payInfo_(it.id, st.names.length);
            return (
              st.names[t.from] + ' → ' + st.names[t.to] + ' ¥' + t.amt.toLocaleString('en-US') + ' (' + it.date + ')'
            );
          })
          .join('; ')
      : 'Không ai phải chuyển';
    const p = {
      id: Utilities.getUuid(),
      ids: st.items.map((it) => it.id),
      // Phần tiền của từng dòng lúc chốt, để lịch sử ghi đúng số đã tính kể cả khi ai đó sửa tay giữa chừng.
      m: st.items.map((it) => [it.p, it.a, it.ex.map((x) => (x ? 1 : 0)).join('')]),
      n: st.items.length - pays.length,
      when: Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm'),
      total: r.total,
      tx: txText,
      before: st.carry,
      carry: r.newCarry,
      version: st.version + 1,
    };
    const pendingText = JSON.stringify(p);
    if (itemsJson_(st.items).length > MAX_CELL_TEXT || pendingText.length > MAX_CELL_TEXT) {
      throw new Error('Sổ quá dài để lưu vào một dòng lịch sử. Hoàn tác các lần ghi chuyển bị trùng hoặc nhầm.');
    }
    // Ghi kế hoạch chốt vào một ô trước khi đổi bất cứ gì. Nếu Google dừng script giữa chừng,
    // lần gọi sau đọc ô này và làm nốt các bước còn lại, nên không bao giờ tính trùng hay mất khoản.
    // Kiểm tra cột G–H của "Lịch sử chốt" trước khi ghi kế hoạch: sai cấu trúc thì từ chối khi chưa đổi gì.
    historyRows_();
    sheet_(SHEET_SETTINGS).getRange(10, 2).setValue(txt_(pendingText));
    dirty_();
    finishSettle_(p);
    return pack_(read_());
  });
}

/* ---------- Tính toán (không đụng tới sheet) ---------- */

// Thuế %: bỏ trống hoặc 0 là đã gồm thuế. Chỉ nhận số nguyên 0–100.
function taxRate_(v) {
  const n = percent_(v);
  if (Number.isNaN(n)) throw new Error('Thuế phải là số nguyên từ 0 đến 100 (%).');
  return n;
}

// Phần trăm gửi từ trang: bỏ trống là 0; chỉ nhận số nguyên 0–100 (số hoặc chữ số), còn lại là NaN.
function percent_(v) {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*[0-9]{1,3}\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : NaN;
}

// Giảm giá (値引) của một món: off là phần trăm (số nguyên 0–100, bỏ trống = không giảm), offYen là số yên giảm.
// Không gửi offYen thì lấy giá × off%, bỏ phần lẻ. Hoá đơn làm tròn khác thì trang gửi số yên in trên hoá đơn:
// nhận mọi số từ 0 tới dưới giá món, vì mỗi cửa hàng tính một kiểu. Trả về món với giá sau giảm và tên có ghi chú.
function discount_(it, off, offYen, where) {
  const pct = percent_(off);
  if (Number.isNaN(pct)) throw new Error(where + 'Giảm giá phải là số nguyên từ 0 đến 100 (%).');
  let yen = Math.floor((it.a * pct) / 100);
  if (offYen !== undefined && offYen !== null && offYen !== '') {
    yen = amount_(typeof offYen === 'number' ? offYen : String(offYen));
    if (!Number.isInteger(yen) || yen < 0) throw new Error(where + 'Tiền giảm phải là số yên, ví dụ 60.');
  }
  if (!yen) return it;
  if (yen >= it.a) throw new Error(where + 'Tiền giảm phải nhỏ hơn giá món (¥' + it.a.toLocaleString('en-US') + ').');
  const note =
    ' (¥' + it.a.toLocaleString('en-US') + ' − ' + (pct ? pct + '%: ' : '') + '¥' + yen.toLocaleString('en-US') + ')';
  return { ...it, w: it.w + note, a: it.a - yen };
}

// Tính thuế cho các món của một hoá đơn. lines: [{ w, a (trước thuế), rate, ex }]; taxes: thuế in trên hoá
// đơn theo từng mức, nếu có. Trả về các món với a đã gồm thuế và tên có ghi chú. Mọi phép tính là số nguyên.
function receiptLines_(lines, taxes) {
  if (!taxes || typeof taxes !== 'object' || Array.isArray(taxes)) throw new Error('Thuế trên hoá đơn không hợp lệ.');
  const out = lines.map((l) => ({ w: l.w, a: l.a, ex: l.ex, tax: 0, rate: l.rate }));
  const rates = [];
  lines.forEach((l) => {
    if (l.rate && rates.indexOf(l.rate) < 0) rates.push(l.rate);
  });
  Object.keys(taxes).forEach((k) => {
    // Khoá phải viết đúng như số (ví dụ "8", không phải "08"), vì lúc tra dùng String(rate).
    if (String(Number(k)) !== k || rates.indexOf(Number(k)) < 0) {
      throw new Error('Có thuế ' + k + '% nhưng không có món nào chịu mức thuế đó.');
    }
  });
  rates.forEach((rate) => {
    const idx = [];
    lines.forEach((l, k) => {
      if (l.rate === rate) idx.push(k);
    });
    const sum = idx.reduce((t, k) => t + lines[k].a, 0);
    if (sum > MAX_RECEIPT_TOTAL) throw new Error('Số tiền trước thuế tối đa ¥10,000,000 cho mỗi mức thuế.');
    // Mặc định: tổng × thuế, bỏ phần lẻ. Số in trên hoá đơn được lệch tối đa 1 yên mỗi món (cách làm tròn khác).
    const auto = Math.floor((sum * rate) / 100);
    let total = auto;
    if (Object.prototype.hasOwnProperty.call(taxes, String(rate))) {
      total = amount_(String(taxes[rate]));
      if (!Number.isInteger(total) || Math.abs(total * 100 - sum * rate) > 100 * Math.max(1, idx.length)) {
        throw new Error(
          'Thuế ' +
            rate +
            '% trên hoá đơn phải gần ¥' +
            auto.toLocaleString('en-US') +
            ' (tổng ¥' +
            sum.toLocaleString('en-US') +
            ' × ' +
            rate +
            '%).',
        );
      }
    }
    // Chia theo tỉ lệ số tiền: mỗi món nhận phần nguyên, phần còn lại cho các món có phần lẻ lớn nhất
    // (bằng nhau thì món đứng trước), nên tổng thuế các món luôn đúng bằng thuế của hoá đơn.
    let left = total;
    idx.forEach((k) => {
      out[k].tax = Math.floor((lines[k].a * total) / sum);
      left -= out[k].tax;
    });
    idx
      .slice()
      .sort((x, y) => ((lines[y].a * total) % sum) - ((lines[x].a * total) % sum) || x - y)
      .slice(0, left)
      .forEach((k) => {
        out[k].tax++;
      });
  });
  return out.map((l) => {
    if (!l.rate) return { w: l.w, a: l.a, ex: l.ex };
    const note = ' (¥' + l.a.toLocaleString('en-US') + ' + ' + l.rate + '%: ¥' + l.tax.toLocaleString('en-US') + ')';
    return { w: l.w + note, a: l.a + l.tax, ex: l.ex };
  });
}

// Một yên bằng bao nhiêu đơn vị tính: số nhỏ nhất chia hết cho mọi số người có thể dùng chung một món, để phần của
// mỗi người luôn là số nguyên. Sổ tới 3 người dùng 1/6 yên, sổ 4–6 người dùng 1/60 yên.
function unit_(people) {
  if (!(Number.isInteger(people) && people >= 1 && people <= 6)) throw new Error('Số người phải từ 1 đến 6.');
  return people <= 3 ? 6 : 60;
}

// Ký hiệu đơn vị trong tiêu đề của sheet.
function unitText_(people) {
  return unit_(people) === 6 ? '⅙' : '1/60';
}

function sum_(a) {
  return a.reduce((x, y) => x + y, 0);
}

// Số người lấy từ số phần lẻ (mỗi người một số).
function compute_(st) {
  const people = st.carry.map((_, i) => i),
    U = unit_(people.length),
    zeros = () => people.map(() => 0);
  const paid = zeros(),
    owe = zeros(),
    detail = people.map(() => []),
    // Không có prototype: ID như "__proto__" hay "constructor" chỉ là một khoá bình thường.
    errors = Object.create(null);
  const sent = zeros(),
    got = zeros();
  let errorCount = 0;
  // ID trùng (ví dụ chép tay một dòng) sẽ bị tính hai lần: báo lỗi thay vì dùng.
  const seen = new Map();
  st.items.forEach((it) => {
    seen.set(it.id, (seen.get(it.id) || 0) + 1);
  });
  st.items.forEach((it) => {
    if (seen.get(it.id) > 1) {
      errors[it.id] = 'ID bị trùng (dòng bị chép?). Xoá dòng thừa trong sheet.';
      errorCount++;
      return;
    }
    if (it.pay) {
      const pe = payError_(it, people.length);
      if (pe) {
        errors[it.id] = pe;
        errorCount++;
        return;
      }
      const t = payInfo_(it.id, people.length);
      sent[t.from] += t.amt;
      got[t.to] += t.amt;
      return;
    }
    const n = it.ex.filter((x) => !x).length;
    const e = itemError_(it, n, people.length);
    if (e) {
      errors[it.id] = e;
      errorCount++;
      return;
    }
    paid[it.p] += it.a;
    const sh = (U * it.a) / n; // luôn là số nguyên, xem unit_
    people.forEach((i) => {
      if (!it.ex[i]) {
        owe[i] += sh;
        detail[i].push({ id: it.id, w: it.w, a: it.a, n: n, sh: sh });
      }
    });
  });
  const net = people.map((i) => st.carry[i] + U * (paid[i] + sent[i] - got[i]) - owe[i]);
  const S = U * st.step;
  const q = net.map((x) => Math.floor(x / S));
  const fr = net.map((x, i) => x - q[i] * S);
  const k = -sum_(q);
  people
    .slice()
    .sort((a, b) => fr[b] - fr[a] || a - b)
    .slice(0, k)
    .forEach((i) => {
      q[i]++;
    });
  const r = q.map((x) => x * st.step);
  const newCarry = net.map((x, i) => x - U * r[i]);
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
    sent: sent,
    got: got,
    net: net,
    r: r,
    newCarry: newCarry,
    transfers: transfers,
    detail: detail,
    errors: errors,
    ok: errorCount === 0 && !(st.badRows && st.badRows.length),
    total: sum_(paid),
  };
}

function isPay_(id) {
  return String(id).indexOf(PAY_PREFIX) === 0;
}

// Người (đánh số từ 0) và số tiền lấy từ ID của dòng chuyển tiền; null nếu ID sai dạng hoặc không có người đó.
function payInfo_(id, people) {
  const m = PAY_ID.exec(String(id));
  if (!m) return null;
  const t = { from: Number(m[1]) - 1, to: Number(m[2]) - 1, amt: Number(m[3]) };
  return t.from < people && t.to < people && t.from !== t.to && t.amt <= MAX_AMOUNT ? t : null;
}

function payError_(it, people) {
  const t = payInfo_(it.id, people);
  const bad = 'Dòng chuyển tiền bị sửa tay sai. Xoá dòng này rồi ghi lại lần chuyển.';
  if (!t) return bad;
  const receivers = it.ex.map((_, i) => i).filter((i) => !it.ex[i]);
  if (it.p !== t.from || it.a !== t.amt || receivers.length !== 1 || receivers[0] !== t.to) return bad;
  return '';
}

// n: số người dùng món này; people: số người trong sổ.
function itemError_(it, n, people) {
  if (!(Number.isInteger(it.p) && it.p >= 0 && it.p < people)) return 'Người trả không hợp lệ.';
  if (!(Number.isInteger(it.a) && it.a > 0 && it.a <= MAX_AMOUNT)) return 'Số tiền phải là số nguyên dương.';
  if (n === 0) return 'Phải có ít nhất 1 người dùng.';
  return '';
}

/* ---------- Đọc / ghi sheet ---------- */

// Mỗi lệnh gọi Google Sheets là một lần hỏi qua mạng. Trong một lần trang gọi server, bảng tính, ba trang chính
// và việc kiểm tra cấu trúc chỉ làm một lần. Mỗi hàm gọi từ trang bắt đầu bằng begin_(), nên lần gọi sau luôn đọc
// lại từ đầu. Trang "Chi tiêu - …" không giữ lại, vì app có thể đổi tên chúng.
const CORE_SHEETS = [SHEET_ITEMS, SHEET_SETTINGS, SHEET_HISTORY];
let call_ = null;
function begin_() {
  call_ = { ss: null, sheets: Object.create(null), setup: false, vals: Object.create(null), person: null };
  return call_;
}
function ss_() {
  const c = call_ || begin_();
  return c.ss || (c.ss = SpreadsheetApp.getActiveSpreadsheet());
}

function sheet_(name) {
  const c = call_ || begin_();
  if (c.sheets[name]) return c.sheets[name];
  const s = ss_().getSheetByName(name);
  if (s && CORE_SHEETS.indexOf(name) >= 0) c.sheets[name] = s;
  return s;
}

function setup_() {
  const c = call_ || begin_();
  if (c.setup) return;
  const ss = ss_();
  // Trang chưa có, hoặc trống hẳn vì lần tạo trước dừng trước khi ghi tiêu đề.
  const isNew = (name) => {
    const s = sheet_(name);
    return !s || (vals_(name).every((r) => r.every((v) => v === '')) && s.getLastRow() === 0);
  };
  const lost = (name) =>
    new Error(
      'Không thấy trang "' +
        name +
        '" (hoặc trang bị xoá hết nội dung) trong khi sổ đã có dữ liệu. Nếu vừa đổi tên trang, hãy đặt lại đúng tên; nếu đã xoá, lấy lại bằng Lịch sử phiên bản của Google Sheets.',
    );
  const make = (name, values) => {
    const s = sheet_(name) || newSheet_(ss, name);
    if (!s.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) protect_(s);
    s.getRange(1, 1, values.length, values[0].length).setValues(values);
    if (name !== SHEET_SETTINGS) s.setFrozenRows(1);
    dirty_();
  };
  // Sổ đã dùng (có khoản mua hay lần chốt, hoặc đã ghi ít nhất một lần) mà mất một trang chính (thường là bị đổi tên): đừng tạo trang mới,
  // vì sẽ mất phần lẻ, các khoản chưa chốt hoặc lịch sử.
  if (isNew(SHEET_SETTINGS)) {
    if ([SHEET_ITEMS, SHEET_HISTORY].some((name) => sheet_(name) && sheet_(name).getLastRow() > 1)) {
      throw lost(SHEET_SETTINGS);
    }
    make(SHEET_SETTINGS, settingsRows_(['Tôi', 'Bạn A', 'Bạn B'], 1, 0).slice(0, 10));
  } else {
    const settings = sheet_(SHEET_SETTINGS);
    if (checkSettingsLayout_(settings)[9] === '') {
      settings.getRange(10, 1).setValue(PENDING_LABEL);
      dirty_();
    }
  }
  const used = () => readVersion_() > 0;
  if (isNew(SHEET_ITEMS)) {
    const hist0 = sheet_(SHEET_HISTORY);
    if (used() || (hist0 && hist0.getLastRow() > 1)) throw lost(SHEET_ITEMS);
    make(SHEET_ITEMS, [ITEM_HEADERS.concat(useHeaders_(names_()))]);
  } else checkItemsLayout_(sheet_(SHEET_ITEMS));
  if (isNew(SHEET_HISTORY)) {
    if (used()) throw lost(SHEET_HISTORY);
    make(SHEET_HISTORY, [historyHeaders_(unitText_(peopleCount_()))]);
  } else checkHistoryLayout_(sheet_(SHEET_HISTORY));
  c.setup = true;
}

// Các dòng của trang "Cài đặt" khi sổ chưa có phần lẻ: 10 dòng đầu như mọi sổ, dòng 11–17 trống ở sổ 3 người.
// Người thứ 4–6 chưa có thì ô bên cạnh nhãn bỏ trống.
function settingsRows_(names, step, version) {
  const unit = unitText_(names.length);
  const name = (i) => (i < names.length ? txt_(names[i]) : '');
  const carry = (i) => (i < names.length ? 0 : '');
  const values = [name(0), name(1), name(2), step, 0, 0, 0, version];
  const extra = [names.length, name(3), name(4), name(5), carry(3), carry(4), carry(5)];
  return settingsLabels_(unit)
    .map((l, i) => [l, values[i]])
    .concat([
      [
        'Ghi chú',
        'Trang này do web app quản lý. Chỉ sửa tay ô B4 (1, 10 hoặc 100); không sửa phần lẻ, phiên bản hay lần chốt đang ghi.',
      ],
      [PENDING_LABEL, ''],
    ])
    .concat(extraLabels_(unit).map((l, i) => (names.length === DEFAULT_PEOPLE ? ['', ''] : [l, extra[i]])));
}

// Số người trong sổ, ở ô B11 của "Cài đặt". Không có dòng đó là sổ 3 người.
function peopleCount_() {
  const [label, n] = vals_(SHEET_SETTINGS)[10];
  if (label !== COUNT_LABEL) return DEFAULT_PEOPLE;
  if (Number.isInteger(n) && n >= MIN_PEOPLE && n <= MAX_PEOPLE) return n;
  throw new Error(
    'Số người (ô B11 trang Cài đặt) phải là số từ ' +
      MIN_PEOPLE +
      ' đến ' +
      MAX_PEOPLE +
      '. Lấy lại số cũ bằng Lịch sử phiên bản của Google Sheets.',
  );
}

// Ghi tên và bước làm tròn trong một lệnh, để không bao giờ chỉ có một phần số tên là mới. Sổ 4–6 người có tên ở hai
// chỗ (B1–B3, B12–B14), nên các ô ở giữa được ghi lại đúng giá trị vừa đọc trong khoá.
function writeNames_(names, step) {
  // Sổ 2 người: ô B3 bỏ trống.
  const rows = [0, 1, 2].map((i) => [i < names.length ? txt_(names[i]) : '']).concat([[step]]);
  if (names.length > 3) {
    const now = vals_(SHEET_SETTINGS).map((r) => [typeof r[1] === 'string' && r[1] !== '' ? txt_(r[1]) : r[1]]);
    rows.push(...now.slice(4, 11), ...names.slice(3).map((n) => [txt_(n)]));
  }
  sheet_(SHEET_SETTINGS).getRange(1, 2, rows.length, 1).setValues(rows);
  dirty_();
}

function writeUseHeaders_(heads) {
  sheet_(SHEET_ITEMS).getRange(1, 6, 1, heads.length).setValues([heads]);
  dirty_();
}

// Đổi số người của một sổ còn trống. Mọi thứ của trang "Cài đặt" ghi trong một lệnh; từ đó số người mới có hiệu lực.
// Nếu dừng sau lệnh đó, lần gọi sau thấy tiêu đề hai trang kia chưa khớp (staleHeaders_) hoặc thiếu trang chi tiêu
// và làm nốt. Trang chi tiêu của người bị bớt được để lại, vì app không tự xoá trang nào.
function resize_(st, names, step) {
  const s = sheet_(SHEET_SETTINGS);
  const old = st.names.length;
  // Ghi chú người dùng để ở chỗ sắp ghi: không ghi đè.
  const extra = vals_(SHEET_SETTINGS).slice(10);
  if (extra[0][0] !== COUNT_LABEL && extra.some((r) => r.some((v) => v !== ''))) {
    throw new Error('Dòng 11–17 (cột A–B) của trang "Cài đặt" đang có nội dung. Dời đi chỗ khác rồi đổi số người.');
  }
  const items = sheet_(SHEET_ITEMS);
  // Các cột trống bên phải có thể đã bị xoá: thêm lại cho đủ 6 cột "… dùng" và một cột trống sau chúng.
  const columns = 6 + MAX_PEOPLE - items.getMaxColumns();
  if (columns > 0) items.insertColumnsAfter(items.getMaxColumns(), columns);
  const cells = items.getRange('F1:L').getValues();
  if (cells.some((r) => r.slice(old, Math.max(old, names.length) + 1).some((v) => v !== '' && v !== false))) {
    throw new Error(
      'Các cột ngay sau cột "… dùng" của trang "Khoản mua" đang có nội dung. Dời đi chỗ khác rồi đổi số người.',
    );
  }
  const missing = SETTINGS_ROWS - s.getMaxRows();
  if (missing > 0) s.insertRowsAfter(s.getMaxRows(), missing);
  parkPersonSheets_(st.names, names);
  s.getRange(1, 1, SETTINGS_ROWS, 2).setValues(settingsRows_(names, step, st.version + 1));
  dirty_();
  fixHeaders_();
  writePersonSheets_();
  protectSheets_();
}

// Sổ chưa có dòng nào ở "Khoản mua" và "Lịch sử chốt". Xoá nội dung một dòng bằng phím Delete để lại FALSE ở các ô đánh
// dấu: dòng đó cũng là dòng trống.
function noRows_() {
  const blank = (rows) => rows.slice(1).every((r) => r.every((v) => v === '' || v === false));
  return blank(vals_(SHEET_ITEMS)) && (!sheet_(SHEET_HISTORY) || blank(vals_(SHEET_HISTORY)));
}

// Số cột "… dùng" liền nhau tính từ cột F.
function useColumns_(cells) {
  const k = cells.findIndex((h) => !/ dùng$/.test(String(h)));
  return k < 0 ? cells.length : k;
}

// Lần đổi số người trước dừng giữa chừng: "Cài đặt" đã có số người mới mà tiêu đề hai trang kia thì chưa. Chỉ sổ còn
// trống mới có thể như vậy; sổ đã có dữ liệu mà cột không khớp là cột bị chèn hoặc xoá, và báo lỗi.
function staleUse_() {
  const people = peopleCount_();
  const use = vals_(SHEET_ITEMS)[0].slice(5);
  const have = useColumns_(use);
  return have !== people && have >= MIN_PEOPLE && use.slice(have, people).every((v) => v === '') && noRows_();
}
function staleHistory_() {
  const head = vals_(SHEET_HISTORY)[0];
  const other = unitText_(peopleCount_() > 3 ? DEFAULT_PEOPLE : MAX_PEOPLE);
  return (
    historyHeaders_(other)
      .slice(0, 6)
      .every((h, i) => head[i] === h) && noRows_()
  );
}
// Lần đổi tên trước dừng giữa chừng: cột "… dùng" còn tiêu đề tạm (xem saveSettings).
function staleNames_() {
  return String(vals_(SHEET_ITEMS)[0][5]).indexOf(TEMP_USE) === 0;
}
function staleHeaders_() {
  return staleUse_() || staleHistory_() || staleNames_();
}
// Một cột "… dùng" mang tên của người khác: cột vừa bị di chuyển, hoặc tên trong "Cài đặt" bị đổi chỗ bằng tay. App chia
// tiền theo thứ tự cột, nên không đoán. Tiêu đề không trùng tên ai (tên sửa tay) thì vẫn dùng được.
function movedUse_() {
  const heads = names_().map((n) => n + ' dùng');
  const head = vals_(SHEET_ITEMS)[0]
    .slice(5, 5 + heads.length)
    .map(String);
  return !needsMigration_() && head.some((h, i) => h !== heads[i] && heads.indexOf(h) >= 0);
}
function fixHeaders_() {
  const names = names_();
  if (staleUse_()) {
    const s = sheet_(SHEET_ITEMS);
    const have = useColumns_(s.getRange(1, 6, 1, MAX_PEOPLE).getValues()[0]);
    const head = useHeaders_(names);
    while (head.length < have) head.push('');
    s.getRange(1, 6, 1, head.length).setValues([head]);
  } else if (staleNames_()) writeUseHeaders_(useHeaders_(names));
  if (staleHistory_()) {
    const head = historyHeaders_(unitText_(names.length));
    sheet_(SHEET_HISTORY).getRange(1, 1, 1, head.length).setValues([head]);
  }
  dirty_();
}

// Kiểm tra dòng tiêu đề của ba trang chính, trên dữ liệu read_ vừa đọc lại, để một cột hay dòng bị chèn tay trong
// lúc app đang chạy bị phát hiện trước khi app đọc hay ghi lệch.
function checkLayout_() {
  checkSettingsLayout_(sheet_(SHEET_SETTINGS));
  checkItemsLayout_(sheet_(SHEET_ITEMS));
  checkHistoryLayout_(sheet_(SHEET_HISTORY));
}

// Nhãn các dòng, gồm nhãn của lần chốt đang ghi và nhãn của người thứ 4–6 (nếu sổ có ghi số người).
function checkSettingsLayout_(s) {
  const labels = vals_(SHEET_SETTINGS).map((r) => r[0]);
  const unit = unitText_(peopleCount_());
  checkHeaders_(s, settingsLabels_(unit), labels);
  if (labels[10] === COUNT_LABEL) checkHeaders_(s, extraLabels_(unit), labels.slice(10));
  return labels;
}

function checkItemsLayout_(s) {
  const head = vals_(SHEET_ITEMS)[0];
  checkHeaders_(s, ITEM_HEADERS, head);
  // Từ cột F, mỗi người đúng một cột "… dùng". Chèn hay xoá một cột sẽ đẩy chúng lệch đi và chia tiền sai: báo lỗi.
  const people = peopleCount_();
  if (useColumns_(head.slice(5)) !== people && !staleUse_()) {
    throw new Error(
      'Cột F–' +
        column_(5 + people) +
        ' của trang "' +
        SHEET_ITEMS +
        '" phải là ' +
        people +
        ' cột "… dùng" của ' +
        people +
        ' người, và cột ' +
        column_(6 + people) +
        ' không được là cột "… dùng". Có thể vừa có cột bị chèn hoặc xoá: hãy hoàn tác (Ctrl+Z hoặc Lịch sử phiên bản).',
    );
  }
  return head;
}

// Cột A–F mỗi lần gọi; cột G khi đọc cả A–H (historyRows_).
function checkHistoryLayout_(s) {
  if (staleHistory_()) return;
  checkHeaders_(s, historyHeaders_(unitText_(peopleCount_())).slice(0, 6), vals_(SHEET_HISTORY)[0]);
}
// Cả cột A–H của "Lịch sử chốt" (chốt sổ, dựng lại trang chi tiêu). Sheet tạo trước khi có cột "Mã lần chốt" chỉ có
// 7 cột: thêm tiêu đề cột 8.
function historyRows_() {
  const s = sheet_(SHEET_HISTORY);
  const v = vals_(HISTORY_FULL);
  const head = historyHeaders_(unitText_(peopleCount_()));
  checkHeaders_(s, head.slice(0, 7), v[0]);
  if (v[0][7] === '') {
    s.getRange(1, 8).setValue(head[7]);
    dirty_();
  }
  return v.slice(1);
}

// Tạo trang và đặt bảo vệ ngay, trước khi ghi gì vào: lần gọi có dừng giữa chừng thì trang vẫn đã được bảo vệ.
function newSheet_(ss, name) {
  const s = ss.insertSheet(name);
  protect_(s);
  dirty_(true);
  return s;
}

function protect_(s) {
  s.protect().setDescription('App quản lý trang này. Hãy thêm, xoá và chốt sổ qua web app.').setWarningOnly(true);
}

// Trang trùng tên nhưng khác cấu trúc (ví dụ bảng tính cũ) thì báo lỗi, không đọc sai.
function checkHeaders_(sheet, expected, got) {
  if (expected.some((h, i) => String(got[i]) !== h)) {
    throw new Error(
      'Trang "' +
        sheet.getName() +
        '" không đúng cấu trúc của app (dòng tiêu đề khác). Hãy dùng một Google Sheet mới, hoặc đổi tên trang đó.',
    );
  }
}

function read_(reuse) {
  // Lần đọc đầu trong một lần gọi chạy setup_ (đọc mỗi trang một lần). Các lần sau đọc lại cả ba trang (3 lệnh) rồi
  // kiểm tra lại tiêu đề, như khi mỗi lần đọc còn chạy cả setup_; reuse chỉ dùng khi không ghi gì sau đó (getData).
  if (!(call_ || begin_()).setup) setup_();
  else if (!reuse) {
    dirty_();
    checkLayout_();
  }
  const sv = vals_(SHEET_SETTINGS).map((r) => r[1]);
  const names = cleanNames_(sv);
  if (movedUse_()) {
    throw new Error(
      'Thứ tự các cột "… dùng" ở trang "' +
        SHEET_ITEMS +
        '" không khớp thứ tự tên ở trang "' +
        SHEET_SETTINGS +
        '". Nếu vừa di chuyển cột hoặc đổi chỗ tên trong sheet, hãy hoàn tác (Ctrl+Z hoặc Lịch sử phiên bản). Đổi tên thì làm trên trang web.',
    );
  }
  const step = Number(sv[3]);
  // Phần lẻ của người 1–3 ở B5–B7, người 4–6 ở B15–B17.
  const carry = names.map((_, i) => sv[i < 3 ? 4 + i : 11 + i]).map((v) => (typeof v === 'number' ? v : NaN));
  const version = Number(sv[7]) || 0;
  if (!STEPS.includes(step)) throw new Error('Ô "Chuyển tiền tròn đến" ở trang Cài đặt phải là 1, 10 hoặc 100.');
  // App luôn ghi đủ tên và phần lẻ của mọi người: người thứ 4 trở đi mà còn thiếu cả hai là do số ở B11 bị sửa tay.
  if (names.some((_, i) => i > 2 && sv[8 + i] === '' && sv[11 + i] === '')) {
    throw new Error(
      'Số người ở ô B11 trang Cài đặt nhiều hơn số người có tên trong trang đó. Sửa lại số cũ bằng Lịch sử phiên bản của Google Sheets, rồi đổi số người trên trang web.',
    );
  }
  // Phần lẻ luôn nhỏ hơn một bước làm tròn lớn nhất (¥100); số lớn hơn là bị sửa tay.
  if (!validCarry_(carry, names.length)) {
    throw new Error(
      'Phần lẻ (B5–B7' +
        (names.length > 3 ? ', B15–B' + (11 + names.length) : '') +
        ') ở trang Cài đặt không hợp lệ: phải là ' +
        names.length +
        ' số nguyên nhỏ hơn ' +
        unit_(names.length) * 100 +
        ' (¥100), tổng bằng 0. Lấy lại số đúng ở cột "Phần lẻ sau" của dòng cuối trang Lịch sử chốt.',
    );
  }
  const all = rows_(SHEET_ITEMS, 5 + names.length);
  // Dòng gõ tay không có ID thì app không xoá được khi chốt: báo ra thay vì lặng lẽ bỏ qua.
  const badRows = [];
  all.forEach((r, i) => {
    if (r[0] === '' && r.slice(1, 5).some((v) => v !== '')) badRows.push(i + 2);
  });
  // Cột "… dùng" là "có dùng"; sheet chưa đổi kiểu thì vẫn là "không dùng".
  const old = needsMigration_();
  const items = all
    .filter((r) => r[0] !== '')
    .map((r) => ({
      id: String(r[0]),
      date: String(r[1]),
      w: String(r[2]),
      // Chỉ nhận ô kiểu số: ô TRUE, ngày tháng hay chữ sửa tay thành lỗi trên dòng đó thay vì bị đổi thành số.
      p: typeof r[3] === 'number' ? r[3] - 1 : NaN,
      a: typeof r[4] === 'number' ? r[4] : NaN,
      ex: names.map((_, i) => (old ? r[5 + i] === true : r[5 + i] !== true)),
      pay: isPay_(r[0]),
    }));
  // Bỏ dòng trống, để số lần chốt và 3 lần gần nhất không tính dòng ai đó xoá nội dung bằng tay.
  const allHistory = rows_(SHEET_HISTORY, 6).filter((r) => r[0] !== '');
  // Trang web chỉ hiện 3 lần chốt gần nhất (mới nhất trước); các lần cũ hơn xem trong sheet.
  const history = allHistory
    .slice(-3)
    .reverse()
    .map((r) => {
      // Sheet này ai có quyền sửa cũng sửa tay được: số không hợp lệ thành null, trang hiện "?" thay vì chữ rác.
      const count = (x) => (Number.isInteger(x) && x >= 0 ? x : null);
      const carry = safeJson_(r[5]);
      return {
        d: String(r[0]),
        n: count(r[1]),
        total: count(r[2]),
        tx: String(r[3]),
        carry: validCarry_(carry, names.length) ? carry : null,
      };
    });
  return {
    names: names,
    step: step,
    carry: carry,
    version: version,
    items: items,
    history: history,
    historyCount: allHistory.length,
    badRows: badRows,
    // Còn trống thì đổi được số người.
    empty: noRows_() && carry.every((c) => c === 0),
  };
}

function rows_(name, cols) {
  if (name === SHEET_HISTORY && cols > 6) return historyRows_().map((r) => r.slice(0, cols));
  return vals_(name)
    .slice(1)
    .map((r) => r.slice(0, cols));
}

// Mỗi lệnh gọi Google Sheets là một lượt đi về mạng (khoảng 0,1 giây), nên mỗi lần gọi chỉ đọc mỗi trang chính một
// lần: "Cài đặt" A1:B17, cả trang "Khoản mua" và cả trang "Lịch sử chốt". Mọi chỗ ghi vào sheet đều gọi dirty_()
// ngay sau đó, để lần đọc sau lấy dữ liệu mới.
// Số cột cố định, để một ô ghi chú ở xa bên phải không làm mỗi lần đọc rộng ra. "Lịch sử chốt" bình thường chỉ đọc
// A–F; cột G (danh sách món của mỗi lần chốt, tới 49.000 ký tự một ô) và H chỉ đọc khi chốt sổ hay dựng lại trang
// chi tiêu (HISTORY_FULL), để lượng đọc mỗi lần không tăng theo số lần chốt.
const HISTORY_FULL = SHEET_HISTORY + ' A–H';
const VALUE_RANGE = { [SHEET_HISTORY]: 'A1:F', [HISTORY_FULL]: 'A1:H' };
// Chữ của cột thứ n (từ 1).
function column_(n) {
  return String.fromCharCode(64 + n);
}
// "Khoản mua": đọc thêm một cột sau các cột "… dùng", để phát hiện cột bị chèn. Ai đó có thể đã xoá các cột trống bên
// phải: khi đó cột này không có trong lưới, và được coi là trống.
function itemCells_() {
  const s = sheet_(SHEET_ITEMS);
  const width = 6 + peopleCount_();
  try {
    return s.getRange('A1:' + column_(width)).getValues();
  } catch (e) {
    const have = s.getMaxColumns();
    if (have >= width) throw e;
    const rows = s.getRange(1, 1, s.getMaxRows(), have).getValues();
    return rows.map((r) => r.concat(Array(width - have).fill('')));
  }
}

function vals_(key) {
  const c = call_ || begin_();
  if (c.vals[key]) return c.vals[key];
  if (key === SHEET_SETTINGS) {
    // Đọc tới cuối lưới: trang này có thể đã bị xoá bớt dòng trống, còn chưa tới 17 dòng.
    const rows = sheet_(key).getRange('A1:B').getValues().slice(0, SETTINGS_ROWS);
    while (rows.length < SETTINGS_ROWS) rows.push(['', '']);
    return (c.vals[key] = rows);
  }
  const v =
    key === SHEET_ITEMS
      ? itemCells_()
      : sheet_(key === HISTORY_FULL ? SHEET_HISTORY : key)
          .getRange(VALUE_RANGE[key])
          .getValues();
  // Đọc tới cuối lưới: bỏ các dòng trống ở cuối (giữ ít nhất dòng tiêu đề), như getLastRow.
  let n = v.length;
  while (n > 1 && v[n - 1].every((x) => x === '')) n--;
  return (c.vals[key] = v.slice(0, n));
}
// people: các trang chi tiêu cũng vừa đổi (tạo, đổi tên, dựng lại), nên phải xem lại chúng.
function dirty_(people) {
  const c = call_ || begin_();
  c.vals = Object.create(null);
  if (people) c.person = null;
}

// Mã của một lần bấm lưu, do trang tạo và gửi lại y nguyên khi bấm lưu lại cùng nội dung. Trang cũ không gửi mã.
function requestKey_(input) {
  if (!input || input.key === undefined) return '';
  if (typeof input.key !== 'string' || !/^[0-9a-f]{32}$/.test(input.key)) throw new Error('Mã lần lưu không hợp lệ.');
  return input.key;
}

// Lần bấm trước đã ghi được các dòng nhưng trang chỉ nhận lỗi (mất mạng, Google quá giờ): không ghi thêm lần nữa.
// Vẫn tăng phiên bản, vì lần trước có thể đã dừng trước bước đó.
// retry: trang đang gửi lại mã của lần trước. Chỉ khi đó mới tìm trong lịch sử, vì phải đọc cả cột G.
function alreadySaved_(st, key, retry) {
  if (!key) return false;
  // Có thể vừa bị người khác chốt mất: khi đó mã nằm trong cột JSON của lịch sử.
  const settled = () => retry && rows_(SHEET_HISTORY, 7).some((r) => String(r[6]).indexOf(key) >= 0);
  if (!st.items.some((it) => it.id.indexOf(key) === 0) && !settled()) return false;
  setVersion_(st.version + 1);
  return true;
}

// Trang gửi người trả và người dùng theo số thứ tự, kèm các tên đang hiện (names). Tên trong sổ đã đổi sau khi trang tải
// thì số đó có thể là người khác: từ chối thay vì ghi nhầm người. Không gửi names thì bỏ qua.
function sameNames_(st, names) {
  if (names === undefined) return;
  if (Array.isArray(names) && names.length !== st.names.length) throw new Error(STALE_PEOPLE);
  if (!Array.isArray(names) || st.names.some((n, i) => n !== names[i])) {
    throw new Error('Tên người trong sổ vừa thay đổi. Xem lại ai trả và ai dùng rồi bấm lưu lại.');
  }
}

// Ghi các món vào cuối "Khoản mua", cùng ngày và người trả. key: mã của lần bấm lưu, dùng làm ID các dòng.
function appendItems_(st, date, p, lines, key) {
  // Mỗi món thêm chừng 200 ký tự JSON; một món thì giữ đúng giới hạn cũ.
  if (itemsJson_(st.items).length + 200 * (lines.length - 1) > MAX_ITEMS_TEXT) {
    throw new Error(
      'Sổ đã quá dài để lưu vào một dòng lịch sử. Ghi các lần chuyển tiền và chốt sổ trước khi thêm khoản mới.',
    );
  }
  const s = sheet_(SHEET_ITEMS);
  lines.forEach((l) => {
    const e = itemError_({ p: p, a: l.a }, l.ex.filter((x) => !x).length, st.names.length);
    if (e) throw new Error(e);
  });
  // Ghi mọi món bằng một lệnh: nếu Google lỗi ở lệnh này thì không món nào được ghi. Lỗi ở các lệnh sau thì các món đã
  // được ghi, và lần bấm lưu lại nhận ra chúng nhờ key.
  const id = (k) => (key ? txt_(lines.length > 1 ? key + '-' + (k + 1) : key) : Utilities.getUuid());
  const values = lines.map((l, k) => [id(k), "'" + date, txt_(l.w), p + 1, l.a].concat(l.ex.map((x) => !x)));
  const row = s.getLastRow() + 1;
  const missing = row + values.length - 1 - s.getMaxRows();
  if (missing > 0) s.insertRowsAfter(s.getMaxRows(), missing);
  s.getRange(row, 1, values.length, values[0].length).setValues(values);
  dirty_();
  checkboxes_(row, values.length, st.names.length);
}

// Xoá mọi dòng có ID trong ids. Ai đó có thể chèn hoặc xoá dòng ngay trong sheet lúc đang xoá: kiểm tra lại ID
// của từng dòng ngay trước khi xoá, lệch thì đọc lại cột ID và làm lại, để không xoá nhầm hay bỏ sót dòng nào.
// single: xoá đúng một dòng. Nếu lúc xoá ID nằm ở nhiều dòng (vừa có người chép dòng), không xoá dòng nào.
function deleteRowsById_(ids, single) {
  const s = sheet_(SHEET_ITEMS);
  const set = new Set(ids);
  let removed = 0;
  for (let pass = 0; pass < 5; pass++) {
    if (single && removed) return removed;
    const hits = [];
    // Đọc lại cả trang (1 lệnh) thay vì dùng dữ liệu đã đọc: dòng bị chép hay chèn trong lúc đó cũng được thấy.
    dirty_();
    rows_(SHEET_ITEMS, 1).forEach((r, i) => {
      if (set.has(String(r[0]))) hits.push(i + 2);
    });
    if (!hits.length) return removed;
    if (single && hits.length > 1) throw new Error(DUP_ID_MESSAGE);
    keepSpareRows_(s, hits.length);
    // Các dòng liền nhau xoá bằng một lệnh (thường là cả sổ), từ dưới lên để số dòng phía trên không đổi.
    const blocks = [];
    hits.forEach((row) => {
      const last = blocks[blocks.length - 1];
      if (last && last.start + last.n === row) last.n++;
      else blocks.push({ start: row, n: 1 });
    });
    let shifted = false;
    for (let k = blocks.length - 1; k >= 0 && !shifted; k--) {
      const b = blocks[k];
      // Đọc lại ID ngay trước khi xoá: có người chèn hay xoá dòng trong sheet thì dò lại từ đầu.
      const ids = s.getRange(b.start, 1, b.n, 1).getValues();
      if (ids.every((r) => set.has(String(r[0])))) {
        s.deleteRows(b.start, b.n);
        dirty_();
        removed += b.n;
      } else {
        shifted = true;
      }
    }
  }
  throw new Error('Trang "Khoản mua" đang bị chèn hoặc xoá dòng trong lúc app ghi. Đợi một chút rồi thử lại.');
}

// Mỗi lần xoá, lưới của sheet mất hẳn một dòng. Sheets không cho xoá dòng không đóng băng cuối cùng,
// nên sau rất nhiều lần xoá, một lần chốt có thể lỗi mãi ở bước xoá. Thêm dòng trống ở cuối trước khi sắp hết.
const SPARE_ROWS = 100;
function keepSpareRows_(s, toDelete) {
  const max = s.getMaxRows();
  if (max - toDelete >= s.getFrozenRows() + SPARE_ROWS) return;
  const add = toDelete + SPARE_ROWS;
  s.insertRowsAfter(max, add);
  // Dòng mới chép định dạng của dòng trên; bỏ ô đánh dấu (nếu có) để dòng trống thật sự trống.
  s.getRange(max + 1, 1, add, s.getMaxColumns()).clearDataValidations();
  dirty_();
}

function names_() {
  return cleanNames_(vals_(SHEET_SETTINGS).map((r) => r[1]));
}

// Dòng ghi tên người i ở trang Cài đặt: người 1–3 ở dòng 1–3, người 4–6 ở dòng 12–14.
function nameRow_(i) {
  return i < 3 ? i + 1 : i + 9;
}

// Tên mọi người từ trang Cài đặt. Ô trống thì dùng "Người N". Tên gõ tay dài quá thì báo lỗi rõ ràng, thay vì để
// việc tạo trang "Chi tiêu - <tên>" lỗi mãi ở mọi lần mở app.
function cleanNames_(cells) {
  const names = Array.from({ length: peopleCount_() }, (_, i) => {
    const n = String(cells[nameRow_(i) - 1] || 'Người ' + (i + 1));
    if (n.length > MAX_NAME) {
      throw new Error(
        'Tên người ' +
          (i + 1) +
          ' (ô B' +
          nameRow_(i) +
          ' trang Cài đặt) dài quá ' +
          MAX_NAME +
          ' ký tự. Sửa ô đó trong sheet cho ngắn lại.',
      );
    }
    return n;
  });
  return names;
}

function useHeaders_(names) {
  return names.map((n) => txt_(n + ' dùng'));
}

// Ô đánh dấu chỉ cho các dòng có dữ liệu: đặt cho cả cột sẽ điền FALSE xuống tận cuối sheet.
function checkboxes_(row, count, people) {
  if (count < 1) return;
  sheet_(SHEET_ITEMS)
    .getRange(row, 6, count, people)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
}

function needsMigration_() {
  const h = vals_(SHEET_ITEMS)[0].slice(5, 8);
  return peopleCount_() === DEFAULT_PEOPLE && OLD_USE_HEADERS.every((x, i) => h[i] === x);
}

// Đổi cột F–H từ "không dùng" sang "dùng". Tiêu đề và giá trị đã đảo được ghi trong một lệnh,
// nên dừng giữa chừng không thể để lại giá trị đã đảo dưới tiêu đề cũ (lần sau sẽ đảo thêm lần nữa).
// Ô đánh dấu được gắn trước: lỗi ở bước đó thì chưa có gì thay đổi. Dòng trống để nguyên; chữ trong dòng trống
// được ghi lại dưới dạng văn bản, để chữ như "=..." không thành công thức.
function migrateUseColumns_() {
  const rows = rows_(SHEET_ITEMS, 8);
  checkboxes_(2, rows.length, DEFAULT_PEOPLE);
  const keep = (v) => (typeof v === 'string' && v !== '' ? txt_(v) : v);
  const flipped = rows.map((r) =>
    r.slice(0, 5).some((v) => v !== '')
      ? [r[5] !== true, r[6] !== true, r[7] !== true]
      : [keep(r[5]), keep(r[6]), keep(r[7])],
  );
  sheet_(SHEET_ITEMS)
    .getRange(1, 6, rows.length + 1, 3)
    .setValues([useHeaders_(names_())].concat(flipped));
  dirty_();
}

function sameNumbers_(shown, step, r) {
  const key = (s, transfers, carry) =>
    JSON.stringify([Number(s), (transfers || []).map((t) => [t.from, t.to, t.amt]), carry]);
  return !!shown && key(shown.step, shown.transfers, shown.newCarry) === key(step, r.transfers, r.newCarry);
}

function setVersion_(v) {
  sheet_(SHEET_SETTINGS).getRange(8, 2).setValue(v);
  dirty_();
}

function badRowsMessage_(rows) {
  return (
    'Trang "Khoản mua" có dòng thiếu ID (dòng ' +
    rows.join(', ') +
    '). Xoá các dòng đó trong sheet rồi thêm lại qua app.'
  );
}

function readVersion_() {
  return Number(vals_(SHEET_SETTINGS)[7][1]) || 0;
}

function pending_() {
  const v = vals_(SHEET_SETTINGS)[9][1];
  if (v === '' || v == null) return null;
  const p = safeJson_(v);
  if (!validPlan_(p, peopleCount_())) throw planBroken_();
  return p;
}

function planBroken_() {
  return new Error(
    'Ô "' +
      PENDING_LABEL +
      '" ở trang Cài đặt bị hỏng. Đừng xoá ngay: khôi phục ô đó bằng Lịch sử phiên bản của Google Sheets (Tệp → Lịch sử phiên bản) để app làm nốt lần chốt.',
  );
}

// Kế hoạch chốt đúng như settle tạo ra. Ô này nằm trong sheet nên ai có quyền sửa cũng dán được nội dung
// khác: kiểm tra đủ mọi trường, để không ghi công thức hay xoá dòng theo một kế hoạch bị sửa.
function validPlan_(p, people) {
  const str = (x) => typeof x === 'string';
  const count = (x) => Number.isInteger(x) && x >= 0;
  const carry = (c) => validCarry_(c, people);
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  if (!str(p.id) || !p.id || !str(p.when) || !str(p.tx)) return false;
  // ID rỗng sẽ xoá mọi dòng chưa có ID (dòng gõ tay), mà lịch sử không ghi lại.
  if (!Array.isArray(p.ids) || !p.ids.every((x) => str(x) && x !== '')) return false;
  if (!carry(p.carry) || (p.before !== undefined && !carry(p.before))) return false;
  if (!count(p.total) || !count(p.version) || (p.n !== undefined && !count(p.n))) return false;
  // m (có từ khi lịch sử ghi số tiền lúc chốt): mỗi dòng [người trả (từ 0), số tiền, cờ "không dùng" của từng người,
  // ví dụ "010"].
  if (p.m === undefined) return true;
  return (
    Array.isArray(p.m) &&
    p.m.length === p.ids.length &&
    p.m.every(
      (m) =>
        Array.isArray(m) &&
        m.length === 3 &&
        Number.isInteger(m[0]) &&
        m[0] >= 0 &&
        m[0] < people &&
        Number.isInteger(m[1]) &&
        m[1] > 0 &&
        m[1] <= MAX_AMOUNT &&
        str(m[2]) &&
        m[2].length === people &&
        /^[01]+$/.test(m[2]),
    )
  );
}

// Mỗi người một phần lẻ, luôn nhỏ hơn một bước làm tròn lớn nhất (¥100) và tổng bằng 0.
function validCarry_(c, people) {
  return (
    Array.isArray(c) &&
    c.length === people &&
    c.every((x) => Number.isInteger(x) && Math.abs(x) < unit_(people) * 100) &&
    sum_(c) === 0
  );
}

// Làm các bước của một lần chốt. Chạy lại nhiều lần vẫn cho cùng kết quả.
function finishSettle_(p) {
  const hs = sheet_(SHEET_HISTORY);
  // Kế hoạch đúng dạng vẫn có thể do ai đó dán tay. Chỉ làm theo khi nó khớp với dữ liệu: phiên bản là phiên bản
  // hiện tại + 1 (chưa ghi tới bước đổi phiên bản) hoặc bằng phiên bản hiện tại (đã ghi, dừng trước khi xoá ô).
  const version = readVersion_();
  if (version !== p.version && version !== p.version - 1) throw planBroken_();
  // Tìm mã lần chốt trong cả cột H (không chỉ dòng cuối), phòng khi trang lịch sử bị sắp xếp hay thêm dòng.
  const done = rows_(SHEET_HISTORY, 8).find((r) => String(r[7]) === p.id);
  if (done) {
    // Dòng lịch sử đã có, tức là đang làm nốt: chỉ xoá các khoản ghi trong dòng đó và chỉ đặt phần lẻ ghi ở đó,
    // để mọi thay đổi do kế hoạch gây ra đều có trong lịch sử. Chỉ xét các dòng còn trong sheet: dòng ai đó xoá tay
    // trước khi ghi lịch sử thì không có trong lịch sử, và cũng không còn gì để xoá.
    const saved = safeJson_(done[6]);
    const ids = new Set(Array.isArray(saved) ? saved.map((it) => it && String(it.id)) : []);
    const present = new Set(rows_(SHEET_ITEMS, 1).map((r) => String(r[0])));
    const extra = p.ids.filter((id) => present.has(id) && !ids.has(id));
    if (extra.length || String(done[5]) !== JSON.stringify(p.carry)) throw planBroken_();
  } else {
    const ids = new Set(p.ids);
    const money = new Map((p.m || []).map((m, i) => [p.ids[i], m]));
    const items = read_()
      .items.filter((it) => ids.has(it.id))
      .map((it) => {
        const m = money.get(it.id);
        return m ? { ...it, p: m[0], a: m[1], ex: m[2].split('').map((x) => x === '1') } : it;
      });
    hs.appendRow([
      "'" + p.when,
      p.n !== undefined ? p.n : items.length,
      p.total,
      txt_(p.tx),
      JSON.stringify(p.before),
      JSON.stringify(p.carry),
      itemsJson_(items),
      txt_(p.id),
    ]);
    dirty_();
  }
  deleteRowsById_(p.ids);
  // Phần lẻ của người 4–6 (dòng 15–17) ghi trước; phần lẻ của người 1–3 (dòng 5–7) và phiên bản (dòng 8) ghi cùng một
  // lần. Dừng giữa hai lệnh cũng không sao: kế hoạch vẫn còn, và lần sau ghi lại cả hai trước khi đọc phần lẻ.
  const ss = sheet_(SHEET_SETTINGS);
  if (p.carry.length > 3) ss.getRange(15, 2, p.carry.length - 3, 1).setValues(p.carry.slice(3).map((v) => [v]));
  ss.getRange(5, 2, 4, 1).setValues([0, 1, 2].map((i) => [p.carry[i] || 0]).concat([[p.version]]));
  dirty_();
  // Chạy lại bao nhiêu lần cũng vậy (khối đã có thì bỏ qua); làm trước khi xoá kế hoạch để lần dừng giữa chừng
  // cũng được làm nốt.
  writePersonSheets_(p.id);
  sheet_(SHEET_SETTINGS).getRange(10, 2).setValue('');
  dirty_();
}

// Sheet chỉ để xem lại: đặt bảo vệ kiểu cảnh báo cho mọi trang của app, để ai sửa tay cũng được hỏi lại trước.
// Không khoá hẳn được, vì app chạy với quyền của người đang dùng nên ai dùng app cũng phải có quyền sửa.
// Trang đã có bảo vệ (của app hay do chủ sheet tự đặt) thì giữ nguyên.
function protectSheets_() {
  const ss = ss_();
  [SHEET_ITEMS, SHEET_SETTINGS, SHEET_HISTORY].concat(names_().map(personSheetName_)).forEach((name) => {
    const s = ss.getSheetByName(name);
    if (!s || s.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
    protect_(s);
  });
}

/* ---------- Trang chi tiêu từng người ---------- */

function personSheetName_(name) {
  return PERSON_PREFIX + name;
}

// Trang chưa có, hoặc trống hẳn vì lần ghi trước dừng giữa chừng (sau clear()), thì cần ghi lại.
function personSheetsMissing_() {
  return names_().some((n) => personSheet_(personSheetName_(n)).missing);
}

// Trang của app có dấu ở ô A1, hoặc trống hẳn (vừa tạo, hay lần ghi trước dừng sau clear()). Trang trùng tên
// có nội dung mà không có dấu là trang người dùng tự tạo, kể cả khi ô A1 trống: bỏ qua, không xoá hay ghi đè.
// Không báo lỗi, vì lỗi ở đây sẽ chặn cả lần chốt sổ; trang web hiện cảnh báo (xem foreignPersonSheets_).
function isOwnPersonSheet_(sheet) {
  return sheet.getLastRow() === 0 || String(sheet.getRange(1, 1).getValue()).indexOf(PERSON_MARK) === 0;
}

// Tên các trang "Chi tiêu - <tên>" do người dùng tự tạo, mà app vì thế không ghi vào.
function foreignPersonSheets_(names) {
  return names.map(personSheetName_).filter((title) => !personSheet_(title).own);
}
// Trang chi tiêu của một người: missing = chưa có hoặc trống, own = do app tạo (hoặc trống), như isOwnPersonSheet_.
// Thường chỉ tốn 2 lệnh (tìm trang, đọc ô A1); A1 trống mới cần xem trang có trống hẳn không.
function personSheet_(title) {
  const c = call_ || begin_();
  c.person = c.person || Object.create(null);
  if (c.person[title]) return c.person[title];
  const s = ss_().getSheetByName(title);
  let st;
  if (!s) st = { missing: true, own: true };
  else {
    const a1 = String(s.getRange(1, 1).getValue());
    if (a1 !== '') st = { missing: false, own: a1.indexOf(PERSON_MARK) === 0 };
    else {
      const empty = s.getLastRow() === 0;
      st = { missing: empty, own: empty };
    }
  }
  return (c.person[title] = st);
}

// Đổi tên người, làm hai bước để hai người đổi tên cho nhau vẫn được. Bước 1, trước khi ghi tên mới: chuyển sang tên tạm
// trang của những người đổi tên, và cả trang app đã tạo mà đang mang sẵn một tên mới (của người đã bị bớt, hay của người
// đang đổi sang tên khác). Từ đó mỗi tên mới là một trang thiếu, nên dừng ở đâu thì lần gọi sau cũng dựng lại đủ các
// trang, và không bao giờ có trang mang tên người này mà chứa khoản của người kia.
function parkPersonSheets_(oldNames, newNames) {
  const same = (s) => s.getName().toLowerCase();
  const changed = newNames.map((n, i) => (n === oldNames[i] ? '' : personSheetName_(n))).filter(Boolean);
  const from = oldNames.map((n, i) => (i < newNames.length && n !== newNames[i] ? personSheetName_(n) : ''));
  const all = ss_().getSheets();
  // Tên mới đã là trang người dùng tự tạo thì app không ghi vào đó: trang cũ của người này giữ nguyên tên.
  const foreign = (title) => all.some((s) => same(s) === title.toLowerCase() && !isOwnPersonSheet_(s));
  const targets = changed.filter((title) => !foreign(title)).map((title) => title.toLowerCase());
  const leaving = from.filter((title, i) => title && !foreign(personSheetName_(newNames[i])));
  all
    .filter((s) => leaving.indexOf(s.getName()) >= 0 || targets.indexOf(same(s)) >= 0)
    .filter(isOwnPersonSheet_)
    .forEach((s) => s.setName(PARKED + Utilities.getUuid()));
  dirty_(true);
}

// Bước 2, đầu writePersonSheets_ (kể cả khi lần đổi tên trước dừng giữa chừng): chọn trang mang tên tạm cho từng người
// chưa có trang, ưu tiên trang vốn của tên đó, rồi trang trống. Nội dung sẽ được dựng lại từ đầu. Trang còn thừa lấy lại
// tên cũ, đọc từ ô A1, trước khi trang thiếu cuối cùng được đặt tên: nhờ vậy không trang "~…" nào bị bỏ quên.
function unparkPersonSheets_(ss, missing) {
  const all = ss.getSheets();
  const parked = all
    .filter((s) => s.getName().indexOf(PARKED) === 0 && isOwnPersonSheet_(s))
    .map((s) => ({ s: s, name: String(s.getRange(1, 1).getValue()).slice(PERSON_MARK.length) }));
  const take = (test) => {
    const k = parked.findIndex(test);
    return k < 0 ? null : parked.splice(k, 1)[0].s;
  };
  const picked = missing.map((n) => take((x) => x.name.toLowerCase() === n.toLowerCase()));
  missing.forEach((_, i) => (picked[i] = picked[i] || take((x) => !x.name) || take(() => true)));
  const used = all.map((s) => s.getName().toLowerCase());
  parked.forEach(({ s, name }) => {
    const title = personSheetName_(name);
    // Ô A1 bị sửa tay, hoặc ai đó vừa tạo trang cùng tên: để nguyên tên tạm.
    if (!name || name.length > MAX_NAME || used.indexOf(title.toLowerCase()) >= 0) return;
    s.setName(title);
    used.push(title.toLowerCase());
  });
  return picked;
}

// Số tiền theo đơn vị unit (xem unit_) dưới dạng chữ, ví dụ 6004 phần sáu → "¥1,000⅔". Phân số không có ký tự riêng
// thì viết rời: "¥12 7/60". Trang web có hàm fmt giống hệt.
const FRACTIONS = {
  '1/6': '⅙',
  '1/5': '⅕',
  '1/4': '¼',
  '1/3': '⅓',
  '2/5': '⅖',
  '1/2': '½',
  '3/5': '⅗',
  '2/3': '⅔',
  '3/4': '¾',
  '4/5': '⅘',
  '5/6': '⅚',
};
function yenShare_(u, unit) {
  const w = Math.floor(u / unit),
    r = u % unit;
  if (!r) return '¥' + w.toLocaleString('en-US');
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const f = r / gcd(r, unit) + '/' + unit / gcd(r, unit);
  const whole = w ? w.toLocaleString('en-US') : '';
  return '¥' + whole + (FRACTIONS[f] || (w ? ' ' : '') + f);
}

// Một khối của trang chi tiêu người i cho một lần chốt: dòng "Chốt sổ" (kèm tổng), tiêu đề cột, các khoản,
// dòng tổng và một dòng trống. Nhóm hàng của Sheets là các dòng từ tiêu đề cột tới dòng tổng; dòng "Chốt sổ"
// ở ngoài, nên nhóm đóng lại vẫn thấy tổng. Dòng trống ngăn hai nhóm liền nhau bị gộp làm một.
function personBlock_(i, names, h) {
  const U = unit_(names.length);
  const rows = [[txt_('Chốt sổ ' + h.when)], PERSON_HEADERS.concat(['Phần của ' + names[i]]).map(txt_)];
  const bold = [1, 2];
  if (!Array.isArray(h.items)) {
    rows.push(['', txt_('Không đọc được danh sách khoản của lần chốt này.')]);
  } else {
    let total = 0;
    h.items.forEach((it) => {
      if (!it || isPay_(it.id) || !Array.isArray(it.ex) || it.ex[i] !== false) return;
      const n = it.ex.filter((x) => x === false).length;
      if (typeof it.a !== 'number' || !Number.isInteger(it.a) || it.a <= 0 || n < 1 || n > names.length) return;
      const sh = (U * it.a) / n;
      total += sh;
      rows.push([txt_(it.date), txt_(it.w), txt_(names[it.p] || '?'), it.a, n, txt_(yenShare_(sh, U))]);
    });
    if (!total) rows.push(['', txt_('Không dùng chung khoản nào.')]);
    bold.push(rows.length + 1);
    rows.push(['', txt_('Tổng phải chịu'), '', '', '', txt_(yenShare_(total, U))]);
    rows[0] = [rows[0][0], '', '', '', txt_('Phải chịu'), txt_(yenShare_(total, U))];
  }
  const group = [2, rows.length - 1];
  rows.push([]);
  return { values: rows.map((r) => r.concat(['', '', '', '', '', '']).slice(0, 6)), bold: bold, group: group };
}

// Cả trang chi tiêu người i: tiêu đề, rồi mỗi lần chốt một khối, mới nhất ở trên.
// Cột G (ẩn) của mỗi dòng "Chốt sổ" giữ mã lần chốt, để lần chốt sau biết trang đang mới tới đâu.
function personRows_(i, names, history) {
  const values = [
    [
      txt_(PERSON_MARK + names[i]),
      txt_('App tự ghi lại sau mỗi lần chốt sổ. Đừng sửa tay: mọi thay đổi sẽ bị ghi đè.'),
      '',
      '',
      '',
      '',
      '',
    ],
    ['', '', '', '', '', '', ''],
  ];
  const bold = [1];
  const groups = [];
  history
    .slice()
    .reverse()
    .forEach((h) => {
      const at = values.length;
      const b = personBlock_(i, names, h);
      b.values.forEach((r, k) => values.push(r.concat([k === 0 && h.id ? txt_(h.id) : ''])));
      b.bold.forEach((r) => bold.push(at + r));
      groups.push([at + b.group[0], b.group[1]]);
    });
  return { values: values, bold: bold, groups: groups };
}

// Ghi các trang chi tiêu. newId là mã lần chốt vừa xong (nếu có): khi trang đã có đủ các lần trước,
// chỉ chèn khối mới lên đầu, nên mỗi lần chốt tốn số lệnh như nhau dù lịch sử dài bao nhiêu, và nhóm
// người dùng đang mở vẫn mở. Các trường hợp khác (đổi tên, trang thiếu hay dở dang, lần chốt đầu) dựng lại cả trang.
function writePersonSheets_(newId) {
  const ss = ss_();
  const names = names_();
  const history = personHistory_();
  const k = newId ? history.findIndex((h) => h.id === newId) : -1;
  const todo = names.map((name, i) => [ss.getSheetByName(personSheetName_(name)), i]);
  const missing = todo.filter(([found]) => !found).map(([, i]) => names[i]);
  const reuse = missing.length ? unparkPersonSheets_(ss, missing) : [];
  // Người chưa có trang làm sau cùng, và trang của họ chỉ mang tên thật khi đã dựng xong: dừng ở đâu thì vẫn còn một
  // trang thiếu hoặc trống, nên lần gọi sau dựng lại tất cả.
  todo.sort((a, b) => !a[0] - !b[0]);
  todo.forEach(([found, i]) => {
    const title = personSheetName_(names[i]);
    if (!found) {
      const parked = reuse[missing.indexOf(names[i])];
      const s = parked || newSheet_(ss, title);
      rebuildPersonSheet_(s, personRows_(i, names, history));
      if (parked) parked.setName(title);
      return;
    }
    const s = found;
    if (!isOwnPersonSheet_(s)) return;
    if (newId && String(s.getRange(1, 1).getValue()) !== '') {
      // Đọc cả cột G thay vì riêng ô G3: trang chưa có lần chốt nào chỉ có 2 dòng, không có ô đó.
      const top = String((s.getRange('G1:G').getValues()[2] || [''])[0]);
      // Lần chạy lại của cùng một lần chốt: khối đã có.
      if (top === newId) return;
      if (k > 0 && k === history.length - 1 && history[k - 1].id && top === history[k - 1].id) {
        addPersonBlock_(s, i, names, history[k]);
        return;
      }
    }
    // Trang trống có sẵn (ai đó tự tạo, hoặc lần dựng trước dừng giữa chừng) chưa chắc đã có bảo vệ: đặt khi dựng lại.
    if (!s.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) protect_(s);
    rebuildPersonSheet_(s, personRows_(i, names, history));
  });
  dirty_(true);
}

// Các dòng của "Lịch sử chốt", bỏ dòng trống (ví dụ do ai đó xoá nội dung dòng bằng tay).
function personHistory_() {
  return rows_(SHEET_HISTORY, 8)
    .filter((r) => r[0] !== '')
    .map((r) => ({ when: String(r[0]), items: safeJson_(r[6]), id: String(r[7]) }));
}

// Chèn khối của lần chốt h lên đầu trang (sau dòng 2), mở nó và đóng khối mới nhất trước đó.
// Mã lần chốt ghi sau cùng: dừng giữa chừng thì ô G3 chưa có mã, lần chạy lại sẽ dựng lại cả trang.
function addPersonBlock_(s, i, names, h) {
  const b = personBlock_(i, names, h);
  const n = b.values.length;
  s.insertRowsAfter(2, n);
  s.getRange(3, 1, n, 6).setValues(b.values);
  s.getRangeList(b.bold.map((r) => 'A' + (r + 2) + ':F' + (r + 2))).setFontWeight('bold');
  s.getRange(b.group[0] + 2, 1, b.group[1], 1).shiftRowGroupDepth(1);
  // Gập lần chốt trước đó. Google báo lỗi khi hỏi nhóm của một dòng không thuộc nhóm nào (lần chốt đầu tiên, hoặc ai đó
  // đã bỏ nhóm bằng tay), nên xem độ sâu trước.
  if (s.getMaxRows() >= n + 4 && s.getRowGroupDepth(n + 4) > 0) s.getRowGroup(n + 4, 1).collapse();
  s.getRange(3, 7).setValue(txt_(h.id));
}

// Viết lại cả trang. Xoá mọi dòng trừ dòng 1: mọi nhóm hàng app tạo đều nằm từ dòng 2 trở đi nên mất theo
// các dòng bị xoá, không phụ thuộc việc clear() có giữ nhóm hay không. Rồi thêm lại vừa đủ dòng.
function rebuildPersonSheet_(s, out) {
  s.clear();
  if (s.getMaxRows() > 1) s.deleteRows(2, s.getMaxRows() - 1);
  if (out.values.length > 1) s.insertRowsAfter(1, out.values.length - 1);
  s.getRange(1, 1, out.values.length, 7).setValues(out.values);
  s.hideColumns(7);
  s.getRangeList(out.bold.map((r) => 'A' + r + ':F' + r)).setFontWeight('bold');
  // Nút mở/đóng nằm ở dòng "Chốt sổ" phía trên nhóm. Chỉ lần chốt mới nhất mở sẵn.
  s.setRowGroupControlPosition(SpreadsheetApp.GroupControlTogglePosition.BEFORE);
  out.groups.forEach(([row, count]) => s.getRange(row, 1, count, 1).shiftRowGroupDepth(1));
  if (out.groups.length) {
    s.collapseAllRowGroups();
    s.getRowGroup(out.groups[0][0], 1).expand();
  }
}

function pack_(st) {
  return {
    names: st.names,
    unit: unit_(st.names.length),
    canResize: st.empty,
    step: st.step,
    carry: st.carry,
    version: st.version,
    items: st.items,
    history: st.history,
    historyCount: st.historyCount,
    result: compute_(st),
    warnings: (st.badRows.length ? [badRowsMessage_(st.badRows)] : []).concat(
      foreignPersonSheets_(st.names).map(
        (t) =>
          'Trang "' +
          t +
          '" không phải do app tạo, nên app không ghi chi tiêu vào đó. Đổi tên trang đó để app tạo trang mới.',
      ),
    ),
  };
}

function withLock_(fn) {
  // Mở sheet trước khi lấy khoá: người chỉ có URL mà không có quyền với sheet bị từ chối ở đây, nên không giữ được
  // khoá ghi của cả nhà.
  begin_();
  sheet_(SHEET_SETTINGS);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Có người khác đang ghi. Thử lại sau vài giây.');
  try {
    setup_();
    const p = pending_();
    if (p) finishSettle_(p);
    if (needsMigration_()) migrateUseColumns_();
    if (staleHeaders_()) fixHeaders_();
    if (personSheetsMissing_()) writePersonSheets_();
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Kiểm tra dữ liệu nhập ---------- */

function cleanItem_(input, where) {
  if (!input || typeof input !== 'object') throw new Error('Dữ liệu khoản mua không hợp lệ.');
  const w = cleanText_(input.w, 100, (where ? where + ': ' : '') + 'Món / nơi mua');
  const p = person_(input.p);
  const a = amount_(input.a);
  const people = peopleCount_();
  // Trang mở từ trước khi đổi số người: không đoán người mới có dùng hay không.
  if (Array.isArray(input.ex) && input.ex.length !== people) throw new Error(STALE_PEOPLE);
  const ex = Array.from({ length: people }, (_, i) => !!(input.ex && input.ex[i] === true));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date))
    ? String(input.date)
    : Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const it = { w: w, p: p, a: a, ex: ex, date: date };
  const e = itemError_(it, ex.filter((x) => !x).length, people);
  if (e) throw new Error((where ? where + ': ' : '') + e);
  return it;
}

function cleanPay_(input) {
  if (!input || typeof input !== 'object') throw new Error('Dữ liệu lần chuyển không hợp lệ.');
  const from = person_(input.from),
    to = person_(input.to);
  if (![from, to].every((x) => Number.isInteger(x) && x >= 0 && x < peopleCount_()) || from === to) {
    throw new Error('Người chuyển và người nhận phải là hai người khác nhau.');
  }
  const amt = amount_(input.amt);
  if (!(Number.isInteger(amt) && amt > 0)) throw new Error('Số tiền phải là số nguyên dương.');
  if (amt > MAX_AMOUNT) throw new Error('Mỗi lần ghi tối đa ¥1,000,000,000. Số lớn hơn thì ghi thành nhiều lần.');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date))
    ? String(input.date)
    : Utilities.formatDate(new Date(), ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  return { from: from, to: to, amt: amt, date: date };
}

// Người số 0–2 gửi từ trang: chỉ nhận số hoặc chữ số, để giá trị rỗng (null, '') không thành người 1.
function person_(v) {
  if (typeof v === 'number') return v;
  return typeof v === 'string' && /^[0-9]+$/.test(v) ? Number(v) : NaN;
}

// Số tiền gửi từ trang: chỉ chữ số (cho phép dấu phẩy, khoảng trắng, ¥), để '1e3' hay '0x1F' không thành số khác.
function amount_(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  const raw = v.replace(/[,\s¥]/g, '');
  return /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
}

// JSON các khoản lưu vào lịch sử: đúng các trường như trước, không thêm cờ nào (dòng chuyển tiền nhận ra qua ID).
function itemsJson_(items) {
  return JSON.stringify(items.map((it) => ({ id: it.id, date: it.date, w: it.w, p: it.p, a: it.a, ex: it.ex })));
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
