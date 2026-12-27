# AI Debate Relay v0.1.0

Extension Chrome/Edge chuyển câu trả lời cuối của một AI sang AI khác, bọc thêm
vai phản biện + số vòng, rồi điền sẵn (mặc định) hoặc tự bấm gửi. Hỗ trợ vòng
thảo luận tự động luân phiên nhiều AI, có nút dừng và nhật ký.

Trang nhận diện sẵn: ChatGPT, Gemini, Claude, AI Gachon (gcai.gachon.ac.kr).
Trang lạ: dùng nút "Chọn ô nhập / nút gửi / vùng trả lời" trong panel, click
vào đúng phần tử, lựa chọn lưu theo tên miền.

## Cài đặt (Chrome hoặc Edge, 2 phút)

1. Giải nén file zip này ra một thư mục cố định, vd `Documents\ai-debate-relay`.
2. Mở `chrome://extensions` (Edge: `edge://extensions`), bật **Developer mode**.
3. Bấm **Load unpacked**, chọn thư mục vừa giải nén.
4. Ghim icon extension, bấm vào icon để mở side panel.
5. Mở 2 tab AI trong **cùng trình duyệt đó**, đăng nhập sẵn. Nếu tab AI đã mở
   từ trước khi cài extension, hãy tải lại trang (F5).
6. Trong panel bấm **Làm mới danh sách**, kiểm tra mỗi tab hiện
   "✓ thấy ô nhập".

## Dùng thử an toàn trước (bán tự động)

1. Hỏi AI A một câu, chờ trả lời xong.
2. Trong panel: Từ AI = A, Sang AI = B, vai = Phản biện,
   **không** tick "Tự bấm gửi".
3. Bấm "Chuyển câu trả lời cuối sang →", sang tab B kiểm tra nội dung đã điền.
4. Ổn thì bạn tự bấm gửi ở tab B. Lần sau mới tick tự gửi nếu muốn.

## Thảo luận tự động

Nhập chủ đề, chọn số vòng (khuyên 3), bấm Bắt đầu. Tool gửi chủ đề cho AI đầu
tiên trong danh sách, chờ trả lời xong (nội dung đứng yên + hết nút Stop),
chuyển sang AI tiếp theo kèm yêu cầu phản biện, lặp đến hết vòng.
Nút **Dừng** có hiệu lực sau lượt hiện tại. Tool tự dừng nếu AI trả lời trùng
hệt lượt trước, ô nhập đích đang có chữ nháp, hoặc chờ quá 5 phút một lượt.

## Test không cần đăng nhập AI thật

Chạy trong thư mục extension: `python -m http.server 8766`
Mở 2 tab `http://127.0.0.1:8766/mock-ai.html`, panel sẽ nhận diện 2 tab
"AI (generic)". Thử chuyển tay và thảo luận tự động 2 vòng với AI giả lập.

## Giới hạn đã biết (v0.1)

- Chỉ nối các tab trong **cùng một trình duyệt**. Extension không tự nói
  chuyện xuyên Chrome ↔ Edge ↔ CloakBrowser được; muốn vậy cần thêm một
  relay server chạy local (127.0.0.1) làm cầu nối, đó là bước v0.2 nếu cần.
- Selector của từng trang AI có thể đổi khi trang cập nhật giao diện; khi đó
  dùng nút "Chọn..." để chỉ định lại, không cần sửa code.
- Chưa kiểm chứng trên Windows/trang AI thật trong phiên đăng nhập của bạn;
  mới kiểm tra cú pháp và logic trong môi trường Muse.
- Tôn trọng điều khoản và giới hạn tốc độ của từng trang AI: để số vòng nhỏ,
  dùng bán tự động khi chưa tin tưởng, không dùng để spam.
- Tool không có tính năng né phát hiện/humanize; nó chỉ điền chữ và bấm nút
  gửi như thao tác bạn tự làm, trong trình duyệt của bạn.

## Checklist nghiệm thu 10 phút

- [ ] Cài unpacked không báo lỗi, panel mở được.
- [ ] 2 tab mock AI hiện trong danh sách, đều "✓ thấy ô nhập".
- [ ] Chuyển tay mock A → mock B (không tick tự gửi): ô nhập B có nội dung bọc vai phản biện.
- [ ] Tick tự gửi, chuyển tiếp: B nhận và trả lời giả lập.
- [ ] Thảo luận tự động 2 vòng trên mock chạy hết, nhật ký ghi đủ lượt.
- [ ] Thử 1 cặp AI thật bán tự động, kiểm tra nội dung điền đúng trước khi gửi.
- [ ] Nếu trang thật nhận diện sai: dùng nút "Chọn..." rồi thử lại, ghi lại trang nào sai để sửa adapter.
