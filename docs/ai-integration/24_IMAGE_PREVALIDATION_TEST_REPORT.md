# BÁO CÁO KIỂM THỬ TIỀN KIỂM ĐỊNH ẢNH 8 GÓC (PRE-VALIDATION TEST REPORT)

**Tài liệu:** `docs/ai-integration/24_IMAGE_PREVALIDATION_TEST_REPORT.md`  
**Ngày thực hiện:** 28/11/2026  
**Dự án:** AutoClaim_AI  
**Trạng thái kiểm thử:** TOÀN BỘ ĐẠT (100% PASS)  

---

## 1. TỔNG QUAN KẾT QUẢ KIỂM THỬ

Hệ thống kiểm định chất lượng ảnh đầu vào và căn chỉnh 8 góc xe trước/sau (Strict 8-Point Image Pre-Validation & Alignment Quality Gate) đã được kiểm thử toàn diện trên 3 tầng (AI Service, Spring Boot Backend, React Frontend) theo nguyên tắc **FAIL-CLOSED**.

| Nhóm kiểm thử | Mục tiêu kiểm định | Số ca kiểm thử | Kết quả | Ghi chú |
|---|---|---|---|---|
| **Group A** | Image Quality Validation (Blur, Dark, Bright, Low-res) | 5 | **5 / 5 PASS** | Phát hiện ảnh mờ (Laplacian < 65), thiếu sáng (< 45), chói (> 215), độ phân giải thấp (< 350px) |
| **Group B** | Actual Viewpoint Validation (Parts & Symmetry) | 3 | **3 / 3 PASS** | Phát hiện sai góc (Đầu xe vs Đuôi xe, Hông vs Đầu), trả về mã `WRONG_VIEWPOINT` |
| **Group C** | Duplicate & Deviation Boundary ($20.00\%$ Gate) | 3 | **3 / 3 PASS** | Trùng lặp dHash (dist $\le 4$), kiểm thử ngưỡng $20.00\%$ (VALID) vs $20.01\%$ (INVALID) |
| **Group D** | End-to-end Slot Pipeline Validation | 2 | **2 / 2 PASS** | Luồng đầy đủ kiểm định chất lượng, góc và căn chỉnh |
| **Group E** | Real Image Benchmark (8 góc BEFORE vs AFTER) | 8 | **8 / 8 PASS** | Toàn bộ 8 cặp ảnh thực tế đạt độ lệch từ $2.36\%$ đến $5.80\%$ ($\le 20.00\%$) |
| **Group F** | Backend API & Intra-batch Duplicate Gate | 2 | **2 / 2 PASS** | `/api/inspections/validate-slot` và chống trùng lặp trong phiên (`DUPLICATE_IMAGE_BATCH`) |
| **Group G** | Backend Final Submission Gate (HTTP 422) | 1 | **1 / 1 PASS** | Chặn lưu Check-in/Check-out khi có ảnh sai góc, trả về HTTP 422 Unprocessable Entity |

---

## 2. CHI TIẾT KẾT QUẢ NHÓM A — CHẤT LƯỢNG ẢNH (GROUP A)

Tập lệnh kiểm thử: `ai-service/test_validation.py`

| ID | Test Case | Đầu vào | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|---|
| A-01 | Ảnh quá mờ | Ảnh gaussian blur (kernel 31x31), Laplacian var = 3.6 | `valid=False`, `IMAGE_TOO_BLURRY` | `valid=False`, `code=IMAGE_TOO_BLURRY` | PASS |
| A-02 | Ảnh thiếu sáng | Ảnh tối có độ sáng trung bình = 20.0 | `valid=False`, `IMAGE_TOO_DARK` | `valid=False`, `code=IMAGE_TOO_DARK` | PASS |
| A-03 | Ảnh chói sáng | Ảnh có độ sáng trung bình = 235.0 | `valid=False`, `IMAGE_TOO_BRIGHT` | `valid=False`, `code=IMAGE_TOO_BRIGHT` | PASS |
| A-04 | Độ phân giải thấp | Kích thước 200x200 (< 350px) | `valid=False`, `LOW_RESOLUTION` | `valid=False`, `code=LOW_RESOLUTION` | PASS |
| A-05 | Tỷ lệ khung hình hẹp | Tỷ lệ 1600x400 (aspect ratio = 4.0 > 3.5) | `valid=False`, `INVALID_IMAGE` | `valid=False`, `code=INVALID_IMAGE` | PASS |

