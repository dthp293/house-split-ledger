# Sổ chia tiền nhà

[![CI](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/ci.yml)
[![CodeQL](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml/badge.svg)](https://github.com/dthp293/house-split-ledger/actions/workflows/codeql.yml)

[English](README.md) | Tiếng Việt

Web app nhỏ cho 2 đến 6 người, như người ở chung nhà hay một nhóm bạn, mỗi người mua đồ chung ở một nơi và vài ngày chia tiền một lần.
App chạy bằng Google Apps Script và lưu dữ liệu trong một Google Sheet riêng tư của bạn.
Repo này chỉ chứa code, không bao giờ chứa dữ liệu chi tiêu của ai.

## Cách chia tiền

- Mỗi khoản được chia đều cho những người dùng nó. Mặc định mọi người đều được đánh dấu; bỏ đánh dấu người nào không dùng món đó. Trong sheet đây là các cột ô đánh dấu mang tên từng người ("An dùng" = An có dùng).
- Mọi số tiền được tính bằng số nguyên theo đơn vị ⅙ yên (1/60 yên khi có 4 đến 6 người), nên phần như ⅓ hay ⅕ yên được giữ chính xác, không có sai số làm tròn.
- Lệnh chuyển tiền luôn là số tròn (¥1, ¥10 hoặc ¥100, đặt ở ô B4 trang "Cài đặt" trong sheet). Phần không chuyển được ghi lại cho từng người và tính vào lần chốt sau, nên qua thời gian không ai bị thiệt. Phần lẻ của mỗi người luôn nhỏ hơn một bước làm tròn. Khi phần lẻ đúng bằng nửa bước, người đứng trước trong danh sách (Người 1, 2, 3…) được làm tròn lên, tức lần này chuyển ít hơn (hoặc nhận nhiều hơn) nửa bước, phần chênh được giữ lại cho lần sau.
- Mỗi lần chốt cần số lệnh chuyển tối đa bằng số người trừ 1: 3 người thì 2 lệnh, 6 người thì 5 lệnh.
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
5. Chia sẻ Google Sheet cho những người còn lại trong nhóm với quyền **Người chỉnh sửa**. App chạy bằng tài khoản của người đang dùng, nên chỉ ai sửa được sheet mới đọc và ghi được dữ liệu. Giữ mục **Quyền truy cập chung** trong hộp thoại Chia sẻ ở **Bị hạn chế**: nếu chọn "Bất kỳ ai có đường liên kết", ai có URL ứng dụng web cũng dùng được app, vì script đã biết sẵn sheet nào cần mở.
6. Gửi URL ứng dụng web cho họ. Lần đầu mở, mỗi người cho phép quyền truy cập một lần.
7. Mở app, vào **Cài đặt** ở cuối trang, chọn **Số người** (2 đến 6, ban đầu là 3), nhập tên rồi bấm **Lưu cài đặt**. Làm việc này trước khi thêm khoản mua đầu tiên: số người bị khoá khi sổ đã có dữ liệu (xem _Sổ riêng cho nhóm khác_).

Lần đầu dùng, app tự tạo các trang "Khoản mua", "Cài đặt", "Lịch sử chốt" và mỗi người một trang "Chi tiêu - <tên>".

### Kiểm tra ai xem được dữ liệu

Làm sau lần triển khai đầu tiên và sau mỗi lần đổi cài đặt triển khai:

1. Mở URL ứng dụng web trong cửa sổ ẩn danh và **chỉ** đăng nhập bằng một tài khoản Google **không** được chia sẻ sheet.
2. Trang phải mở được nhưng chỉ hiện lỗi màu đỏ, không có khoản mua, tên hay số tiền nào. Tài khoản đó không đọc được sheet thì app cũng không đọc được.
3. Nếu vẫn thấy dữ liệu, tức là bản triển khai đang chạy dưới dạng "Tôi". Vào **Triển khai → Quản lý các lần triển khai → Chỉnh sửa (biểu tượng bút)**, đặt **Thực thi dưới dạng** là "Người dùng truy cập ứng dụng web" rồi triển khai, sau đó kiểm tra lại. Xem **Tệp → Lịch sử phiên bản** của sheet để tìm thay đổi lạ. Mọi thay đổi qua app trong thời gian chạy dưới dạng "Tôi" đều mang tên bạn.

Cài đặt chọn trong hộp thoại Triển khai mới là cài đặt có hiệu lực. `src/appsscript.json` đặt cùng giá trị; file này còn cố định đúng 2 quyền app cần và chỉ cho script gọi tới địa chỉ của Gemini. Nên dán cả file này: bật **Cài đặt dự án → Hiển thị tệp kê khai "appsscript.json" trong trình chỉnh sửa**, dán `src/appsscript.json` đè lên file đó rồi triển khai phiên bản mới.

Nếu người có quyền vẫn gặp lỗi, thường là trình duyệt đang đăng nhập một tài khoản Google khác, hoặc nhiều tài khoản cùng lúc (app chạy bằng tài khoản mặc định của trình duyệt). Hãy mở URL bằng đúng tài khoản được chia sẻ sheet, ví dụ trong cửa sổ ẩn danh.

### Cảnh báo "Google chưa xác minh ứng dụng này"

Google hiện cảnh báo này với script bạn tự viết. Chọn **Nâng cao → Đi tới … (không an toàn)** để tiếp tục.
Script chỉ xin quyền với chính bảng tính chứa nó (dòng `@OnlyCurrentDoc` trong `Code.js`), và quyền kết nối tới dịch vụ bên ngoài, chỉ dùng để gọi Gemini đọc ảnh hoá đơn. Google hỏi cả hai quyền ngay lần đầu mỗi người mở app, dù đã cài khoá Gemini hay chưa, và hỏi lại nếu phiên bản mới cần thêm quyền chưa có.

### Sổ riêng cho nhóm khác

Một sổ dành cho một nhóm cố định. Có nhóm khác, ví dụ nhà 3 người và nhóm bạn 6 người, thì tạo Google Sheet thứ hai và làm lại các bước từ đầu: sổ đó có bản code riêng, URL ứng dụng web riêng và chia sẻ riêng, nên hai nhóm không thấy dữ liệu của nhau.

- Chỉ đổi được số người khi sổ còn trống: chưa có khoản mua, chưa có lần chuyển nào được ghi và chưa chốt lần nào. Không thêm hay bớt người giữa chừng được; hãy tạo sổ mới.
- Khi giảm số người, trang "Chi tiêu - <tên>" của người bị bớt vẫn còn, vì app không bao giờ xoá trang. Không cần thì xoá tay.
- Sổ tạo từ trước khi chọn được số người vẫn là sổ 3 người và các trang không thay đổi.
- Sau khi chọn số người khác 3 thì đừng quay về code cũ: code cũ chỉ biết 3 người và sẽ dừng, báo lỗi.

### Cập nhật code

Sau khi sửa code trong trình soạn thảo, chọn **Triển khai → Quản lý các lần triển khai → Chỉnh sửa (biểu tượng bút) → Phiên bản: Phiên bản mới → Triển khai**. URL giữ nguyên.

Hãy triển khai phiên bản mới **trước** khi có ai mở app hoặc chạy hàm trong trình soạn thảo. Một số bản cập nhật sẽ chuyển đổi sheet ngay lần đầu code mới chạy. Ví dụ, sheet còn cột kiểu cũ "Người X không dùng" sẽ được đổi sang các cột mang tên từng người, đánh dấu người có dùng. Bản triển khai còn chạy code cũ sẽ đọc ngược sheet đã chuyển đổi.

Code có từ trước nút **Đã chuyển** đọc các lần chuyển đã ghi như khoản mua. Số dư vẫn đúng, nhưng tổng chi tiêu hiện cao hơn thật và code cũ cho chốt khi còn lệnh chuyển, nên đừng quay về code cũ khi đang có lần chuyển được ghi.

### Đọc ảnh hoá đơn (tuỳ chọn)

Nút **Đọc ảnh hoá đơn…** trong form hoá đơn điền sẵn các món từ ảnh, dùng Gemini API của Google ở gói miễn phí. Không cài khoá thì các phần khác của app vẫn chạy như cũ, chỉ nút này báo lỗi.

1. Đăng nhập bằng tài khoản Google **cá nhân** (không dùng tài khoản công ty), mở [Google AI Studio](https://aistudio.google.com), tạo API key và chọn **tạo project mới** cho nó. Không thiết lập thanh toán.
2. **Kiểm tra là miễn phí:** mở [AI Studio → Projects](https://aistudio.google.com/projects). Cột **Billing Tier** của project phải là **Free**, và vẫn còn nút **Set up billing**. Không gắn tài khoản thanh toán thì Google không thể tính tiền: gọi quá giới hạn miễn phí chỉ bị báo lỗi, app báo đã hết lượt đọc miễn phí. Muốn trả phí phải gắn tài khoản thanh toán và nạp tiền trước, nên đừng bao giờ thiết lập thanh toán cho project này. **App không biết trước được khoá có tốn tiền hay không:** khi đọc thành công, Google không trả lời lần đó thuộc gói nào. Form hoá đơn luôn hiện lời nhắc, còn app chỉ nêu được gói trả phí khi Google từ chối vì hết tiền nạp trước, hoặc vì một giới hạn không phải của gói miễn phí. Vì vậy hãy tự kiểm tra Billing Tier ở đây; nếu có gắn thanh toán thì đặt mức chi tối đa mỗi tháng trong AI Studio.
3. Trong trình soạn thảo Apps Script, mở **Cài đặt dự án** (Project Settings, biểu tượng bánh răng) → **Thuộc tính tập lệnh** (Script Properties) → **Thêm thuộc tính tập lệnh** (Add script property): tên `GEMINI_API_KEY`, giá trị là khoá. Đừng bao giờ đặt khoá trong code, repo hay tin nhắn.
4. Triển khai phiên bản mới (xem _Cập nhật code_).

App chỉ gửi ảnh tới Gemini khi có người bấm nút, đã vẽ lại với cạnh dài tối đa 2000 điểm ảnh, nên mất luôn các thông tin kèm theo file (như chụp ở đâu, bằng máy nào), và không lưu ảnh lại. Ảnh trình duyệt không mở được, như ảnh HEIC của iPhone trong Chrome trên máy tính, sẽ không được gửi: hãy chọn ảnh JPEG hoặc PNG, hoặc chọn ảnh ngay trên điện thoại. Ở gói miễn phí, Google có thể dùng nội dung gửi lên để cải thiện sản phẩm, nên đừng chụp những gì bạn không muốn gửi cho Google, ví dụ số thẻ in trên hoá đơn. Khoá chỉ nằm ở server: trang không bao giờ nhận được khoá, và app kiểm tra người dùng đọc được sheet rồi mới dùng khoá. Mọi người được chia sẻ sheet với quyền sửa cũng mở được script này (Tiện ích mở rộng → Apps Script), nên họ đọc được khoá trong Thuộc tính tập lệnh và sửa được code; chỉ chia sẻ sheet cho người bạn tin. Vì project không gắn thanh toán, khoá bị chép chỉ làm hết lượt miễn phí, không tốn tiền. Nếu nghi khoá bị dùng sai, xoá khoá ở **API Keys** trong AI Studio, tạo khoá mới rồi thay thuộc tính tập lệnh. Mọi người, kể cả chủ sheet và người có quyền sửa, chỉ đọc được tối đa 6 ảnh trong 10 phút và 40 ảnh trong 6 giờ, để không ai lỡ tay dùng hết lượt miễn phí. Lần đọc bị lỗi cũng tính. Form ghi sẵn các mức này, mỗi lần đọc xong app báo còn bao nhiêu lượt, và khi hết lượt app báo khi nào thử lại được. Một lần bấm có thể gửi tới 6 yêu cầu cho Google (hỏi hai lần, mỗi lần thử tối đa ba lượt), điều này đáng chú ý nếu project không miễn phí. Gemini không trả lời giống nhau mỗi lần: khi Gemini quá tải, app đợi rồi thử lại, và khi câu trả lời không dùng được thì app hỏi lại một lần. Nếu vẫn không được, thông báo nói rõ lý do (bị bộ lọc an toàn của Google chặn, bị cắt giữa chừng vì hoá đơn quá dài, hoặc trả lời sai dạng), và lý do được ghi vào nhật ký **Lần thực thi** (Executions) trong trình soạn thảo Apps Script, không kèm ảnh, khoá hay chữ đọc được trên hoá đơn. Model đang dùng là `gemini-3.5-flash-lite`; nếu Google ngừng model này, thêm thuộc tính `GEMINI_MODEL` với tên model mới.

## Cách dùng

Mọi thao tác đều làm trên web app. Google Sheet là nơi lưu dữ liệu và lịch sử chốt: mở ra để xem lại, không sửa trực tiếp. App đặt bảo vệ kiểu chỉ cảnh báo cho từng trang của app, nên ai sửa tay sẽ được hỏi lại trước. Không khoá hẳn được: app chạy với quyền của người đang dùng, nên ai dùng app cũng phải có quyền sửa. Trang đã có bảo vệ sẵn thì giữ nguyên. Bảo vệ được đặt ngay khi app tạo trang; nếu ai đó gỡ đi, lưu cài đặt sẽ đặt lại. Nếu cập nhật từ phiên bản chưa bảo vệ trang, hãy lưu cài đặt một lần để các trang có sẵn cũng được bảo vệ.

Các ô có dấu **\*** là bắt buộc; trang báo còn thiếu gì và viền đỏ ô chưa điền.

1. **Thêm khoản mua** ở mục **Khoản mua chưa chốt**: chọn ngày, nhập món hoặc nơi mua, chọn người trả, nhập số tiền (yên, số nguyên) và bỏ đánh dấu người không dùng món đó. Giá chưa gồm thuế thì điền mức thuế vào **Thuế %** (số nguyên, ví dụ 8 hoặc 10); trang hiện số sau thuế (bỏ phần lẻ) và tên món có thêm ghi chú như `(¥1,234 + 8%: ¥98)`. Món có giảm giá (値引) thì điền phần trăm vào **Giảm %**: ô **Tiền giảm ¥** tự điền giá × phần trăm, bỏ phần lẻ. Hoá đơn in số khác thì gõ đúng số đó vào (chỉ cần nhỏ hơn giá món); xoá trắng ô thì quay về số tự tính. Tiền giảm được trừ trước khi tính thuế, và tên món có thêm ghi chú như `(¥299 − 20%: ¥59)`. Bấm **Thêm**.
   - **Nhập cả hoá đơn…** thêm nhiều món của cùng một hoá đơn một lần, chung ngày và người trả. Nhập giá trước thuế, giảm giá nếu có (phần trăm, và số yên nếu hoá đơn in số khác), thuế % (bỏ trống là đã gồm thuế) và người dùng của từng món. Giảm giá được trừ khỏi từng món trước; thuế tính trên giá sau giảm, giống cách siêu thị ở Nhật tính. Giống hoá đơn ở Nhật, thuế được tính một lần cho mỗi mức trên tổng các món của mức đó (bỏ phần lẻ), rồi chia cho từng món theo tỉ lệ giá, nên tổng các món luôn khớp với hoá đơn. Hoá đơn in số thuế khác (ví dụ cửa hàng làm tròn lên) thì sửa ô thuế của mức đó; số này phải gần số app tính. Mỗi món được lưu thành một dòng riêng, đã gồm thuế. Một hoá đơn có tối đa 30 món, và tối đa ¥10,000,000 trước thuế cho mỗi mức thuế.
   - **Đọc ảnh hoá đơn…** (xem _Đọc ảnh hoá đơn_) điền sẵn form từ ảnh: tên món, giá, giảm giá và ngày. Lúc này chưa lưu gì. Hãy đối chiếu từng món với hoá đơn, bỏ đánh dấu người không dùng rồi bấm **Lưu hoá đơn**. Trang so tổng tính ra với 合計 mà Gemini đọc được và cảnh báo nếu lệch; vì cả hai đều do Gemini đọc, khớp rồi vẫn cần tự đối chiếu với hoá đơn. Những gì không xếp được, như phiếu giảm giá hay giảm giá cả hoá đơn, hiện bằng chữ đỏ với nhãn **Gemini ghi chú (chưa kiểm tra)**: đây là chữ Gemini viết, không phải thông báo của app, và chữ in trên hoá đơn có thể khiến nó viết sai. Thuế không đọc từ ảnh, vì mỗi siêu thị in một kiểu: ô **Thuế cả hoá đơn %** (mặc định 8, bỏ trống nếu giá đã gồm thuế) đặt thuế cho mọi món, kể cả các món điền từ ảnh. Món nào bạn sửa ô **Thuế %** thì giữ mức riêng khi đổi thuế cả hoá đơn, ví dụ đồ ăn 8%, đồ dùng 10%; sửa về bằng mức chung thì món đó lại đi theo.
2. **Xoá khoản nhập nhầm** bằng nút **✕** ở dòng đó, rồi bấm **Xoá** để xác nhận. Kỳ đã chốt thì không xoá được khoản mua của kỳ đó nữa.
3. **Xem kết quả** ở mục **Kết quả**: số dư của từng người và các lệnh chuyển cần làm để cân bằng. **Chi tiết từng người** có mỗi người một danh sách, bấm để mở: mọi khoản mua của kỳ kèm phần của người đó, khoản người đó không dùng bị gạch ngang.
4. **Ghi từng lần chuyển** sau khi đã chuyển tiền: bấm **Đã chuyển** cạnh lệnh đó, sửa số tiền nếu đã chuyển số khác, rồi bấm **Ghi đã chuyển**. Lần chuyển không có trong danh sách (ví dụ chuyển nhầm người) thì ghi bằng **Ghi một lần chuyển khác…**. Các lần đã ghi hiện ở **Đã chuyển kỳ này**; ghi nhầm thì bấm **Hoàn tác**.
5. **Chốt sổ** bằng nút **Chốt sổ** khi không còn lệnh chuyển nào. Kiểm tra các lần chuyển liệt kê trong hộp xác nhận rồi bấm **Chốt sổ** lần nữa. Kỳ này được chuyển vào **Lịch sử chốt sổ** và kỳ mới bắt đầu với phần lẻ được giữ lại. Trang web hiện 3 lần chốt gần nhất, mới nhất trước; các lần cũ hơn xem trong trang "Lịch sử chốt" và "Chi tiêu - <tên>" của sheet.
6. **Xem lại chi tiêu của từng người** ở trang "Chi tiêu - <tên>" trong sheet: mỗi lần chốt một khối, mới nhất ở trên, liệt kê các khoản người đó dùng, phần của từng khoản và tổng. Mỗi khối là một nhóm hàng của Sheets: dòng "Chốt sổ" kèm tổng luôn hiện, bấm nút **+**/**−** cạnh dòng đó để mở hoặc đóng phần chi tiết. Mỗi lần chốt thêm khối của nó lên đầu, mở khối đó và đóng khối ngay trước; các khối khác giữ nguyên mở hay đóng như bạn để. Cột G (ẩn) giữ mã của từng lần chốt để app biết trang đã có những lần chốt nào. Khi đổi tên, khi trang bị thiếu hay ghi dở, hoặc lần chốt đầu tiên sau khi cập nhật, app viết lại cả trang từ "Lịch sử chốt" và chỉ mở khối mới nhất, nên trang có cả các lần chốt từ trước khi có tính năng này và tự đổi tên theo.
7. **Cài đặt** ở cuối trang dùng để đổi tên, và đổi số người khi sổ còn trống. Bước làm tròn chỉ đổi được ở ô B4 trang "Cài đặt" trong sheet; nên đổi ngay sau khi chốt sổ, lúc chưa có lần chuyển nào được ghi.

Trang tự tải lại dữ liệu khi bạn quay lại tab. Bấm **Tải lại** để tải bất cứ lúc nào. Nếu trong lúc đó có người khác vừa thay đổi dữ liệu, app từ chối lần ghi, báo lỗi và tải số mới; xem lại rồi làm lại. Mỗi lần lưu mất vài giây, chốt sổ lâu hơn, vì mỗi bước là một lần gọi Google Sheets; mỗi thao tác app chỉ đọc mỗi trang một lần để rút ngắn thời gian này.

## Phát triển

Cần Node.js 22 trở lên.

```bash
npm ci
npm run check   # ESLint, kiểm tra Prettier và chạy test
```

Các test trong [`tests/`](tests) chạy `src/Code.js` trên một bản giả lập Google Sheets trong bộ nhớ. Trong đó có một lượt chạy 300 lần chốt sổ, so từng phần lẻ với một sổ tính bằng phân số chính xác, và các test đếm số lần gọi và số lần đọc Google Sheets của từng thao tác.

CI chạy các bước kiểm tra này ở mỗi pull request và mỗi lần push lên `main`, còn CodeQL quét code để tìm lỗi bảo mật.

Dán cả `src/appsscript.json` (xem _Kiểm tra ai xem được dữ liệu_); nếu dùng [clasp](https://github.com/google/clasp) thì file này được đẩy lên cùng code. Không commit `.clasp.json`; file này đã có trong `.gitignore`.

## Lưu ý

Phần lớn các điểm dưới đây chỉ liên quan khi có người sửa tay trong sheet.

- Không sửa tay phần lẻ, phiên bản dữ liệu hay ô lần chốt đang ghi trong trang "Cài đặt" khi app đang được dùng.
- Thêm khoản mua qua app. Dòng gõ tay vào trang "Khoản mua" không có ID, nên app sẽ cảnh báo và không cho chốt cho đến khi xoá dòng đó.
- Ghi lần chuyển cũng qua app. Dòng `pay:` bị sửa tay đến mức không khớp với ID sẽ báo lỗi và chặn chốt sổ cho đến khi xoá.
- Dòng bị chép có cùng ID với dòng gốc nên cả hai cùng báo lỗi. App không biết dòng nào là thật nên không xoá dòng nào, kể cả khi dòng được chép đúng lúc app đang xoá: hãy xoá dòng thừa ngay trong trang "Khoản mua".
- Không chèn, xoá hay di chuyển cột trong trang "Khoản mua", và không đổi tên 3 trang. Các cột "… dùng" phải luôn là mỗi người một cột, bắt đầu từ cột F (F–H với 3 người, F–K với 6 người); nếu cột bị lệch, hai cột bị đổi chỗ, hoặc mất một trang khi sổ đã được dùng, app dừng và báo lỗi thay vì chia sai. Đổi chỗ hai tên bằng tay trong trang "Cài đặt" cũng vậy: hãy hoàn tác, và đổi tên trên web app. Cột A–G của trang "Lịch sử chốt" cũng vậy: chốt sổ kiểm tra các cột này trước khi đổi bất cứ gì. Để trống cột ngay sau cột "… dùng" cuối cùng; ghi chú ở các cột xa hơn của "Khoản mua" và sau cột H của "Lịch sử chốt" được bỏ qua.
- Ở sổ khác 3 người, dòng 11–17 của trang "Cài đặt" lưu số người, tên và phần lẻ của người 4 đến 6. Không sửa tay số người ở ô B11: app sẽ dừng và báo lỗi khi số này không khớp với các cột.
- Tên mọi người phải khác nhau và dài tối đa 30 ký tự. Tên dài hơn gõ tay vào trang "Cài đặt" làm app dừng và báo lỗi cho tới khi sửa ô đó cho ngắn lại.
- Ô người trả và ô số tiền phải là số. Ô bị sửa thành chữ, ngày tháng hay giá trị ô đánh dấu sẽ báo lỗi ở dòng đó.
- Phải ghi đủ mọi lần chuyển mới chốt được, nên kỳ chỉ đóng khi mọi người đã chuyển xong. Mỗi kỳ chứa được khoảng 300 khoản mua; quá mức đó app sẽ yêu cầu ghi các lần chuyển và chốt sổ trước khi thêm khoản mới.
- Không sửa các trang "Chi tiêu - <tên>"; app sẽ ghi đè. Trang trùng tên do bạn tự tạo (có nội dung và ô A1 không bắt đầu bằng "Chi tiêu của") thì app bỏ qua, không cập nhật, và trang web hiện cảnh báo nêu tên trang đó. Trang trùng tên mà còn trống thì app ghi vào và đặt bảo vệ. Tên sửa tay trong trang "Cài đặt" sẽ có trang chi tiêu mới, trang cũ vẫn còn cho tới khi bạn xoá. Trang của người đã rời sổ cũng vậy; sau này có người mới hay tên mới trùng với nó thì app dùng lại và ghi mới trang đó. Trong lúc đổi tên, có thể thoáng thấy trang tên "~Đang đổi tên …"; nếu Google dừng app đúng lúc đó, mở web app là việc đổi tên được làm nốt.
- Mỗi dòng trong "Lịch sử chốt" lưu các khoản mua của lần chốt đó dạng JSON ở cột G, để kiểm tra lại hoặc khôi phục. Các lần chuyển đã ghi nằm cùng danh sách với cùng các trường: `id` bắt đầu bằng `pay:`, `p` là người chuyển, `a` là số tiền, người nhận là người duy nhất có giá trị `false` trong `ex`. Khi cộng chi tiêu thì bỏ các dòng này ra. Lịch sử phiên bản của Google Sheets (Tệp → Lịch sử phiên bản) cũng ghi lại mọi thay đổi.
- Không đưa URL web app, ID của bảng tính hay dữ liệu chi tiêu vào repo này.

## Đóng góp

Commit message, tên nhánh và pull request theo quy ước trong [CONTRIBUTING.md](CONTRIBUTING.md) (tiếng Anh).

## Bảo mật

Xem [SECURITY.md](SECURITY.md).

## Giấy phép

[MIT](LICENSE)
