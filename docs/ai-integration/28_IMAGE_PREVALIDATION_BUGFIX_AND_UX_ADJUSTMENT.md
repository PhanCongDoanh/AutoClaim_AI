# 28. BÁO CÁO FIX BUG TRÙNG LẶP CHECK-IN & ĐIỀU CHỈNH NGHIỆP VỤ CHECK-IN / CHECK-OUT UX

## 1. PHÂN TÍCH NGUYÊN NHÂN GỐC CỦA BUG "TRÙNG LẶP TẠI VỊ TRÍ 2"

### 1.1. Hiện tượng
- Frontend hiển thị 8/8 góc đạt, có tick xanh và trạng thái "Đạt chuẩn".
- Khi bấm "Xác nhận cho thuê", hệ thống báo lỗi 422:
  `"Check-in thất bại: Bộ ảnh Check-in có ảnh trùng lặp tại vị trí 2. Mỗi góc xe phải là ảnh chụp riêng biệt."`

### 1.2. Root Cause tại Backend & Frontend
1. **Sai lệch chỉ số (Index Misalignment) trong `InspectionServiceImpl.java`:**
   - Bộ ảnh Check-in gồm 10 ảnh:
     - `images.get(0)`: `CCCD_FRONT` (Mặt trước CCCD)
     - `images.get(1)`: `CCCD_BACK` (Mặt sau CCCD)
     - `images.get(2..9)`: `ANGLE_1` đến `ANGLE_8` (8 góc xe)
   - Vòng lặp cũ duyệt từ `i = 0` đến `images.size() - 1`:
     ```java
     String hash = computeSha256(images.get(i));
     if (!hash.isEmpty() && !seenHashes.add(hash)) {
         throw new ValidationFailedException(
             "Bộ ảnh Check-in có ảnh trùng lặp tại vị trí " + (i + 1) + ". Mỗi góc xe phải là ảnh chụp riêng biệt.",
             "DUPLICATE_IMAGE_BATCH",
             Map.of("duplicateIndex", i)
         );
     }
     ```
   - Khi nhân viên tải cùng một ảnh giả định/file test cho cả hai mặt CCCD (hoặc nếu CCCD mặt sau trùng với mặt trước), vòng lặp dừng ở `i = 1`, in ra `vị trí 2` (tức `CCCD_BACK`), nhưng thông báo lỗi lại gán nhãn sai là `"Mỗi góc xe phải là ảnh chụp riêng biệt."`.
2. **Thiếu cơ chế đánh dấu slot lỗi trên Frontend:**
   - Backend trước đây chỉ ném `duplicateIndex: i` chung chung mà không trả về mã góc xe `angleCode` trong `invalidAngles`.
   - Frontend không nhận diện được slot nào bị từ chối nên không hạ tick xanh, dẫn đến việc người dùng nhìn thấy 8/8 góc vẫn xanh trong khi hệ thống từ chối submit.
3. **Hiện tượng ảnh thị giác tương đồng (ANGLE_2 vs ANGLE_8):**
   - Đã kiểm tra pHash/dHash trên 8 ảnh thực tế `D:\testcar\BEFORE`:
     - `ANGLE_2` (`8_front_left.jpg`) vs `ANGLE_8` (`2_front_right.jpg`): khoảng cách Hamming dHash là **27**, pHash là **22** (ngưỡng trùng lặp thị giác $\le 4$).
     - Hai góc này hoàn toàn khác biệt về mặt giải phẫu xe (trái vs phải) và không bị thuật toán hash đánh đồng là ảnh trùng.

---

## 2. CÁC ĐIỀU CHỈNH ĐÃ THỰC HIỆN

### 2.1. Backend (`InspectionServiceImpl.java`)
1. **Tách biệt kiểm tra CCCD:**
   - So sánh trực tiếp SHA-256 giữa `CCCD_FRONT` và `CCCD_BACK`.
   - Nếu trùng lặp, trả về mã lỗi `DUPLICATE_CCCD_IMAGE` với thông báo:
     `"Ảnh CCCD mặt sau bị trùng lặp với mặt trước. Vui lòng chụp rõ hai mặt thẻ riêng biệt."`
     và chi tiết `invalidAngles: { "CCCD_BACK": { "errorCode": "DUPLICATE_IMAGE", "message": "Ảnh CCCD mặt sau bị trùng lặp với mặt trước." } }`.
2. **Kiểm tra trùng lặp 8 góc xe theo cặp (Pairwise Matching):**
   - Duyệt các ảnh góc xe (index 2..9).
   - Khi phát hiện ảnh trùng lặp, truy vết chính xác góc xe đã dùng ảnh này trước đó và ánh xạ sang tên tiếng Việt:
     `"Ảnh này đã được sử dụng tại [Tên góc]. Vui lòng chụp ảnh khác."`
   - Trả về mã góc bị lỗi trong `invalidAngles` (ví dụ: `invalidAngles: { "ANGLE_8": { ... } }`).
3. **Phân định rõ Check-in vs Check-out:**
   - **Check-in:** Không bắt buộc đối chiếu homography hay so sánh độ lệch 20% với ảnh demo. Chỉ kiểm tra độ nét, độ sáng, độ phân giải và nhận diện đúng góc chụp.
   - **Check-out:** Đối chiếu trực tiếp với ảnh đã lưu lúc Check-in của cùng booking. Bắt buộc kiểm định SIFT/RANSAC alignment deviation $\le 20.00\%$.

