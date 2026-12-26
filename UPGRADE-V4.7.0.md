# Redfinger Custom API V4.7.0 — Key Management Edition

## Giao diện
- Dashboard chỉ tập trung quản lý key truy cập.
- Giao diện đen, xanh lá đậm, điểm nhấn đỏ/vàng; responsive cho điện thoại và máy tính.
- Tạo key, sao chép key mới, tìm kiếm, lọc trạng thái, thống kê, xuất CSV metadata và thu hồi key.
- Không hiển thị key thô hoặc hash trong danh sách/CSV.

## API và dữ liệu
- Giữ các endpoint API và cấu trúc Supabase hiện có để tương thích.
- Không tự chạy SQL, không xóa bảng hoặc dữ liệu.
- Vẫn cần schema `supabase/schema.sql` được áp dụng trên đúng dự án Supabase.
- `ADMIN_TOKEN`, `ACCESS_CODE`, `SUPABASE_SERVICE_ROLE_KEY` chỉ cấu hình trong Render Environment; không đưa vào GitHub.

## Triển khai
1. Giải nén ZIP.
2. Đưa toàn bộ mã nguồn lên repository/backend Render đang dùng.
3. Giữ nguyên các biến môi trường hiện có; không thay khóa bí mật.
4. Kiểm tra `CORS_ORIGIN` có origin website frontend chính xác.
5. Chờ deploy xong rồi mở `/index.html`, nhập URL API nếu dashboard được host riêng, sau đó đăng nhập bằng `ADMIN_TOKEN`.
6. Nếu login vẫn báo lỗi thiếu bảng `sessions`, áp dụng schema chính thức trong `supabase/schema.sql` sau khi xem xét; không chạy migration phá hủy.

## Giới hạn
Đây là công cụ quản lý key/metadata độc lập, không phải phần mềm chính thức của cơ quan nhà nước và không kết nối/điều khiển dịch vụ cloud-phone của bên thứ ba.
