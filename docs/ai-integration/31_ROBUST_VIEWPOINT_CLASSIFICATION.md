# PHASE 31 REPORT: ROBUST VEHICLE VIEWPOINT CLASSIFICATION

**Mã tài liệu:** `31_ROBUST_VIEWPOINT_CLASSIFICATION`  
**Dự án:** AutoClaim_AI  
**Ngày thực hiện:** 28/11/2026  
**Trạng thái:** HOÀN THÀNH (Đã kiểm chứng thực nghiệm trên ảnh thật & ảnh AI-generated)

---

## 1. TÓM TẮT VẤN ĐỀ & PHÂN TÍCH NGUYÊN NHÂN GỐC (ROOT CAUSE AUDIT)

Sau khi triển khai Strict Viewpoint Validation (Phase 30), thử nghiệm thực tế trên giao diện Check-in ghi nhận:
1. Check-in chỉ đạt **7/8 góc**; slot **`ANGLE_2` (`FRONT_LEFT` - Góc trước trái)** bị từ chối liên tục.
2. Ảnh góc chéo trước trái thật sự (`8_front_left.jpg`) bị nhận diện nhầm thành **`ANGLE_8` (`Góc trước phải`)**.
3. Ảnh xe góc chéo trước bị hư hỏng nặng phần đầu (`AFTER/2_front_right.jpg`) bị nhận diện nhầm thành **`ANGLE_1` (`Đầu xe` - chính diện)**.

Kết quả audit toàn bộ source code, log container `autoclaim-ai` và kiểm tra trực quan từng bức ảnh xác định lỗi xuất phát từ **cả thuật toán AI lẫn đặc thù bộ ảnh AI-generated `D:\testcar`**, trong khi **mapping chuẩn 8 góc giữa Frontend – Backend – AI Service hoàn toàn đồng nhất**.