### 2.2. AI Service (`app.py` & `detector.py`)
1. `validate_slot_endpoint` cho phép `reference_image` là tùy chọn (`UploadFile | None = File(None)`).
2. `validate_slot_pipeline`:
   - Nếu `inspection_type == "CHECK_IN"`: Không yêu cầu `reference_bytes`, chỉ thực hiện Quality Check & Viewpoint Detection. Trả về `valid: true, message: "Đạt chuẩn"`.
   - Nếu `inspection_type == "CHECK_OUT"`: Yêu cầu bắt buộc `reference_bytes` (ảnh giao xe). Thực hiện Alignment Homography & Deviation Gate ($\le 20.00\%$).

### 2.3. Frontend Hook & Components
1. **`usePhotoCapture.ts`:**
   - Thêm tính toán SHA-256 ngay phía client (`crypto.subtle.digest`).
   - Kiểm tra chống trùng lặp ngay khi chọn ảnh, hiển thị lỗi tức thì nếu nhân viên chọn nhầm file đã có ở slot khác.
   - Bổ sung hàm `invalidateSlots(invalidAnglesMap)`: Khi Backend trả lỗi 422, tự động gỡ tick xanh của slot bị lỗi, chuyển trạng thái sang `INVALID`, hiển thị thông báo lỗi chi tiết, giảm số góc đạt (`countReady`), và vô hiệu hóa nút submit.
2. **`PhotoCaptureBox.tsx`:**
   - **Check-in:** Loại bỏ hoàn toàn thumbnail nhỏ ở góc dưới. Khi slot trống, hiển thị ảnh demo đúng góc chụp từ `frontend/src/assets/demo-angles/` kèm nhãn `"Ảnh mẫu hướng dẫn"` và nút `"Chọn hoặc Chụp ảnh"`. Khi có ảnh, hiển thị preview ảnh thực tế.
   - **Check-out:** Giữ thumbnail nhỏ ở góc dưới mang nhãn `"Ảnh giao xe"`, có thể bấm vào để phóng to (modal dialog) đối chiếu chi tiết.
   - **TUÂN THỦ TRIỆT ĐỂ YÊU CẦU UX:** Loại bỏ hoàn toàn các thông số kỹ thuật (độ lệch %, inliers, homography). Chỉ hiển thị các trạng thái ngắn gọn, thân thiện: `"Đang kiểm tra góc chụp..."`, `"Đạt chuẩn"`, `"Sai góc chụp. Vui lòng chụp đúng [Tên góc]."`, `"Ảnh chụp chưa khớp với ảnh lúc giao xe. Vui lòng căn chỉnh và chụp lại."`, `"Ảnh này đã được sử dụng tại [Tên góc]. Vui lòng chụp ảnh khác."`.
3. **Copywriting chuẩn hóa:**
   - Check-in: `"Khi bấm Xác nhận cho thuê, 8 ảnh hợp lệ sẽ được lưu làm bộ ảnh gốc của phiên thuê."`
   - Check-out: `"Khi bấm Gửi AI kiểm tra hư hại, hệ thống sẽ đối chiếu ảnh nhận lại xe với ảnh lúc giao xe để phát hiện hư hỏng mới."`

---

## 3. KẾT QUẢ KIỂM THỬ THỰC TẾ

| Kịch bản kiểm thử | Kỳ vọng | Kết quả thực tế | Trạng thái |
| :--- | :--- | :--- | :--- |
| **8 cặp ảnh thực tế (BEFORE vs AFTER)** | Deviation $\le 20.0\%$, tất cả góc đạt | Max deviation 5.8% (ANGLE_8), 100% hợp lệ | **PASS** |
| **Check-in không cần ảnh tham chiếu** | Chỉ kiểm tra góc và chất lượng ảnh | Status 200, valid=True, deviation=None | **PASS** |
| **Kiểm tra Viewpoint Mismatch** | Nhận diện Đuôi xe khi chụp ANGLE_1 | valid=False, code=WRONG_VIEWPOINT, message báo rõ | **PASS** |
| **Trùng lặp CCCD 2 mặt** | Báo lỗi rõ ràng mặt sau trùng mặt trước | Status 422, DUPLICATE_CCCD_IMAGE, slot CCCD_BACK | **PASS** |
| **Trùng lặp góc xe (ANGLE_8 trùng ANGLE_2)** | Định danh đúng ANGLE_8 và nêu rõ đã dùng tại ANGLE_2 | Status 422, invalidAngles: ANGLE_8, message chuẩn | **PASS** |
| **Sai góc chụp lúc Submit** | Gate từ chối commit | Status 422, VALIDATION_FAILED, slot ANGLE_1 | **PASS** |
| **Frontend TypeScript Build** | `npm run build` không có lỗi | Build thành công trong 3.0s | **PASS** |
| **Frontend Linting** | `npx oxlint` | 0 errors, 0 warnings | **PASS** |
| **Unit Test Suite AI Service** | 14 test cases trong `test_validation.py` | 14/14 tests OK (12.9s) | **PASS** |
