# Cầu nối Máy chấm công ZKTeco (LAN) → Phần mềm nhân sự Alpha Books

Công cụ này chạy trên một máy tính Windows trong mạng LAN công ty, kết nối trực tiếp tới máy chấm công ZKTeco qua cổng `4370` (không cần Ronald Jack Pro) và đẩy dữ liệu lên phần mềm nhân sự trên Cloudflare (`POST /api/sync/cham-may`).

## 1. Chuẩn bị trên Phần mềm nhân sự
1. Vào **Quản lý → Cài đặt → Kết nối phần mềm**, lấy **Mã kết nối (`sync_key`)** và địa chỉ web HRM (`hrm_url`).
2. Trong danh sách nhân viên, đảm bảo cột **Mã chấm công** khớp với **User ID** trên máy ZKTeco (hoặc đặt trùng `Mã NV`).

## 2. Cấu hình `config.json`
Mở file `config.json` nằm cùng thư mục với `AlphaBooks-ZKTeco-Bridge.exe` và điền:
- `hrm_url`: Địa chỉ web HRM (ví dụ `https://quan-ly-nhan-su.xxx.workers.dev`)
- `sync_key`: Mã kết nối (`QTT-...`)
- `machines[0].ip`: IP tĩnh của máy chấm công ZKTeco trong mạng LAN (ví dụ `192.168.1.201`)
- `machines[0].port`: Mặc định `4370`

## 3. Cách chạy
- **Chạy 1 lần (hoặc bấm tay khi cần):**
  Double-click `AlphaBooks-ZKTeco-Bridge.exe` (hoặc chạy `AlphaBooks-ZKTeco-Bridge.exe --once`).
- **Chạy tự động liên tục mỗi 5 phút:**
  Chạy `AlphaBooks-ZKTeco-Bridge.exe --loop`, hoặc tạo **Windows Task Scheduler** chạy `AlphaBooks-ZKTeco-Bridge.exe --once` mỗi 5–15 phút.
- Xem nhật ký chạy tại file `zk_bridge.log` cùng thư mục.
