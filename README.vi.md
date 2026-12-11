# Sổ chia tiền nhà

[![CI](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml)
[![CodeQL](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml)

[English](README.md) | Tiếng Việt

Web app nhỏ cho 3 người ở chung, mỗi người mua đồ chung ở một nơi và vài ngày chia tiền một lần.
App chạy bằng Google Apps Script và lưu dữ liệu trong một Google Sheet riêng tư của bạn.
Repo này chỉ chứa code, không bao giờ chứa dữ liệu chi tiêu của ai.

## Cách chia tiền

- Mỗi khoản được chia đều cho những người dùng nó. Mặc định cả 3 người đều được đánh dấu; bỏ đánh dấu người nào không dùng món đó. Trong sheet đây là các cột ô đánh dấu mang tên từng người ("An dùng" = An có dùng).
- Mọi số tiền được tính bằng số nguyên theo đơn vị ⅙ yên, nên phần như ⅓ hay ⅔ yên được giữ chính xác, không có sai số làm tròn.
- Lệnh chuyển tiền luôn là số tròn (¥1, ¥10 hoặc ¥100, đặt ở ô B4 trang "Cài đặt" trong sheet). Phần không chuyển được ghi lại cho từng người và tính vào lần chốt sau, nên qua thời gian không ai bị thiệt. Phần lẻ của mỗi người luôn nhỏ hơn một bước làm tròn. Khi phần lẻ đúng bằng nửa bước, người đứng trước trong danh sách (Người 1, 2, 3) được làm tròn lên, tức lần này chuyển ít hơn (hoặc nhận nhiều hơn) nửa bước, phần chênh được giữ lại cho lần sau.
- Với 3 người, mỗi lần chốt cần tối đa 2 lệnh chuyển.
- Mỗi lệnh chuyển có nút **Đã chuyển**. Bấm sau khi đã chuyển tiền; số tiền được điền sẵn và sửa được thành số thật đã chuyển. Lần chuyển đã ghi là một dòng trong trang "Khoản mua" có ID bắt đầu bằng `pay:`; dòng này được tính vào số dư nhưng không tính vào chi tiêu. Nếu số tiền khác số hiện trên trang, các lệnh còn lại được tính lại. Ghi nhầm thì bấm **Hoàn tác** trước khi chốt; đã chốt rồi thì ghi một lần chuyển ngược lại ở kỳ mới. Hộp xác nhận trước khi chốt liệt kê mọi lần chuyển đã ghi để kịp phát hiện chỗ nhầm.
- Khi mọi lệnh chuyển đã được ghi, bấm **Chốt sổ**: các khoản mua và các lần chuyển đã ghi được chuyển vào trang "Lịch sử chốt" kèm đầy đủ chi tiết, và phần lẻ được giữ lại. App không cho chốt khi còn lệnh chưa ghi.

## Cài đặt (khoảng 5 phút)

Dùng tài khoản Google cá nhân.

1. Tạo một Google Sheet mới.
2. Trong sheet, chọn **Tiện ích mở rộng → Apps Script**.
3. Trong trình soạn thảo Apps Script:
   - Mở file `Code.gs` có sẵn, thay toàn bộ nội dung bằng [`src/Code.js`](src/Code.js).
   - Bấm dấu **+** cạnh "Tệp" → **HTML**, đặt tên `index` (không gõ đuôi `.html`), dán nội dung [`src/index.html`](src/index.html).
   - Bấm **Lưu**.
4. Bấm **Triển khai → Tùy chọn triển khai mới**, chọn loại **Ứng dụng web**:
   - **Thực thi dưới dạng:** Người dùng truy cập ứng dụng web. **Không bao giờ chọn "Tôi".** Với "Tôi", mọi lệnh chạy bằng quyền của bạn, nên ai có URL và có tài khoản Google đều xem, thêm, xoá và chốt sổ được, kể cả khi không được chia sẻ sheet.
   - **Người có quyền truy cập:** Bất kỳ ai có Tài khoản Google
   - Bấm **Triển khai**, cho phép quyền truy cập khi được hỏi, rồi chép **URL ứng dụng web**.
5. Chia sẻ Google Sheet cho 2 người còn lại với quyền **Người chỉnh sửa**. App chạy bằng tài khoản của người đang dùng, nên chỉ ai sửa được sheet mới đọc và ghi được dữ liệu.
6. Gửi URL ứng dụng web cho 2 người. Lần đầu mở, mỗi người cho phép quyền truy cập một lần.
7. Mở app, vào **Cài đặt** ở cuối trang để đặt tên 3 người.

Lần đầu dùng, app tự tạo các trang "Khoản mua", "Cài đặt", "Lịch sử chốt" và mỗi người một trang "Chi tiêu - <tên>".

### Kiểm tra ai xem được dữ liệu

Làm sau lần triển khai đầu tiên và sau mỗi lần đổi cài đặt triển khai:

1. Mở URL ứng dụng web trong cửa sổ ẩn danh và **chỉ** đăng nhập bằng một tài khoản Google **không** được chia sẻ sheet.
2. Trang phải mở được nhưng chỉ hiện lỗi màu đỏ, không có khoản mua, tên hay số tiền nào. Tài khoản đó không đọc được sheet thì app cũng không đọc được.
3. Nếu vẫn thấy dữ liệu, tức là bản triển khai đang chạy dưới dạng "Tôi". Vào **Triển khai → Quản lý các lần triển khai → Chỉnh sửa (biểu tượng bút)**, đặt **Thực thi dưới dạng** là "Người dùng truy cập ứng dụng web" rồi triển khai, sau đó kiểm tra lại. Xem **Tệp → Lịch sử phiên bản** của sheet để tìm thay đổi lạ. Mọi thay đổi qua app trong thời gian chạy dưới dạng "Tôi" đều mang tên bạn.

Cài đặt chọn trong hộp thoại Triển khai mới là cài đặt có hiệu lực. `src/appsscript.json` đặt cùng giá trị nhưng chỉ được dùng khi đồng bộ bằng clasp.

Nếu người có quyền vẫn gặp lỗi, thường là trình duyệt đang đăng nhập một tài khoản Google khác, hoặc nhiều tài khoản cùng lúc (app chạy bằng tài khoản mặc định của trình duyệt). Hãy mở URL bằng đúng tài khoản được chia sẻ sheet, ví dụ trong cửa sổ ẩn danh.

### Cảnh báo "Google chưa xác minh ứng dụng này"

Google hiện cảnh báo này với script bạn tự viết. Chọn **Nâng cao → Đi tới … (không an toàn)** để tiếp tục.
Script chỉ xin quyền với chính bảng tính chứa nó (dòng `@OnlyCurrentDoc` trong `Code.js`).

### Cập nhật code

Sau khi sửa code trong trình soạn thảo, chọn **Triển khai → Quản lý các lần triển khai → Chỉnh sửa (biểu tượng bút) → Phiên bản: Phiên bản mới → Triển khai**. URL giữ nguyên.

Hãy triển khai phiên bản mới **trước** khi có ai mở app hoặc chạy hàm trong trình soạn thảo. Một số bản cập nhật sẽ chuyển đổi sheet ngay lần đầu code mới chạy. Ví dụ, sheet còn cột kiểu cũ "Người X không dùng" sẽ được đổi sang các cột mang tên từng người, đánh dấu người có dùng. Bản triển khai còn chạy code cũ sẽ đọc ngược sheet đã chuyển đổi.

Code có từ trước nút **Đã chuyển** đọc các lần chuyển đã ghi như khoản mua. Số dư vẫn đúng, nhưng tổng chi tiêu hiện cao hơn thật và code cũ cho chốt khi còn lệnh chuyển, nên đừng quay về code cũ khi đang có lần chuyển được ghi.

## Cách dùng

Mọi thao tác đều làm trên web app. Google Sheet là nơi lưu dữ liệu và lịch sử chốt: mở ra để xem lại, không sửa trực tiếp. App đặt bảo vệ kiểu chỉ cảnh báo cho từng trang của app, nên ai sửa tay sẽ được hỏi lại trước. Không khoá hẳn được: app chạy với quyền của người đang dùng, nên ai dùng app cũng phải có quyền sửa. Trang đã có bảo vệ sẵn thì giữ nguyên.

Các ô có dấu **\*** là bắt buộc; trang báo còn thiếu gì và viền đỏ ô chưa điền.

1. **Thêm khoản mua** ở mục **Khoản mua chưa chốt**: chọn ngày, nhập món hoặc nơi mua, chọn người trả, nhập số tiền (yên, số nguyên) và bỏ đánh dấu người không dùng món đó. Giá chưa gồm thuế thì điền mức thuế vào **Thuế %** (số nguyên, ví dụ 8 hoặc 10); trang hiện số sau thuế (bỏ phần lẻ) và tên món có thêm ghi chú như `(¥1,234 + 8%: ¥98)`. Món có giảm giá (値引) thì điền phần trăm vào **Giảm %**: ô **Tiền giảm ¥** tự điền giá × phần trăm, bỏ phần lẻ. Hoá đơn in số khác thì gõ đúng số đó vào (chỉ cần nhỏ hơn giá món); xoá trắng ô thì quay về số tự tính. Tiền giảm được trừ trước khi tính thuế, và tên món có thêm ghi chú như `(¥299 − 20%: ¥59)`. Bấm **Thêm**.
   - **Nhập cả hoá đơn…** thêm nhiều món của cùng một hoá đơn một lần, chung ngày và người trả. Nhập giá trước thuế, giảm giá nếu có (phần trăm, và số yên nếu hoá đơn in số khác), thuế % (bỏ trống là đã gồm thuế) và người dùng của từng món. Giảm giá được trừ khỏi từng món trước; thuế tính trên giá sau giảm, giống cách siêu thị ở Nhật tính. Giống hoá đơn ở Nhật, thuế được tính một lần cho mỗi mức trên tổng các món của mức đó (bỏ phần lẻ), rồi chia cho từng món theo tỉ lệ giá, nên tổng các món luôn khớp với hoá đơn. Hoá đơn in số thuế khác (ví dụ cửa hàng làm tròn lên) thì sửa ô thuế của mức đó; số này phải gần số app tính. Mỗi món được lưu thành một dòng riêng, đã gồm thuế.
2. **Xoá khoản nhập nhầm** bằng nút **✕** ở dòng đó, rồi bấm **Xoá** để xác nhận. Kỳ đã chốt thì không xoá được khoản mua của kỳ đó nữa.
3. **Xem kết quả** ở mục **Kết quả**: số dư của từng người và các lệnh chuyển cần làm để cân bằng. **Chi tiết từng người** có mỗi người một danh sách, bấm để mở: mọi khoản mua của kỳ kèm phần của người đó, khoản người đó không dùng bị gạch ngang.
4. **Ghi từng lần chuyển** sau khi đã chuyển tiền: bấm **Đã chuyển** cạnh lệnh đó, sửa số tiền nếu đã chuyển số khác, rồi bấm **Ghi đã chuyển**. Lần chuyển không có trong danh sách (ví dụ chuyển nhầm người) thì ghi bằng **Ghi một lần chuyển khác…**. Các lần đã ghi hiện ở **Đã chuyển kỳ này**; ghi nhầm thì bấm **Hoàn tác**.
5. **Chốt sổ** bằng nút **Chốt sổ** khi không còn lệnh chuyển nào. Kiểm tra các lần chuyển liệt kê trong hộp xác nhận rồi bấm **Chốt sổ** lần nữa. Kỳ này được chuyển vào **Lịch sử chốt sổ** và kỳ mới bắt đầu với phần lẻ được giữ lại. Trang web hiện 3 lần chốt gần nhất, mới nhất trước; các lần cũ hơn xem trong trang "Lịch sử chốt" và "Chi tiêu - <tên>" của sheet.
6. **Xem lại chi tiêu của từng người** ở trang "Chi tiêu - <tên>" trong sheet: mỗi lần chốt một khối, mới nhất ở trên, liệt kê các khoản người đó dùng, phần của từng khoản và tổng. Mỗi khối là một nhóm hàng của Sheets: dòng "Chốt sổ" kèm tổng luôn hiện, bấm nút **+**/**−** cạnh dòng đó để mở hoặc đóng phần chi tiết. Mỗi lần chốt thêm khối của nó lên đầu, mở khối đó và đóng khối ngay trước; các khối khác giữ nguyên mở hay đóng như bạn để. Cột G (ẩn) giữ mã của từng lần chốt để app biết trang đã có những lần chốt nào. Khi đổi tên, khi trang bị thiếu hay ghi dở, hoặc lần chốt đầu tiên sau khi cập nhật, app viết lại cả trang từ "Lịch sử chốt" và chỉ mở khối mới nhất, nên trang có cả các lần chốt từ trước khi có tính năng này và tự đổi tên theo.
7. **Cài đặt** ở cuối trang dùng để đổi tên 3 người. Bước làm tròn chỉ đổi được ở ô B4 trang "Cài đặt" trong sheet; nên đổi ngay sau khi chốt sổ, lúc chưa có lần chuyển nào được ghi.

Trang tự tải lại dữ liệu khi bạn quay lại tab. Bấm **Tải lại** để tải bất cứ lúc nào. Nếu trong lúc đó có người khác vừa thay đổi dữ liệu, app từ chối lần ghi, báo lỗi và tải số mới; xem lại rồi làm lại.

## Phát triển

Cần Node.js 22 trở lên.

```bash
npm ci
npm run check   # ESLint, kiểm tra Prettier và chạy test
```

Các test trong [`tests/`](tests) chạy `src/Code.js` trên một bản giả lập Google Sheets trong bộ nhớ. Trong đó có một lượt chạy 300 lần chốt sổ, so từng phần lẻ với một sổ tính bằng phân số chính xác.

CI chạy các bước kiểm tra này ở mỗi pull request và mỗi lần push lên `main`, còn CodeQL quét code để tìm lỗi bảo mật.

`src/appsscript.json` chỉ cần khi đồng bộ code bằng [clasp](https://github.com/google/clasp). Không commit `.clasp.json`; file này đã có trong `.gitignore`.

## Lưu ý

Phần lớn các điểm dưới đây chỉ liên quan khi có người sửa tay trong sheet.

- Không sửa tay phần lẻ, phiên bản dữ liệu hay ô lần chốt đang ghi trong trang "Cài đặt" khi app đang được dùng.
- Thêm khoản mua qua app. Dòng gõ tay vào trang "Khoản mua" không có ID, nên app sẽ cảnh báo và không cho chốt cho đến khi xoá dòng đó.
- Ghi lần chuyển cũng qua app. Dòng `pay:` bị sửa tay đến mức không khớp với ID sẽ báo lỗi và chặn chốt sổ cho đến khi xoá.
- Dòng bị chép có cùng ID với dòng gốc nên cả hai cùng báo lỗi. App không biết dòng nào là thật nên không xoá dòng nào, kể cả khi dòng được chép đúng lúc app đang xoá: hãy xoá dòng thừa ngay trong trang "Khoản mua".
- Không chèn, xoá hay di chuyển cột trong trang "Khoản mua", và không đổi tên 3 trang. Cột F–H phải luôn là 3 cột "… dùng"; nếu cột bị lệch, hoặc mất một trang sau khi đã chốt, app dừng và báo lỗi thay vì chia sai.
- Tên 3 người phải khác nhau và dài tối đa 30 ký tự. Tên dài hơn gõ tay vào trang "Cài đặt" làm app dừng và báo lỗi cho tới khi sửa ô đó cho ngắn lại.
- Ô người trả và ô số tiền phải là số. Ô bị sửa thành chữ, ngày tháng hay giá trị ô đánh dấu sẽ báo lỗi ở dòng đó.
- Phải ghi đủ mọi lần chuyển mới chốt được, nên kỳ chỉ đóng khi mọi người đã chuyển xong. Mỗi kỳ chứa được khoảng 300 khoản mua; quá mức đó app sẽ yêu cầu ghi các lần chuyển và chốt sổ trước khi thêm khoản mới.
- Không sửa các trang "Chi tiêu - <tên>"; app sẽ ghi đè. Trang trùng tên do bạn tự tạo (có nội dung và ô A1 không bắt đầu bằng "Chi tiêu của") thì app bỏ qua, không cập nhật, và trang web hiện cảnh báo nêu tên trang đó. Tên sửa tay trong trang "Cài đặt" sẽ có trang chi tiêu mới, trang cũ vẫn còn cho tới khi bạn xoá.
- Mỗi dòng trong "Lịch sử chốt" lưu các khoản mua của lần chốt đó dạng JSON ở cột cuối, để kiểm tra lại hoặc khôi phục. Các lần chuyển đã ghi nằm cùng danh sách với cùng các trường: `id` bắt đầu bằng `pay:`, `p` là người chuyển, `a` là số tiền, người nhận là người duy nhất có giá trị `false` trong `ex`. Khi cộng chi tiêu thì bỏ các dòng này ra. Lịch sử phiên bản của Google Sheets (Tệp → Lịch sử phiên bản) cũng ghi lại mọi thay đổi.
- Không đưa URL web app, ID của bảng tính hay dữ liệu chi tiêu vào repo này.

## Đóng góp

Commit message, tên nhánh và pull request theo quy ước trong [CONTRIBUTING.md](CONTRIBUTING.md) (tiếng Anh).

## Bảo mật

Xem [SECURITY.md](SECURITY.md).

## Giấy phép

[MIT](LICENSE)