---

## 3. CHI TIẾT KẾT QUẢ NHÓM B — NHẬN DIỆN GÓC THỰC TẾ (GROUP B)

| ID | Test Case | Góc kỳ vọng | Nội dung ảnh thực tế | Mã lỗi trả về | Thông báo hiển thị | Trạng thái |
|---|---|---|---|---|---|---|
| B-01 | Đưa đuôi xe vào slot đầu xe | ANGLE_1 (Đầu xe) | `5_rear.jpg` (Có cản sau, cốp, đèn hậu) | `WRONG_VIEWPOINT` | "Sai góc chụp: hệ thống nhận diện đây là Đuôi xe, vui lòng chụp đúng Đầu xe." | PASS |
| B-02 | Đưa đầu xe vào slot đuôi xe | ANGLE_5 (Đuôi xe) | `1_front.jpg` (Có cản trước, nắp capo, đèn trước) | `WRONG_VIEWPOINT` | "Sai góc chụp: hệ thống nhận diện đây là Đầu xe, vui lòng chụp đúng Đuôi xe." | PASS |
| B-03 | Đưa hông xe vào slot đầu xe | ANGLE_1 (Đầu xe) | `7_left.jpg` (Có cửa, bánh xe, không có nắp capo) | `WRONG_VIEWPOINT` | "Sai góc chụp: hệ thống nhận diện đây là Hông xe, vui lòng chụp đúng Đầu xe." | PASS |

---

## 4. CHI TIẾT KẾT QUẢ NHÓM C — TRÙNG LẶP VÀ NGƯỠNG ĐỘ LỆCH (GROUP C)

| ID | Test Case | Mô tả điều kiện | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|---|
| C-01 | Ảnh trùng lặp trực quan (dHash) | Cùng một ảnh nén ở hai chất lượng khác nhau (dHash distance = 0) | `valid=False`, `EXACT_DUPLICATE_IMAGE` | `valid=False`, `EXACT_DUPLICATE_IMAGE` | PASS |
| C-02 | Ngưỡng chặn cận trên $20.00\%$ | Góc lệch nhỏ tạo độ che phủ hữu hiệu = $80.00\%$, deviation = $20.00\%$ | `valid=True`, `deviation=20.00%` | `valid=True`, `deviation=20.0%` | PASS |
| C-03 | Ngưỡng vi phạm $20.01\%$ | Góc lệch lớn tạo độ che phủ hữu hiệu = $79.99\%$, deviation = $20.01\%$ | `valid=False`, `EXCESSIVE_DEVIATION` | `valid=False`, `code=EXCESSIVE_DEVIATION` | PASS |

---

## 5. CHI TIẾT KẾT QUẢ NHÓM E — ĐÁNH GIÁ TRÊN BỘ ẢNH THỰC TẾ (GROUP E)

Tập lệnh kiểm thử: `ai-service/evaluate_real_suite.py`  
Tập dữ liệu: `D:\testcar\BEFORE` (Tham chiếu) đối chiếu với `D:\testcar\AFTER` (Hiện tại)

