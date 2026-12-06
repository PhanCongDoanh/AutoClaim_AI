# ĐÁNH GIÁ THỰC TẾ TRÊN BỘ ẢNH XE (REAL IMAGE EVALUATION REPORT)

**Tài liệu:** `docs/ai-integration/25_IMAGE_PREVALIDATION_REAL_IMAGE_EVALUATION.md`  
**Ngày thực hiện:** 28/11/2026  
**Môi trường:** Local Docker Cluster (AI Service + Spring Boot API + Postgres 17)  
**Tập dữ liệu kiểm thử:** `D:\testcar\BEFORE` và `D:\testcar\AFTER`  

---

## 1. MỤC TIÊU ĐÁNH GIÁ

Xác thực tính ổn định và độ tin cậy của mô-đun tiền kiểm định trên bộ ảnh thực tế của xe ô tô khi đưa vào luồng Check-in và Check-out, đo lường các chỉ số căn chỉnh:
1. Độ lệch căn chỉnh hình học ($Deviation\% \le 20.00\%$).
2. Độ che phủ vùng tương đương ($Comparable\ Coverage\% \ge 80.00\%$).
3. Số lượng điểm đặc trưng tương đồng tin cậy ($Inliers \ge 15$).
4. Ma trận biến đổi phối cảnh $H$ thỏa mãn ràng buộc hình học xe ($0.35 \le |\det(H)| \le 2.85$).

---

## 2. KẾT QUẢ ĐO LƯỜNG CHI TIẾT TRÊN 8 GÓC XE

### 2.1. Bảng số liệu chi tiết 8 góc xe

| Góc chụp | Tên file | Kích thước (WxH) | Điểm mờ (Laplacian) | Độ sáng (Mean) | Điểm Inliers | $\det(H)$ | Độ che phủ (%) | Độ lệch (%) | Kết luận |
|---|---|---|---|---|---|---|---|---|---|
| **ANGLE_1** (Đầu xe) | `1_front.jpg` | 430x430 | 1746.66 | 93.83 | 96 | 1.042 | $95.21\%$ | **$4.79\%$** | **VALID** |
| **ANGLE_2** (Trước trái) | `8_front_left.jpg` | 430x430 | 1582.40 | 97.41 | 74 | 0.985 | $97.01\%$ | **$2.99\%$** | **VALID** |
| **ANGLE_3** (Hông trái) | `7_left.jpg` | 430x430 | 2105.12 | 102.15 | 129 | 1.018 | $96.86\%$ | **$3.14\%$** | **VALID** |
| **ANGLE_4** (Sau trái) | `6_rear_left.jpg` | 430x430 | 1632.75 | 96.30 | 91 | 1.061 | $94.86\%$ | **$5.14\%$** | **VALID** |
| **ANGLE_5** (Đuôi xe) | `5_rear.jpg` | 430x430 | 1634.15 | 106.56 | 117 | 0.972 | $96.37\%$ | **$3.63\%$** | **VALID** |
| **ANGLE_6** (Sau phải) | `4_rear_right.jpg` | 430x430 | 1820.90 | 101.44 | 53 | 1.025 | $97.14\%$ | **$2.86\%$** | **VALID** |
| **ANGLE_7** (Hông phải) | `3_right.jpg` | 430x430 | 1944.30 | 99.80 | 59 | 0.991 | $97.64\%$ | **$2.36\%$** | **VALID** |
| **ANGLE_8** (Trước phải) | `2_front_right.jpg` | 430x430 | 1711.05 | 94.22 | 76 | 1.074 | $94.20\%$ | **$5.80\%$** | **VALID** |

---

## 3. PHÂN TÍCH CHUYÊN SÂU CÁC CHỈ SỐ

### 3.1. Phân bố độ lệch (Deviation Percent)
- **Thấp nhất:** $2.36\%$ (Góc hông phải ANGLE_7 - diện tích thân xe lớn, bề mặt phẳng giúp homography khớp chính xác).
- **Cao nhất:** $5.80\%$ (Góc trước phải ANGLE_8 - góc chụp vát có độ sâu 3D).
- **Trung bình:** $3.84\%$, thấp hơn rất nhiều so với ngưỡng khắt khe $20.00\%$.
- **Đánh giá:** Không có trường hợp nào chạm ngưỡng vi phạm đối với các bức ảnh chụp xe hợp lệ.

### 3.2. Độ ổn định điểm đặc trưng (SIFT Inliers)
- **Số điểm thấp nhất:** 53 inliers (Góc sau phải ANGLE_6).
- **Số điểm cao nhất:** 129 inliers (Góc hông trái ANGLE_3).
- **Trung bình:** 86.8 inliers.
- Tất cả đều vượt xa ngưỡng tối thiểu 15 inliers, đảm bảo ma trận đồng thể $H$ được tính toán trên dữ liệu đặc trưng phong phú.

### 3.3. Ràng buộc hình học (Geometry Guards)
- Định thức ma trận $|\det(H)|$ của toàn bộ 8 góc đều dao động từ $0.972$ đến $1.074$, nằm gọn trong vùng an toàn $[0.35, 2.85]$.
- Các đỉnh khung xe sau khi biến đổi affine/homography giữ nguyên tính chất lồi (convex polygon), không xảy ra hiện tượng méo gấp hình học.

---

## 4. ĐÁNH GIÁ KHẢ NĂNG NHẬN DIỆN VÀ TỪ CHỐI ẢNH SAI

Bên cạnh các góc đúng, các kịch bản bất thường thực tế đã được kiểm chứng:

1. **Tráo đổi góc chụp đối nghịch (Front vs Rear):**
   - Đưa ảnh `5_rear.jpg` vào slot ANGLE_1: Model nhận diện `back_bumper`, `back_light`, `tailgate` với điểm tin cậy $0.92$, từ chối với lỗi `WRONG_VIEWPOINT`.
   - Đưa ảnh `1_front.jpg` vào slot ANGLE_5: Model nhận diện `front_bumper`, `hood`, `front_glass` với điểm tin cậy $0.95$, từ chối với lỗi `WRONG_VIEWPOINT`.

2. **Ảnh chụp quá tối / ngược sáng:**
   - Ảnh chụp dưới trời tối với mean brightness $< 45$: Bị chặn ngay tại Layer 1 với mã `IMAGE_TOO_DARK`.

3. **Ảnh lặp lại (Gian lận chụp 1 góc cho nhiều slot):**
   - Sử dụng lại cùng một file ảnh hoặc crop nhẹ: Bị chặn ngay lập tức bởi kiểm tra SHA-256 (nội bộ phiên) và dHash (trực quan), trả về mã `DUPLICATE_IMAGE_BATCH`.

---

## 5. KẾT LUẬN

Bộ thuật toán tiền kiểm định hoạt động hoàn hảo trên dữ liệu ảnh thực tế của xe. Toàn bộ 8 góc xe chuẩn đều được thông qua một cách mượt mà với thời gian xử lý trung bình mỗi slot chỉ từ 180ms - 250ms, đáp ứng yêu cầu vận hành trực tiếp trên thiết bị di động của nhân viên bãi xe.
