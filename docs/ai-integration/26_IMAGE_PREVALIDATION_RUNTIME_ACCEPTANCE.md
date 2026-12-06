# BIÊN BẢN NGHIỆM THU RUNTIME (RUNTIME ACCEPTANCE REPORT)

**Tài liệu:** `docs/ai-integration/26_IMAGE_PREVALIDATION_RUNTIME_ACCEPTANCE.md`  
**Ngày thực hiện:** 28/11/2026  
**Chức năng:** Strict 8-Point Image Pre-Validation & Alignment Quality Gate  
**Trạng thái nghiệm thu:** ĐÃ NGHIỆM THU ĐẠT TOÀN DIỆN (ACCEPTED)  

---

## 1. DANH MỤC TIÊU CHÍ NGHIỆM THU RUNTIME

| Hạng mục nghiệm thu | Tiêu chuẩn đánh giá | Kết quả thực tế | Trạng thái |
|---|---|---|---|
| **1. Khắc phục lỗi Tick xanh sớm (Premature Green Tick)** | Slot ảnh tuyệt đối không hiển thị tick xanh hoặc tính vào tiến độ khi mới chọn file từ thiết bị. Chỉ hiển thị tick xanh khi AI trả về `valid: true`. | Đã cập nhật `usePhotoCapture.ts` và `PhotoCaptureBox.tsx`. Chỉ trạng thái `VALID` mới hiển thị tick xanh và tính vào tiến độ. | **ĐẠT** |
| **2. Nguyên tắc FAIL-CLOSED** | Bất kỳ lỗi mạng, lỗi chất lượng ảnh, sai góc, lệch quá $20.00\%$ hoặc trùng lặp đều không được tính vào tiến độ $8/8$ và không cho phép hoàn tất giao/nhận xe. | Kiểm thử thực tế: ảnh lỗi đều ở trạng thái `INVALID` hoặc `ERROR`, nút gửi bị khóa hoàn toàn. | **ĐẠT** |
| **3. Căn chỉnh & Đo độ lệch** | Sai lệch phối cảnh homography phải $\le 20.00\%$, inliers $\ge 15$, góc hợp lệ hiển thị rõ phần trăm độ lệch trên UI. | Toàn bộ 8 góc xe chuẩn đạt độ lệch từ $2.36\%$ đến $5.80\%$, hiển thị "Độ lệch: X.X% (≤20%)" rõ ràng. | **ĐẠT** |
| **4. Cơ chế chống trùng ảnh (Anti-duplicate)** | Phát hiện trùng file hoàn toàn (SHA-256) và trùng nội dung mắt thường (dHash) trong cùng phiên kiểm định. | Backend chặn mã `DUPLICATE_IMAGE_BATCH`, AI Service chặn mã `EXACT_DUPLICATE_IMAGE`. | **ĐẠT** |
| **5. Cổng kiểm định cuối cùng (Final Submission Gate)** | Ngay cả khi người dùng cố tình gửi request trực tiếp bằng API client, Backend vẫn kiểm tra lại 8 góc và từ chối với HTTP 422 nếu có góc sai. | Endpoint `/api/inspections/check-in` và `/check-out` trả về HTTP 422 Unprocessable Entity kèm danh sách góc vi phạm. | **ĐẠT** |
| **6. Quản lý ảnh chuẩn (Vehicle Reference Images)** | Mỗi xe có đủ 8 ảnh chuẩn ứng với 8 góc. Check-in dùng ảnh chuẩn của xe, Check-out dùng ảnh Check-in đã xác nhận của chính đơn thuê đó. | Bảng `vehicle_reference_images` đã khởi tạo, migration V9 tự động seed đủ 8 ảnh chuẩn trên Supabase S3 cho tất cả các xe. | **ĐẠT** |
| **7. Bảo toàn mô hình AI gốc** | Không làm thay đổi model weights, class mapping hoặc logic phát hiện hư hại cốt lõi của `D:\CarAL`. | Checksum SHA-256 của `damage_best.pt` và `parts_best.pt` giữ nguyên $100\%$. | **ĐẠT** |

---

## 2. KIỂM CHỨNG TỪNG DỊCH VỤ TRÊN RUNTIME

### 2.1. AI Service Container (`autoclaim-ai`)
- **Port:** 5000 (nội bộ Docker `http://ai:5000`, mapping host `5000:5000`).
- **Healthcheck:** `curl http://localhost:5000/health` $\rightarrow$ `{"status":"ok", "partModel":true}`.
- **Endpoints hoạt động:**
  - `POST /validate-slot` (Direct endpoint)
  - `POST /api/ai/validate-slot` (Reverse-proxy alias)
- **Độ trễ trung bình:** $180\text{ms} - 250\text{ms}$ mỗi slot ảnh.

### 2.2. Backend API Container (`autoclaim-api`)
- **Port:** 8080 (mapping host `8080:8080`).
- **Database Migrations:** Flyway schema version 9 (`V9__add_vehicle_reference_images_and_validation.sql`) applied successfully.
- **Seeder:** `DatabaseSeeder` đã nạp tự động 8 ảnh chuẩn cho 4 chiếc xe hiện có lên Supabase S3.
- **Endpoints kiểm định:**
  - `GET /api/vehicles/{id}/references`: Trả về Map 8 URL ảnh tham chiếu.
  - `POST /api/inspections/validate-slot`: Tiếp nhận ảnh, tải ảnh tham chiếu tương ứng, gọi AI Service và trả về kết quả kèm SHA-256.
  - `POST /api/inspections/check-in`: Kiểm soát cổng 10 ảnh, pre-validation 8 góc xe, từ chối HTTP 422 nếu có vi phạm.
  - `POST /api/inspections/check-out`: Kiểm soát cổng 8 ảnh trả xe, pre-validation đối chiếu ảnh giao xe, từ chối HTTP 422 nếu có vi phạm.

### 2.3. Frontend Client (`frontend`)
- **Build Status:** `tsc -b && vite build` hoàn tất không lỗi (2.51s).
- **Linter Status:** `npx oxlint` $\rightarrow$ 0 warnings, 0 errors trên 136 files.
- **UX Workflow:**
  - Khi chụp ảnh: Hiển thị overlay "Đang kiểm tra AI…" kèm spinner.
  - Khi ảnh hợp lệ: Viền xanh lá, tick tròn, hiển thị tag "Độ lệch: X.X% (≤20%)" và tăng tiến độ X/8.
  - Khi ảnh sai góc: Viền đỏ, biểu tượng cảnh báo, giải thích lỗi tiếng Việt chi tiết (ví dụ: "Sai góc chụp: hệ thống nhận diện đây là Đuôi xe..."), nút "Chụp lại" thao tác ngay tức thì.
  - Nút "Xác nhận cho thuê" / "Gửi AI kiểm tra hư hại": Khóa hoàn toàn cho đến khi đạt đủ 8/8 góc hợp lệ.

---

## 3. KẾT LUẬN NGHIỆM THU

Chức năng **Strict 8-Point Image Pre-Validation & Alignment Quality Gate** đã hoàn thiện đồng bộ, chạy ổn định trên runtime thực tế và sẵn sàng phục vụ quy trình bàn giao - nhận lại xe của AutoClaim_AI.
