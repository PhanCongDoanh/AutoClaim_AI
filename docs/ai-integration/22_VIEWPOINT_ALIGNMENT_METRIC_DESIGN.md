# THIẾT KẾ ĐỊNH LƯỢNG METRIC CĂN CHỈNH VÀ NHẬN DIỆN GÓC CHỤP
**Tài liệu:** `docs/ai-integration/22_VIEWPOINT_ALIGNMENT_METRIC_DESIGN.md`  
**Dự án:** AutoClaim_AI  
**Mục tiêu:** Định nghĩa chuẩn xác về mặt toán học và thuật toán cho việc đo độ lệch khung hình (`deviation_percent`), kiểm tra độ tin cậy căn chỉnh (`alignment_reliability`), và phân loại/xác minh góc chụp (`viewpoint_validation`).

---

## 1. Định nghĩa toán học của `deviation_percent`

### 1.1. Mục tiêu và Tiêu chí Nghiệp vụ
- **Ngưỡng tối đa cho phép:** `MAX_DEVIATION_PERCENT = 20.00%`.
- **Ranh giới:**
  - `deviation_percent <= 20.00%`: **ĐẠT** (nếu tất cả điều kiện khác đạt).
  - `deviation_percent >= 20.01%`: **TỪ CHỐI** (INVALID, mã lỗi `EXCESSIVE_DEVIATION`).
  - Không làm tròn số trước khi so sánh ngưỡng quyết định.
- **Tính độc lập với vết hư hỏng:**
  - Vết móp mới, vết trầy mới trên ảnh AFTER không được làm sai lệch phép đo góc.
  - Phép đo dựa trên sự giao thoa của **vùng hình thể xe (vehicle mask)** sau phép biến đổi homography, không so sánh độ giống nhau tuyệt đối của từng điểm ảnh (pixel-level SSIM).

### 1.2. Công thức tính Comparable Coverage & Deviation Percent
Cho ảnh tham chiếu $I_{ref}$ (kích thước $W_{ref} \times H_{ref}$) và ảnh hiện tại $I_{cur}$ (kích thước $W_{cur} \times H_{cur}$):

1. **Trích xuất vùng thân xe (Vehicle Region):**
   - Sử dụng model segmentation các bộ phận xe (`parts_best.pt`) để tạo mask thân xe $M_{ref}$ trên $I_{ref}$ và $M_{cur}$ trên $I_{cur}$.
   - $M(x, y) = 1$ nếu điểm ảnh thuộc bất kỳ bộ phận nào của xe (cản, nắp capo, cửa, kính, vè, đèn, bánh xe...), ngược lại $M(x, y) = 0$.

2. **Căn chỉnh SIFT / RANSAC Homography:**
   - Trích xuất đặc trưng SIFT: $K_{ref}, D_{ref}$ và $K_{cur}, D_{cur}$.
   - Lọc các keypoints ưu tiên nằm trên vùng thân xe: $k \in K \mid M(x_k, y_k) = 1$.
   - So khớp đặc trưng bằng FLANN Matcher và lọc Lowe's ratio test ($d_1 < 0.75 \times d_2$).
   - Ước lượng ma trận Homography $H$ ($I_{ref} \to I_{cur}$) bằng RANSAC với ngưỡng reprojection threshold = 5.0 px.

3. **Kiểm tra tính hợp lệ hình học của Homography (Geometry Guards):**
   Ma trận $H$ bị coi là **không hợp lệ** nếu vi phạm bất kỳ điều kiện nào sau đây:
   - Số điểm inliers $N_{inliers} < \text{MIN\_INLIERS}$ ($25$).
   - Tỷ lệ inliers / matches $R_{inlier} < 0.20$.
   - Định thức của ma trận biến đổi tuyến tính: $\det(H_{2\times 2}) \notin [0.35, 2.85]$ (loại bỏ trường hợp phóng to/thu nhỏ quá đà hoặc lật ngược ảnh).
   - Chiếu 4 góc của khung hình $I_{ref}$ qua $H$: nếu đa giác kết quả bị tự cắt (self-intersecting) hoặc có góc trong $< 45^\circ$ hoặc $> 135^\circ \implies$ Homography bị biến dạng phối cảnh cực đoan.

4. **Biến đổi vùng thân xe qua Homography:**
   - Chiếu mask thân xe của ảnh tham chiếu sang hệ tọa độ của ảnh hiện tại:
     $$M_{warped\_ref} = \text{warpPerspective}(M_{ref}, H, (W_{cur}, H_{cur}), \text{flags}=\text{INTER\_NEAREST})$$