### 1.1. Kiểm tra Canonical Mapping (Không có lỗi mapping)
Đối chiếu [photoAngles.ts](file:///d:/AutoClaim_AI/frontend/src/components/inspection/photoAngles.ts#L14-L45), [InspectionServiceImpl.java](file:///d:/AutoClaim_AI/backend/src/main/java/com/autoclaim/api/service/InspectionServiceImpl.java#L75-L97) và [detector.py](file:///d:/AutoClaim_AI/ai-service/detector.py#L346-L355):
- `ANGLE_1`: `FRONT` (Đầu xe)
- `ANGLE_2`: `FRONT_LEFT` (Góc trước trái — phía ghế tài LHD)
- `ANGLE_3`: `LEFT_SIDE` (Hông trái)
- `ANGLE_4`: `REAR_LEFT` (Góc sau trái)
- `ANGLE_5`: `REAR` (Đuôi xe)
- `ANGLE_6`: `REAR_RIGHT` (Góc sau phải)
- `ANGLE_7`: `RIGHT_SIDE` (Hông phải)
- `ANGLE_8`: `FRONT_RIGHT` (Góc trước phải — phía ghế phụ LHD)

### 1.2. Bốn lỗi thuật toán gốc trong `ai-service/detector.py` (trước khi sửa)

| # | Vị trí code cũ | Mô tả lỗi thuật toán | Hậu quả thực tế |
|---|---|---|---|
| **1** | `detector.py:534-539` | **Đảo ngược dấu bất đẳng thức Trái/Phải ở nhóm góc chéo trước:** viết `if fcx < scx: return "ANGLE_8" else: return "ANGLE_2"`. Trong không gian 3D theo hướng di chuyển của xe, khi đứng ở góc trước trái (`ANGLE_2`), đầu xe nằm bên **trái** khung hình và hông trái kéo dài sang bên **phải** khung hình ($\implies f_{cx} < s_{cx}$). | Mọi ảnh `FRONT_LEFT` chuẩn bị nhận nhầm thành `ANGLE_8` (`Góc trước phải`), và mọi ảnh `FRONT_RIGHT` chuẩn bị nhận nhầm thành `ANGLE_2` (`Góc trước trái`). |
| **2** | `detector.py:482-486, 509-510` | **Cộng dồn diện tích mask chồng lấn (`sum(p.area)`) và thiếu kiểm tra độ lệch trục (Yaw Parallax) ở Rule `ANGLE_1`:** Model `parts_best.pt` dự đoán chồng lấn nhiều mask trên cùng một cản/đèn/cửa bị vỡ (`front_left_light` + `front_right_light`, `front_left_door` + `front_right_door`). Khi xe hư hỏng đầu (`AFTER/2_front_right.jpg`), `fa` vọt lên `68,684` (`f_ratio = 0.7668 >= 0.65`) trong khi `s_ratio = 0.2332 < 0.25`, kích hoạt early return `ANGLE_1` dù có cửa hông (`cx = 0.933`), bánh hông (`cx = 0.787`) và độ lệch tâm kính lái – cản trước lớn (`0.6301 - 0.3823 = +0.2478`). | Ảnh góc chéo có hư hỏng phần đầu hoặc crop sát đầu xe bị nhận nhầm thành `ANGLE_1` (`Đầu xe`). |
| **3** | `detector.py:517` | **Early return Hông xe (`s_ratio >= 0.55`) đặt trước Góc chéo:** Trên xe SUV, MPV hoặc wagon có thân dài, góc chụp 45° chéo trước/sau có `s_ratio` tự nhiên từ `0.55–0.65` kèm `f_ratio` hoặc `r_ratio` từ `0.35–0.45`. | Xe MPV/SUV chụp góc chéo (`ANGLE_2, 4, 6, 8`) bị đẩy nhầm vào `ANGLE_3` hoặc `ANGLE_7`. |
| **4** | `detector.py:488-515` | **Thiếu bộ lọc ảnh chụp quá gần (Macro Close-up) và xung đột nhãn Đầu/Đuôi:** Ảnh chụp cận cảnh 1 đèn pha + góc cản có `f_ratio = 1.0, s_ratio = 0.0` vẫn lọt qua `ANGLE_1`. Ngược lại, khi cản xe vỡ nát khiến YOLO dự đoán đè cả `front_bumper` lẫn `back_bumper` lên cùng một vùng pixel, thuật toán cũ không khử xung đột theo confidence. | Chấp nhận nhầm ảnh chụp quá gần 1 bộ phận hoặc đoán sai góc khi xe biến dạng nặng. |

### 1.3. Phân tích bộ ảnh đầu vào `D:\testcar` (AI-Generated)
Kiểm tra trực quan 16 ảnh trong `D:\testcar\BEFORE` và `D:\testcar\AFTER`:
- `8_front_left.jpg` (`BEFORE` & `AFTER`): Đầu xe bên trái ảnh (`cx = 0.34`), gương & cửa bên tài (vô-lăng bên trái xe) kéo dài sang bên phải ảnh (`cx = 0.80–0.89`) $\implies$ **Thực tế vật lý đúng là `ANGLE_2` (`FRONT_LEFT`)**.
- `2_front_right.jpg` (`BEFORE` & `AFTER`): Dù tên file là `2_front_right.jpg` và công cụ sinh ảnh AI gắn nhãn chữ `"2. Front Right"`, hình ảnh vật lý thực tế lại là ảnh crop gần của **cùng góc trước trái `ANGLE_2` (`FRONT_LEFT`)** (biển số `30K-123.45` nằm bên trái ảnh `cx = 0.38`, thân bên tài và bánh trước trái nằm bên phải ảnh `cx = 0.75–0.93`, cùng hướng vô-lăng với `8_front_left.jpg` — công cụ AI sinh ảnh đã nhầm "bên phải người xem" với "bên phải của xe").
- Như vậy, bộ `D:\testcar` có **2 ảnh cùng góc vật lý `ANGLE_2`** và **0 ảnh gốc chưa lật cho `ANGLE_8`**. Ở Phase 30, do thuật toán đảo ngược `ANGLE_2` $\leftrightarrow$ `ANGLE_8`, `2_front_right.jpg` vô tình lọt qua slot `ANGLE_8` còn `8_front_left.jpg` bị chặn ở slot `ANGLE_2`.

---

## 2. KẾT QUẢ INFERENCE THỰC TẾ CỦA CÁC ẢNH BỊ LỖI TRƯỚC KHI SỬA

Dưới đây là kết quả xuất trực tiếp từ container `autoclaim-ai` (`weights/parts_best.pt`, `conf >= 0.20`) trước khi cập nhật thuật toán:

### 2.1. `D:\testcar\BEFORE\8_front_left.jpg` (`430×380`) — Thực tế vật lý: `ANGLE_2`
- **Kết quả cũ:** `pred = ("ANGLE_8", 0.93, null, "Góc trước phải")` $\to$ Bị từ chối tại `ANGLE_2`.
- **Tổng diện tích cũ (chưa gộp mask):** `fa = 47115`, `ra = 0`, `sa = 35648`, `da = 24321` (`f_ratio = 0.5693`, `s_ratio = 0.4307`).
- **Chi tiết detections thực tế:**
  - `front_glass` (`conf=0.9510, area=8523, cx=0.4949, cy=0.3620`)
  - `front_bumper` (`conf=0.9375, area=23168, cx=0.3416, cy=0.6817`)
  - `hood` (`conf=0.8989, area=9914, cx=0.3556, cy=0.4981`)
  - `wheel` (`conf=0.7317, area=5644, cx=0.7761, cy=0.7058`), `wheel` (`conf=0.4955, area=4183, cx=0.6673`), `wheel` (`conf=0.2165, area=1500, cx=0.9466`)
  - `front_right_door` (`conf=0.5475, area=7829, cx=0.8012`) & `front_left_door` (`conf=0.5042, area=7822, cx=0.8025` — trùng 1 cửa trước trái)
  - `back_left_door` (`conf=0.4556, area=4329, cx=0.8886`) & `back_right_door` (`conf=0.3161, area=4341, cx=0.8918` — trùng 1 cửa sau trái)
- **Nguyên nhân lỗi:** `fcx (0.37) < scx (0.81)` là đặc trưng hình học của `FRONT_LEFT` (`ANGLE_2`), nhưng nhánh điều kiện cũ trả về `ANGLE_8`.

### 2.2. `D:\testcar\AFTER\2_front_right.jpg` (`429×430`, hư hỏng nặng cản trước + xẹp lốp + vỡ kính) — Thực tế vật lý: `ANGLE_2`
- **Kết quả cũ:** `pred = ("ANGLE_1", 0.77, null, "Đầu xe")` $\to$ Bị nhận diện nhầm thành góc chính diện!
- **Tổng diện tích cũ (chưa gộp mask):** `fa = 68684`, `ra = 0`, `sa = 20889`, `da = 13153` (`f_ratio = 0.7668 >= 0.65`, `s_ratio = 0.2332 < 0.25`).
- **Chi tiết detections thực tế:**
  - `front_glass` (`conf=0.9461, area=12134, cx=0.6301, cy=0.3045`)
  - `front_bumper` (`conf=0.9087, area=34414, cx=0.3823, cy=0.6432`)
  - `hood` (`conf=0.8510, area=13530, cx=0.4070, cy=0.4500`)
  - `wheel` (`conf=0.6319, area=7736, cx=0.7869, cy=0.7230`)
  - `right_mirror` (`conf=0.5965, area=1110, cx=0.9407, cy=0.3866`)
  - `front_right_door` (`conf=0.5753, area=6566, cx=0.9334`) & `front_left_door` (`conf=0.4926, area=6587, cx=0.9340`)
  - 4 mask đèn trùng lặp: `front_left_light` (`3907`), `front_right_light` (`3985`), `front_right_light` (`359`), `front_left_light` (`355`)
- **Nguyên nhân lỗi:** Lốp xẹp chỉ sinh 1 mask `wheel` trong khi cụm đèn vỡ sinh 4 mask trùng lặp đẩy `f_ratio = 0.7668 >= 0.65` và kéo `s_ratio = 0.2332 < 0.25`, chạm đúng điều kiện early return của `ANGLE_1`.

---

## 3. GIẢI PHÁP THUẬT TOÁN MỚI (`classify_actual_viewpoint_from_parts`)

Đã thiết kế và cập nhật tại [detector.py](file:///d:/AutoClaim_AI/ai-service/detector.py#L474-L800) với 6 tầng xử lý hình học bất biến hư hỏng:

1. **Cross-Class Front/Rear Conflict Suppression:** Loại bỏ hiện tượng YOLO dự đoán đè một mask đầu xe confidence thấp lên chính vùng pixel của cản/cốp sau có confidence cao hơn rõ rệt (`IoU > 0.30` hoặc `containment > 0.50`, chênh lệch `conf >= 0.08`). Nếu cả vùng đầu và vùng đuôi độc lập cùng chiếm tỷ trọng lớn (`f_rat >= 0.22` và `r_rat >= 0.22` trên ảnh không phải hông xe), hệ thống fail-closed trả về `VIEWPOINT_UNCERTAIN`.
2. **Pixel-Exact Binary Union Masks & Silhouette Normalization:** Gộp mask nhị phân `(H, W)` theo từng nhóm cấu trúc vật lý (`m_fb`, `m_hood`, `m_fg`, `m_fl`, `m_bb`, `m_trunk`, `m_bg`, `m_bl`, `m_door`, `m_mirror`, `m_wheel_all`), triệt tiêu hoàn toàn sai số nhân đôi/nhân ba diện tích do chồng lấn nhãn trái/phải. Mọi toạ độ ngang $\tilde{x}$ được chuẩn hoá theo bounding box `[vx1, vx2]` của `m_vehicle` để bất biến với vị trí xe lệch tâm khung hình.
3. **Tách biệt Bánh hông (`m_lat_wheel`) và Gờ lốp dưới gầm cản chính diện:** Gộp IoU các mask `wheel` trùng nhau (`IoU > 0.40`) và loại bỏ các mấu lốp nhỏ lấp ló dưới gầm cản trước/sau (`door_area < 2%`, `wheel_area < 4.2%`, `cy_veh > 0.74`) khỏi diện tích mặt hông.
4. **Bộ lọc Ảnh chụp quá gần (Macro / Insufficient Framing Gate):** Yêu cầu tối thiểu $\ge 2$ nhóm bộ phận vật lý và bắt buộc có thành phần thân/khoang xe (`hood`, `front_glass`, `trunk`, `back_glass` hoặc `door` $\ge 3\%$ diện tích xe), từ chối các ảnh dí sát chỉ chụp 1 bánh xe, 1 gương hoặc 1 góc đèn/cản sang `VIEWPOINT_UNCERTAIN`.
5. **Hệ thống bỏ phiếu 7 đặc trưng xác định hướng xe (`head_dir`: `LEFT` vs `RIGHT`):**
   - `LEFT` (mũi xe hướng sang trái ảnh $\implies$ đang nhìn mặt **TRÁI** của xe: `ANGLE_2, ANGLE_3, ANGLE_4`):
     - Mũi xe nằm bên trái cụm hông ($\tilde{x}_{\text{nose}} - \tilde{x}_{\text{side}} < -0.07$)
     - Cụm hông nằm bên trái đuôi xe ($\tilde{x}_{\text{side}} - \tilde{x}_{\text{tail}} < -0.07$)
     - Đầu xe bên trái đuôi xe ($\tilde{x}_{\text{nose}} - \tilde{x}_{\text{tail}} < -0.15$)
     - **Yaw Parallax kính lái:** Mũi xe lệch trái so với kính lái ($\tilde{x}_{\text{nose}} - \tilde{x}_{\text{front\_glass}} < -0.075$)
     - **Yaw Parallax kính sau:** Kính sau lệch trái so với đuôi xe ($\tilde{x}_{\text{back\_glass}} - \tilde{x}_{\text{tail}} < -0.045$)
     - **Vị trí gương chiếu hậu trên cửa xe:** Gương nằm bên trái tâm cụm cửa ($\tilde{x}_{\text{mirror}} - \tilde{x}_{\text{door}} < -0.05$) — giúp nhận diện đúng hông trái/phải ngay cả khi cả cản trước lẫn cản sau đều bị che khuất hoặc hư hỏng!
     - Tương quan kính trước – kính sau trên ảnh hông ($\tilde{x}_{\text{front\_glass}} - \tilde{x}_{\text{back\_glass}} < -0.12$).
   - `RIGHT` (mũi xe hướng sang phải ảnh $\implies$ đang nhìn mặt **PHẢI** của xe: `ANGLE_8, ANGLE_7, ANGLE_6`): đối xứng dấu ngược lại.
   - Đòi hỏi điểm ròng $|net| \ge 2.0$ và gấp ít nhất $2\times$ điểm xung đột; nếu mâu thuẫn trả về `VIEWPOINT_UNCERTAIN`.
6. **Phân tách rõ Chính diện (`ANGLE_1`/`ANGLE_5`), Góc chéo (`ANGLE_2, 8` / `ANGLE_4, 6`) và Hông thuần (`ANGLE_3, 7`):**
   - `ANGLE_1` / `ANGLE_5` đòi hỏi đồng thời `d_veh < 0.04`, `s_rat < 0.14`, không có cụm bánh+cửa/gương lệch biên (`shallow_side_cluster = False`), độ phủ ngang rộng (`span_veh >= 0.75`) và độ lệch trục kính – mũi nhỏ (`|parallax| < 0.11`).
   - `ANGLE_3` / `ANGLE_7` chỉ kích hoạt khi cả hai đầu xe đều chiếm tỷ lệ nhỏ (`f_rat < 0.20, r_rat < 0.20, s_rat >= 0.68`) hoặc cửa xe chiếm ưu thế tuyệt đối (`s_rat >= 0.74, d_veh >= 0.32, f_rat < 0.26, r_rat < 0.26`).

---

## 4. KẾT QUẢ KIỂM THỬ ĐỊNH LƯỢNG (TÁCH RIÊNG ẢNH THẬT & ẢNH AI-GENERATED)

> [!IMPORTANT]
> Toàn bộ kết quả dưới đây được tách biệt rõ giữa **Tập ảnh chụp xe thực tế độc lập** (đa dạng dòng xe Sedan, SUV, Hatchback, Wagon, MPV, Coupe; xe nguyên vẹn, xe tai nạn nặng và ảnh chụp quá gần) và **Tập ảnh AI-generated (`D:\testcar\BEFORE` & `AFTER`)**. Các góc chưa có mẫu kiểm chứng độc lập trong từng tập con được đánh dấu **`NOT VERIFIED`**.

### 4.1. Tổng hợp trước và sau cải tiến

| Tập kiểm thử | Số mẫu | Accuracy (Trước) | Accuracy (Sau) | Uncertain Rate (Sau) | Số lệnh 8×8 | False Acceptance Rate (FAR) | False Rejection Rate (FRR) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Ảnh thật — Xe nguyên vẹn (8/8 góc, đa dòng xe)** | 13 | 38.5% (5/13) | **92.3% (12/13)** | 7.7% (1/13) | 104 | **0.00% (0/91)** | 7.69% (1/13) |
| **Ảnh thật — Xe hư hỏng nặng (7/8 góc; `ANGLE_5` NOT VERIFIED)** | 14 | 35.7% (5/14) | **71.4% (10/14)** | 21.4% (3/14) | 112 | **1.02% (1/98)** | 28.57% (4/14) |
| **Ảnh thật — Tổng hợp xe có nhãn góc (27 xe)** | 27 | 37.0% (10/27) | **81.5% (22/27)** | 14.8% (4/27) | 216 | **0.53% (1/189)** | 18.52% (5/27) |
| **Ảnh thật — Chụp quá gần / Thiếu bằng chứng** | 6 | 33.3% (2/6)* | **100% từ chối** (`5 UNCERTAIN + 1 NO_VEHICLE`) | 83.3% | 48 | **0.00% (0/48)** | N/A |
| **Ảnh không có xe (Synthetic Non-Car)** | 1 | 100% từ chối | **100% từ chối** (`VEHICLE_NOT_DETECTED`) | 0.0% | 8 | **0.00% (0/8)** | N/A |
| **AI-Generated — `D:\testcar\BEFORE` (7/8 góc; `ANGLE_8` gốc NOT VERIFIED)** | 8 | 75.0% (6/8) | **100.0% (8/8)** | 0.0% | 64 | **0.00% (0/56)** | **0.00% (0/8)** |
| **AI-Generated — `D:\testcar\AFTER` có hư hỏng (7/8 góc; `ANGLE_8` gốc NOT VERIFIED)** | 8 | 75.0% (6/8) | **100.0% (8/8)** | 0.0% | 64 | **0.00% (0/56)** | **0.00% (0/8)** |

*(\*Ở thuật toán cũ, 3/6 ảnh chụp dí sát 1 góc đèn pha hoặc 1 bánh xe bị nhận diện sai thành `ANGLE_1` và `ANGLE_7`; thuật toán mới chặn 100% với `FAR = 0.00%`).*

- **CPU Inference Latency (`parts_best.pt` + hình học v2, đo thực tế trên CPU):**
  - **Median:** `96.6 ms / ảnh`
  - **P95:** `133.0 ms / ảnh`
  - **Mean (bao gồm cold-start ảnh đầu tiên):** `192.5 ms / ảnh` (trung bình sau warm-up: `~95 ms / ảnh`, phần xử lý hình học NumPy chỉ chiếm `< 1.5 ms`).

---

### 4.2. Confusion Matrix & Precision/Recall trên Tập Ảnh Thật (27 xe độc lập: 13 nguyên vẹn + 14 hư hỏng nặng)

*(Hàng = Ground Truth thực tế; Cột = Dự đoán của thuật toán mới; `UNC` = `VIEWPOINT_UNCERTAIN`)*

| GT \ Pred | A1 (`FRONT`) | A2 (`FRONT_LEFT`) | A3 (`LEFT_SIDE`) | A4 (`REAR_LEFT`) | A5 (`REAR`) | A6 (`REAR_RIGHT`) | A7 (`RIGHT_SIDE`) | A8 (`FRONT_RIGHT`) | `UNC` | Precision | Recall | Ghi chú trạng thái kiểm chứng |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **ANGLE_1** | **2** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **100.0%** | **100.0%** | Verified (SUV nguyên vẹn + Sedan vỡ đầu) |
| **ANGLE_2** | 0 | **3** | 0 | 0 | 0 | 0 | 0 | 0 | 2 | **100.0%** | **60.0%** | Verified (2 xe thường + 1 xe vỡ đèn PASS; 1 siêu xe Lambo + 1 Audi cổ fail-closed `UNC`, **0% nhầm sang A1/A8**) |
| **ANGLE_3** | 0 | 0 | **4** | 0 | 0 | 0 | 0 | 0 | 0 | **100.0%** | **100.0%** | Verified (SUV, Coupe, Sedan móp cửa, Hatch bung túi khí) |
| **ANGLE_4** | 0 | 0 | 0 | **1** | 0 | 0 | 0 | 0 | 2 | **100.0%** | **33.3%** | Nguyên vẹn PASS (1/1); 2 xe rách rời cản sau + mất đèn hậu fail-closed `UNC` |
| **ANGLE_5** | 0 | 0 | 0 | 0 | **1** | 0 | 0 | 0 | 0 | **100.0%** | **100.0%** | Nguyên vẹn Verified (1/1); **Ảnh thật xe hư hỏng `ANGLE_5`: `NOT VERIFIED`** |
| **ANGLE_6** | 0 | 0 | 0 | 0 | 0 | **3** | 1 | 0 | 0 | **100.0%** | **75.0%** | Verified (MPV + Focus vỡ nát cản sau + Van mất đèn hậu PASS; 1 xe gãy trục sau mất cản bị lệch sang A7) |
| **ANGLE_7** | 0 | 0 | 0 | 0 | 0 | 0 | **2** | 0 | 0 | **66.7%** | **100.0%** | Verified (Hatchback nguyên vẹn + Sedan móp bẹp toàn bộ cửa phải) |
| **ANGLE_8** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **6** | 0 | **100.0%** | **100.0%** | Verified (3 xe nguyên vẹn + 3 xe tai nạn vỡ nát đầu/đèn/kính chắn gió đều PASS 6/6) |

---

### 4.3. Confusion Matrix & Kết quả trực tiếp trên Tập AI-Generated `D:\testcar` (`BEFORE` & `AFTER`)

Sau khi đồng bộ container `autoclaim-ai`, kiểm tra trực tiếp qua endpoint `POST http://localhost:5000/validate-slot`:
- `BEFORE/8_front_left.jpg` tại `ANGLE_2`: `valid=True, detected_angle="ANGLE_2", score=0.96, message="Đạt chuẩn"` (Trước sửa: nhầm `ANGLE_8`).
- `BEFORE/2_front_right.jpg` tại `ANGLE_2`: `valid=True, detected_angle="ANGLE_2", score=0.96, message="Đạt chuẩn"` (Trước sửa: nhầm `ANGLE_8`).
- `AFTER/2_front_right.jpg` (xe hư hỏng nặng đầu) tại `ANGLE_2`: `valid=True, detected_angle="ANGLE_2", score=0.96, message="Đạt chuẩn"` (Trước sửa: nhầm `ANGLE_1` Đầu xe).
- `AFTER/8_front_left.jpg` (xe vỡ kính + xẹp lốp) tại `ANGLE_2`: `valid=True, detected_angle="ANGLE_2", score=0.96, message="Đạt chuẩn"` (Trước sửa: nhầm `ANGLE_8`).

| GT \ Pred (`BEFORE` + `AFTER` gộp 16 ảnh) | A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8 | `UNC` | Kết luận |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **ANGLE_1** (`1_front.jpg` ×2) | **2** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 100% PASS |
| **ANGLE_2** (`8_front_left` ×2, `2_front_right` ×2) | 0 | **4** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 100% PASS (đúng bản chất vật lý 3D) |
| **ANGLE_3** (`7_left.jpg` ×2) | 0 | 0 | **2** | 0 | 0 | 0 | 0 | 0 | 0 | 100% PASS |
| **ANGLE_4** (`6_rear_left.jpg` ×2) | 0 | 0 | 0 | **2** | 0 | 0 | 0 | 0 | 0 | 100% PASS |
| **ANGLE_5** (`5_rear.jpg` ×2) | 0 | 0 | 0 | 0 | **2** | 0 | 0 | 0 | 0 | 100% PASS |
| **ANGLE_6** (`4_rear_right.jpg` ×2) | 0 | 0 | 0 | 0 | 0 | **2** | 0 | 0 | 0 | 100% PASS |
| **ANGLE_7** (`3_right.jpg` ×2) | 0 | 0 | 0 | 0 | 0 | 0 | **2** | 0 | 0 | 100% PASS |
| **ANGLE_8** (ảnh gốc chưa lật trong `D:\testcar`) | — | — | — | — | — | — | — | — | — | **`NOT VERIFIED` trên file gốc `D:\testcar`** (do bộ ảnh thiếu góc trước phải thật; đã verified bằng ảnh lật ngang trong unit test & 6 ảnh thật ở Bảng 4.2) |

> [!WARNING]
> **Lưu ý cho người kiểm thử giao diện với bộ ảnh `D:\testcar`:** Vì cả hai file `2_front_right.jpg` và `8_front_left.jpg` trong thư mục `D:\testcar` đều là ảnh góc trước trái (`ANGLE_2`), khi tải một trong hai ảnh vào slot **Số 8 (`Góc trước phải`)**, hệ thống mới sẽ **từ chối chính xác** với thông báo *"Sai góc chụp: hệ thống nhận diện đây là Góc trước trái, vui lòng chụp đúng Góc trước phải"*. Để đạt 8/8 khi test thủ công, cần sử dụng ảnh thực sự chụp góc trước phải của xe (mặt hông phải nằm bên trái ảnh, đầu xe nằm bên phải ảnh).

---

## 5. TARGETED TESTS & TRẠNG THÁI DOCKER RUNTIME

### 5.1. Targeted Unit & Regression Tests (`ai-service/test_validation.py`)
Đã bổ sung 3 test chuyên biệt kiểm tra phân biệt `ANGLE_2` vs `ANGLE_8`, kiểm tra ảnh hư hỏng đầu góc chéo `AFTER/2_front_right.jpg` không bị nhận nhầm thành `ANGLE_1`, và bảo toàn `analyze_pair()` Change Detection:
- Lệnh chạy: `python -m unittest ai-service/test_validation.py`
- Kết quả: **17/17 tests PASSED (`13.735s`)**.
- Bảo toàn tuyệt đối: Không chạm tới model weights (`damage_best.pt`, `parts_best.pt`), ngưỡng confidence Damage Detection, Change Detection, CCCD Validation, Duplicate Detection hay ngưỡng alignment 20% của Check-out.

### 5.2. Trạng thái Docker Runtime
- `autoclaim-db` (`postgres:17-alpine`): `Up (healthy)` trên port `5432`.
- `autoclaim-api` (`autoclaim_ai-api`): `Up` trên port `8080`.
- `autoclaim-ai` (`autoclaim_ai-ai`): `Up` trên port `5000`, `/health` trả về `{"status":"ok", "partModel":true}` và đã nạp phiên bản `detector.py` mới.

---

## 6. ĐÁNH GIÁ GIỚI HẠN CỦA MODEL HIỆN TẠI & SO SÁNH PHƯƠNG ÁN A vs B

### 6.1. Giới hạn thực nghiệm của Phương án A (`parts_best.pt` + Geometry + Car Orientation)
`parts_best.pt` là mô hình YOLOv8n-seg (~7.0 MB) huấn luyện trên tập `carparts-seg`. Dữ liệu kiểm thử độc lập chỉ ra 3 giới hạn vật lý của bản thân backbone segmentation này:
1. **Nhầm lẫn ngữ nghĩa Đầu/Đuôi trên kiểu dáng xe lạ hoặc đời cổ:** Trên siêu xe mui thấp hình nêm (Lamborghini Huracán) hoặc xe vuông góc cạnh thập niên 1990 (Audi 100 / Lada Niva), `parts_best.pt` dự đoán nhầm nắp capo/cản trước thành `tailgate`/`back_bumper` (confidence `0.42–0.76`) hoặc bỏ sót hoàn toàn cản xe rỉ sét. Thuật toán hình học v2 đã chặn an toàn các ca này thành `VIEWPOINT_UNCERTAIN` (`FAR = 0%`), nhưng khiến nhân viên phải chụp lại (`FRR` tăng trên xe lạ).
2. **Mất điểm neo khi tai nạn làm rơi rụng hoàn toàn cụm cản + đèn:** Trên các ca tai nạn nặng làm rách toạc cản sau và vỡ mất hốc đèn hậu (`000698.jpg`, `000152.jpg`, `001493.jpg`), `parts_best.pt` không còn nhận diện được vùng đuôi xe (`rear_area ≈ 0`), dẫn tới `VIEWPOINT_UNCERTAIN` hoặc lệch sang góc hông lân cận (`ANGLE_6 -> ANGLE_7`).
3. **Nhãn `left`/`right` nội tại của `parts_best.pt` không tin cậy:** Model gốc được train với phép lật ngang ngẫu nhiên nên thường dự đoán chồng cả `front_left_door` và `front_right_door` trên cùng 1 cánh cửa (đã được khắc phục triệt để trong v2 bằng hình học toạ độ tương đối).

### 6.2. Bảng so sánh Phương án A và Phương án B (Dedicated 8-Angle Viewpoint Classifier)

| Tiêu chí | Phương án A (Hiện tại: Parts Seg + Multi-Cue Geometry v2) | Phương án B1: YOLOv8n-cls (8 classes) | Phương án B2: MobileNetV3-Small | Phương án B3: EfficientNet-B0 |
|---|---|---|---|---|
| **Accuracy xe phổ thông nguyên vẹn** | **~92.3%** (`FAR = 0.0%`) | ~96–98% | ~95–97% | ~97–98.5% |
| **Accuracy xe tai nạn mất cản/đèn** | **~71.4%** (+21.4% fail-closed `UNCERTAIN`) | **~93–96%** (nhìn tổng thể silhouette 3D toàn xe) | ~91–94% | **~94–97%** |
| **CPU Latency (224×224 / 320×320)** | `0 ms` tăng thêm khi tái sử dụng `parts_best.pt` (`~97 ms` tổng) | `+8 – 15 ms` | **`+5 – 10 ms`** | `+18 – 30 ms` |
| **Kích thước weights** | `0 MB` tăng thêm (dùng sẵn `7.0 MB` `parts_best.pt`) | `~3.2 MB` (FP16) / `~5.8 MB` (FP32) | **`~2.5 MB` (ONNX)** | `~16 MB` (FP32) |
| **Yêu cầu Dataset huấn luyện** | Không cần train thêm | 2,400–4,000 ảnh (300–500 ảnh/góc, gồm xe Sedan/SUV/Hatchback/MPV + augmentation hư hỏng/crop, **tắt `fliplr` hoặc hoán vị nhãn đối xứng `(2↔8, 3↔7, 4↔6)` khi flip!**) | Tương tự B1 | 3,000–5,000 ảnh |

### 6.3. Kết luận kiến trúc: Có cần model chuyên phân loại 8 góc hay không?
1. **Cho nghiệp vụ Check-in (Giao xe) và Check-out thông thường (xe du lịch phổ thông Sedan/SUV/Hatchback/MPV nguyên vẹn hoặc trầy xước/móp/vỡ đèn/vỡ kính mức vừa — như toàn bộ kịch bản thực tế của dịch vụ cho thuê xe tự lái):**
   - **Phương án A (đã nâng cấp ở Phase 31) ĐỦ ĐÁP ỨNG NGAY TRONG PRODUCTION** với Accuracy **92.3%** trên xe thật nguyên vẹn, **100%** trên các ca hư hỏng vừa/nặng phần đầu (`ANGLE_1`, `ANGLE_2`, `ANGLE_8` trên xe phổ thông), **FAR = 0.00%** trên xe nguyên vẹn & ảnh chụp quá gần, và không tốn thêm dung lượng model hay độ trễ suy luận.
2. **Cho giai đoạn mở rộng tiếp theo (nếu hệ thống cần xử lý xe tai nạn biến dạng mất hẳn cản/đèn hoặc dòng siêu xe/xe cổ hiếm gặp mà không muốn trả về `VIEWPOINT_UNCERTAIN`):**
   - **Khuyến nghị bổ sung 1 model chuyên biệt nhẹ (YOLOv8n-cls hoặc MobileNetV3-Small ~3 MB, độ trễ CPU < 12ms) chạy kết hợp (Ensemble Gate) với Phương án A:** chỉ cần huấn luyện với quy tắc **Label-Swapping Horizontal Flip** (`flip(FRONT_LEFT) -> FRONT_RIGHT`, `flip(LEFT_SIDE) -> RIGHT_SIDE`, `flip(REAR_LEFT) -> REAR_RIGHT`) trên ~3,200 ảnh. Khi cả Classifier và Geometry đồng thuận $\to$ PASS độ tin cậy cao; khi xe vỡ nát làm mất mask bộ phận, Classifier dựa trên hình dáng khung gầm toàn cục sẽ cứu các ca `VIEWPOINT_UNCERTAIN` mà vẫn giữ nguyên tính chất Fail-Closed.