| STT | Góc chụp | Tên file | Trạng thái | Điểm che phủ (%) | Độ lệch (%) | Số inliers SIFT | Ngưỡng cho phép |
|---|---|---|---|---|---|---|---|
| 1 | ANGLE_1 (Đầu xe) | `1_front.jpg` | **VALID** | $95.21\%$ | **$4.79\%$** | 96 | $\le 20.00\%$ |
| 2 | ANGLE_2 (Trước trái) | `8_front_left.jpg` | **VALID** | $97.01\%$ | **$2.99\%$** | 74 | $\le 20.00\%$ |
| 3 | ANGLE_3 (Hông trái) | `7_left.jpg` | **VALID** | $96.86\%$ | **$3.14\%$** | 129 | $\le 20.00\%$ |
| 4 | ANGLE_4 (Sau trái) | `6_rear_left.jpg` | **VALID** | $94.86\%$ | **$5.14\%$** | 91 | $\le 20.00\%$ |
| 5 | ANGLE_5 (Đuôi xe) | `5_rear.jpg` | **VALID** | $96.37\%$ | **$3.63\%$** | 117 | $\le 20.00\%$ |
| 6 | ANGLE_6 (Sau phải) | `4_rear_right.jpg` | **VALID** | $97.14\%$ | **$2.86\%$** | 53 | $\le 20.00\%$ |
| 7 | ANGLE_7 (Hông phải) | `3_right.jpg` | **VALID** | $97.64\%$ | **$2.36\%$** | 59 | $\le 20.00\%$ |
| 8 | ANGLE_8 (Trước phải) | `2_front_right.jpg` | **VALID** | $94.20\%$ | **$5.80\%$** | 76 | $\le 20.00\%$ |

**Nhận xét:**
- Độ lệch góc trung bình: **$3.84\%$** (rất thấp so với ngưỡng trần $20.00\%$).
- Số điểm đặc trưng inlier trung bình: **86.8 điểm** ($\ge 15$ điểm tối thiểu).
- Toàn bộ 8/8 cặp ảnh đạt yêu cầu căn chỉnh một cách chắc chắn và đồng nhất.

---

## 6. CHI TIẾT KẾT QUẢ NHÓM F & G — BACKEND SUBMISSION GATE (FAIL-CLOSED)

Tập lệnh kiểm thử: `ai-service/evaluate_real_suite.py` qua `http://localhost:8080`

1. **Intra-batch Duplicate Rejection:**
   - Khi gửi ảnh trùng lặp SHA-256 trong bộ 10 ảnh Check-in:
   - Backend chặn ngay lập tức, trả về `HTTP 422 Unprocessable Entity`:
     ```json
     {
       "status": 422,
       "error": "Unprocessable Entity",
       "message": "Bộ ảnh Check-in có ảnh trùng lặp tại vị trí 2. Mỗi góc xe phải là ảnh chụp riêng biệt.",
       "details": {
         "errorCode": "DUPLICATE_IMAGE_BATCH",
         "duplicateIndex": 1
       }
     }
     ```

2. **Final Submission Viewpoint Gate:**
   - Khi gửi bộ 10 ảnh trong đó có 1 ảnh góc chụp sai (ảnh đuôi xe gửi vào ANGLE_1 Đầu xe):
   - Backend từ chối tạo đơn thuê và không chuyển trạng thái xe:
     ```json
     {
       "status": 422,
       "error": "Unprocessable Entity",
       "message": "Một hoặc nhiều góc ảnh Check-in không đạt tiêu chuẩn kiểm định.",
       "details": {
         "errorCode": "VALIDATION_FAILED",
         "invalidAngles": {
           "ANGLE_1": {
             "errorCode": "WRONG_VIEWPOINT",
             "message": "Sai góc chụp: hệ thống nhận diện đây là Đuôi xe, vui lòng chụp đúng Đầu xe."
           }
         }
       }
     }
     ```

---

## 7. KẾT LUẬN

Hệ thống đã thỏa mãn 100% các tiêu chí nghiệm thu đề ra, tuân thủ nghiêm ngặt nguyên tắc **FAIL-CLOSED**, giải quyết triệt để lỗi tick xanh sớm ở Frontend và đảm bảo tính toàn vẹn dữ liệu cho mô-đun phát hiện hư hại trước và sau khi thuê xe.