5. **Tính toán tỷ lệ bao phủ khả so (Comparable Coverage):**
   - Diện tích phần giao giữa 2 thân xe:
     $$A_{inter} = \sum_{x, y} \left( M_{cur}(x, y) \land M_{warped\_ref}(x, y) \right)$$
   - Diện tích thân xe tham chiếu sau khi warp:
     $$A_{ref} = \sum_{x, y} M_{warped\_ref}(x, y)$$
   - Diện tích thân xe hiện tại:
     $$A_{cur} = \sum_{x, y} M_{cur}(x, y)$$
   - Tỷ lệ bao phủ trên từng ảnh:
     $$\text{coverage}_{ref} = \frac{A_{inter}}{\max(A_{ref}, 1)}, \quad \text{coverage}_{cur} = \frac{A_{inter}}{\max(A_{cur}, 1)}$$
   - Tỷ lệ bao phủ khả so chung:
     $$\text{comparable\_coverage} = \min(\text{coverage}_{ref}, \text{coverage}_{cur})$$

6. **Phần trăm độ lệch góc / khung hình (`deviation_percent`):**
   $$\text{deviation\_percent} = 100.0 \times (1.0 - \text{comparable\_coverage})$$

### 1.3. Bảng quyết định Alignment Quality Gate

| Trạng thái căn chỉnh | Homography Guard | Comparable Coverage | Deviation Percent | Kết quả | Mã lỗi |
|---|---|---|---|---|---|
| Không tìm đủ matches ($< 15$) | Không tính được | Null | Null | INVALID | `ALIGNMENT_FAILED` |
| $N_{inliers} < 25$ hoặc det ngoài $[0.35, 2.85]$ | Thất bại | Null | Null | INVALID | `ALIGNMENT_UNRELIABLE` |
| Biến dạng phối cảnh cực đoan | Thất bại | Null | Null | INVALID | `ALIGNMENT_UNRELIABLE` |
| Căn chỉnh thành công | Hợp lệ | $\ge 80.00\%$ | $\le 20.00\%$ | **VALID** | `null` |
| Căn chỉnh thành công | Hợp lệ | $79.99\%$ | $20.01\%$ | **INVALID** | `EXCESSIVE_DEVIATION` |
| Căn chỉnh thành công | Hợp lệ | $< 80.00\%$ | $> 20.00\%$ | **INVALID** | `EXCESSIVE_DEVIATION` |

---

## 2. Nhận diện góc chụp thực tế (Actual Vehicle Viewpoint Validation)

### 2.1. Quy ước góc Canonical Contract
Hệ thống sử dụng hợp đồng 8 góc cố định, tính theo chiều kim đồng hồ quanh xe:
- **`ANGLE_1` (1_front):** Đầu xe (Chính diện trước)
- **`ANGLE_2` (8_front_left):** Góc trước trái (Chéo trước bên tài xế)
- **`ANGLE_3` (7_left_side):** Hông trái (Bên sườn trái)
- **`ANGLE_4` (6_rear_left):** Góc sau trái (Chéo sau bên tài xế)
- **`ANGLE_5` (5_rear):** Đuôi xe (Chính diện sau)
- **`ANGLE_6` (4_rear_right):** Góc sau phải (Chéo sau bên phụ)
- **`ANGLE_7` (3_right_side):** Hông phải (Bên sườn phải)
- **`ANGLE_8` (2_front_right):** Góc trước phải (Chéo trước bên phụ)

*Lưu ý:* Quy ước trái/phải tính theo hướng di chuyển của người lái xe ngồi trong cabin.

### 2.2. Phương pháp xác minh góc chụp hai lớp (Two-tier Viewpoint Verification)

#### Lớp 1 — Nhận diện đặc trưng bộ phận hình học (Geometric Part Cues)
- Sử dụng mô hình `parts_best.pt` phân đoạn các bộ phận đặc trưng:
  - **Nhóm Trước (Front Cues):** `front_bumper` (cản trước), `hood` (nắp capo), `front_glass` (kính lái), `front_light` (đèn pha).
  - **Nhóm Sau (Rear Cues):** `back_bumper` (cản sau), `trunk` / `tailgate` (cốp sau), `back_glass` (kính sau), `back_light` (đèn hậu).
  - **Nhóm Hông (Side Cues):** `front_door`, `back_door`, `left_mirror`, `right_mirror`, `wheel` (bánh xe).
- **Quy tắc phân tách Đầu / Đuôi tuyệt đối:**
  - Nếu ảnh yêu cầu `ANGLE_1` (Đầu xe) nhưng phát hiện `back_bumper` hoặc `trunk` chiếm ưu thế mà không có `front_bumper` hay `hood` $\implies$ Phát hiện là `ANGLE_5` (Đuôi xe) $\implies$ Trả về `WRONG_VIEWPOINT`.
  - Nếu ảnh yêu cầu `ANGLE_5` (Đuôi xe) nhưng phát hiện `front_bumper` hoặc `hood` chiếm ưu thế $\implies$ Trả về `WRONG_VIEWPOINT`.

#### Lớp 2 — So sánh tương đồng đặc trưng với ảnh chuẩn cùng góc (Reference Correlation Verification)
- Khi phân tích góc chéo (`ANGLE_2`, `ANGLE_4`, `ANGLE_6`, `ANGLE_8`) hoặc góc hông (`ANGLE_3`, `ANGLE_7`), hình dáng bộ phận có tính đối xứng cao.
- **Giải pháp:** Đối chiếu SIFT feature matching giữa ảnh hiện tại và ảnh tham chiếu $I_{ref}$ của chính slot đó:
  - Nếu so khớp với $I_{ref}$ đúng góc cho số inliers cao ($N_{inliers} \ge 25$) và homography ổn định $\implies$ Tăng độ tin cậy `viewpoint_score`.
  - Nếu so khớp với $I_{ref}$ thất bại hoặc độ lệch quá lớn, kiểm tra nhanh với ảnh tham chiếu góc đối diện (ví dụ `ANGLE_3` vs `ANGLE_7`). Nếu phát hiện khớp góc đối diện tốt hơn đáng kể $\implies$ Kết luận người dùng chụp nhầm bên (Trái thay vì Phải).

#### Nguyên tắc FAIL-CLOSED khi không đủ căn cứ:
- Nếu các bộ phận nhận diện có độ tin cậy thấp ($< 0.35$), hoặc không có bộ phận nhận diện rõ ràng (ví dụ chụp nền đất, chụp bức tường, hoặc chụp quá cận một mảng sơn không rõ chi tiết):
  - Hệ thống **tuyệt đối không đoán mò** và không tự động gán `detected_angle = expected_angle`.
  - Trả về mã lỗi: `VIEWPOINT_UNCERTAIN`.
  - Thông báo: *"AI chưa xác định được góc chụp một cách đáng tin cậy. Vui lòng chụp lại theo ảnh mẫu."*

---

## 3. Ngăn chặn ảnh trùng lặp (Duplicate Detection)

1. **Exact Duplicate (Trùng khớp tuyệt đối):**
   - Tính mã băm `SHA-256` của mảng byte ảnh.
   - Kiểm tra trong danh sách các ảnh đã upload trong cùng phiên kiểm định. Nếu trùng với bất kỳ slot nào khác $\implies$ Báo lỗi `DUPLICATE_IMAGE`.
   - Đối với Check-out: So sánh với SHA-256 của ảnh Check-in cùng booking. Nếu trùng byte hoàn toàn $\implies$ Báo lỗi `REUSED_REFERENCE_IMAGE`.

2. **Visual Duplicate (Trùng khớp thị giác / Perceptual Hash):**
   - Tính perceptual hash (`dHash` hoặc `pHash` 64-bit).
   - Thuật toán `dHash`:
     1. Resize ảnh về kích thước $9 \times 8$ grayscale.
     2. So sánh giá trị pixel liền kề theo từng hàng: `pixel[x] > pixel[x+1] ? 1 : 0`.
     3. Sinh ra chuỗi nhị phân 64-bit (16 ký tự hex).
   - Khoảng cách Hamming ($H_{dist}$):
     - Nếu $H_{dist} \le 4$ giữa hai slot khác nhau trong cùng phiên $\implies$ Báo lỗi `DUPLICATE_IMAGE` (ảnh bị đổi tên, nén lại hoặc chỉnh màu nhẹ).
     - Không so sánh dHash giữa các góc khác nhau nếu khoảng cách lớn hơn ngưỡng an toàn, tránh false positive giữa 2 góc chéo có góc nhìn tương tự.
