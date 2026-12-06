# BÁO CÁO AUDIT MÃ NGUỒN VÀ BASELINE HỆ THỐNG
**Tài liệu:** `docs/ai-integration/20_IMAGE_PREVALIDATION_SOURCE_AUDIT.md`  
**Ngày thực hiện:** 28/11/2026  
**Dự án:** AutoClaim_AI  
**Mục tiêu:** Khảo sát toàn diện hệ thống hiện tại, xác định hiện trạng module AI, Backend Spring Boot, Frontend React, và thiết lập baseline trước khi triển khai **Strict 8-Point Image Pre-Validation & Before/After Alignment Quality Gate**.

---

## 1. Môi trường và Git Baseline

- **Git Branch:** `Cong`
- **Git HEAD:** `12c197f` (*Merge pull request #12 from PhanCongDoanh/frontend*)
- **Working Tree:** `modified: frontend/package-lock.json` (chưa commit)
- **Dự án AI gốc:** `D:\CarAL` (đối chiếu `D:\AI_CAR`, không chỉnh sửa trực tiếp)
- **Model Weights SHA-256:**
  - `ai-service/weights/damage_best.pt`: `1D69215AC6A1C0110375BD0DA845062A11BBA47BC1DB45D77C5C17E03E4BE992`
  - `ai-service/weights/parts_best.pt`: `9C636158E1F4C078AE43E39639376A2EE4930FEB724FD20EDB14677AFF2B5886`
- **Docker Services:**
  - `autoclaim-ai`: Port 5000 (FastAPI), status Up
  - `autoclaim-api`: Port 8080 (Spring Boot 4.1.2 / Java 27), status Up
  - `autoclaim-db`: Port 5432 (Postgres 17-alpine), status Up (healthy)
- **Baseline Tests:**
  - **AI Service Test:** `python test_pair.py` thành công với 98 inliers trên ảnh thực tế `D:\testcar\BEFORE\1_front.jpg` và `AFTER\1_front.jpg`.
  - **Backend Test:** `BackendApplicationTests` và `PasswordPolicyTest` (9/9 tests pass, BUILD SUCCESS).
  - **Frontend Lint & Build:** `oxlint` 0 lỗi 0 cảnh báo; `vite build` thành công.

---

## 2. Bảng đối chiếu yêu cầu & Khảo sát mã nguồn thực tế

| Requirement | Existing implementation | File/Line | Reusable | Missing | Proposed change |
|---|---|---|---|---|---|
| **Layer 1: Image Decoding & EXIF Orientation** | `decode_image` bằng PIL `ImageOps.exif_transpose` chuyển sang OpenCV BGR | `ai-service/detector.py:87-94` | CÓ (100%) | Không | Tái sử dụng `decode_image` cho mọi luồng giải mã ảnh đầu vào. |
| **Layer 1: Image Quality Assessment** | Kiểm tra độ mờ Laplacian variance, độ sáng trung bình, cháy sáng overexposure trong `image_integrity.py` | `D:\AI_CAR\ai\inference\image_integrity.py:21-65` | CÓ (thuật toán) | Chưa có trong `ai-service/detector.py` và `app.py` | Đưa logic `check_image_quality` vào `ai-service`, bổ sung kiểm tra kích thước tối thiểu, tỉ lệ khung hình và trả mã lỗi chuẩn tiếng Việt. |
| **Layer 2: Vehicle Viewpoint Validation** | Heuristic hướng xe theo bộ phận nhận diện (cản trước, nắp capo, đèn trước, cản sau, đèn sau, cửa hông, bánh xe) | `D:\AI_CAR\ai\inference\pipeline.py:428-560` | CÓ (heuristic) | Chưa tích hợp vào `ai-service/app.py`; `detector.py` chỉ có `heuristic_part` và `visible_side` | Xây dựng bộ tiền thẩm định góc `validate_viewpoint` kết hợp parts segmentation và so khớp tương đồng với ảnh tham chiếu của slot. Nếu không đủ căn cứ, trả về `VIEWPOINT_UNCERTAIN`. |
| **Phase 3: SIFT/RANSAC Feature Matching & Homography** | `align_before_to_after` dùng cv2.SIFT_create (4000 features), FlannBasedMatcher, Lowe's ratio test 0.75, cv2.findHomography (RANSAC 5.0, MIN_INLIERS=25) | `ai-service/detector.py:103-132` | CÓ (100%) | Chưa tính định lượng `comparable_coverage` và `deviation_percent` | Tái sử dụng SIFT/RANSAC Homography, bổ sung tính diện tích vùng xe giao thoa (coverage) và loại bỏ homography méo hình/lật góc. |
| **Phase 3: Alignment Quality Gate (deviation <= 20%)** | Hiện tại `detector.py` fallback về scale đơn thuần `fallback_transform` nếu không căn chỉnh được | `ai-service/detector.py:135-139, 272-273` | Một phần | Chưa có ràng buộc Quality Gate; chưa chặn ảnh lệch > 20% | Bổ sung module tính `deviation_percent = 100 * (1 - comparable_coverage)`. Áp dụng `MAX_DEVIATION_PERCENT = 20.0` nghiêm ngặt (>= 20.01% từ chối; không căn chỉnh được từ chối). |
| **Phase 4: Exact Duplicate & Visual Duplicate Detection** | Chưa có | Không có | Không | Chưa có SHA-256 hash và pHash (perceptual hash) | Bổ sung kiểm tra SHA-256 (nội dung file) và pHash (phát hiện ảnh resize/nén/đổi tên) trong cùng session và đối chiếu BEFORE/AFTER. |
| **Phase 5: AI Pre-validation Slot Endpoint** | Chưa có. Chỉ có `POST /api/ai/detect` (xử lý toàn bộ session CHECK_OUT sau khi hoàn tất) | `ai-service/app.py:65-72` | Không | Chưa có `POST /validate-slot` | Bổ sung `POST /validate-slot` nhận `image`, `reference_image`, `expected_angle`, `inspection_type` trả về kết quả pre-validation chi tiết. |
| **Phase 2 & 6: Reference Image Resolution (Backend)** | Check-out lấy ảnh từ phiên CHECK_IN cùng booking qua `inspectionImageRepository.findBySession_SessionId` | `backend/.../InspectionServiceImpl.java:234-243` | CÓ (cho check-out) | Check-in chưa có nguồn 8 ảnh chuẩn lưu trong DB theo từng xe | Bổ sung bảng/entity `vehicle_reference_images` hoặc mapping 8 ảnh chuẩn cho xe. Check-out đối chiếu ảnh Check-in đã xác nhận của booking. |
| **Phase 6: Backend Slot Pre-validation Endpoint** | Chưa có | Không có | Không | Chưa có endpoint `POST /api/inspections/validate-slot` | Tạo endpoint `POST /api/inspections/validate-slot` để backend xác thực quyền, duplicate, lấy reference image tin cậy và gọi AI Service. |
| **Phase 6: Final Submission Gate (Backend)** | Backend chỉ kiểm tra số lượng ảnh đủ 8 hoặc 10, chưa kiểm tra trạng thái pre-validation của từng slot | `backend/.../InspectionServiceImpl.java:104, 165` | Một phần | Chưa kiểm tra 8 slot đều có status VALID với hash khớp | Bổ sung lưu vết session validation tạm thời, khi Check-in / Check-out bắt buộc toàn bộ 8 slot đều đạt VALID mới cho commit. |
| **Phase 7: Frontend Per-slot Validation** | Frontend hiển thị tick xanh ngay sau khi nén ảnh client-side (`isReady = Boolean(photo) && !isCompressing`) | `frontend/src/components/inspection/PhotoCaptureBox.tsx:41, 113-117`, `usePhotoCapture.ts:29-31` | Không (đây là bug) | Thiếu trạng thái `VALIDATING`, `VALID`, `INVALID`, `ERROR`; thiếu kết nối API validation | Tái cấu trúc `PhotoSlot` thành state machine. Chỉ hiển thị tick xanh khi backend/AI xác nhận VALID; hiển thị viền đỏ và thông báo lỗi khi INVALID. |
| **Phase 7: Progress Counter** | Đếm số lượng ảnh đã chọn: `readyCount = countReady(...)` | `frontend/src/components/inspection/VehicleAnglesStep.tsx:38-76` | Không | Không dựa vào trạng thái VALID | Chỉ tăng tiến độ khi slot đạt trạng thái VALID. |
| **Phase 7: Check-out Copywriting** | `VehicleAnglesStep.tsx:105` hiển thị text của Check-in ("Khi bấm Xác nhận cho thuê...") ngay cả khi ở trang Check-out | `frontend/src/components/inspection/VehicleAnglesStep.tsx:105-107` | Cần sửa | Thiếu text riêng cho Check-out | Cập nhật text đúng nghiệp vụ: "Khi bấm Gửi AI kiểm tra hư hại, hệ thống sẽ đối chiếu 8 ảnh nhận lại xe với 8 ảnh đã lưu khi giao xe để phát hiện hư hỏng mới." |

---

## 3. Nguyên nhân gây lỗi tick xanh ngay sau khi upload

1. **Client-side Hook `usePhotoCapture.ts`**:
   ```typescript
   export function isSlotReady(slot: PhotoSlot | undefined): boolean {
     return Boolean(slot?.photo) && !slot?.isCompressing
   }
   ```
   Hàm này chỉ kiểm tra xem file đã được nén xong ở trình duyệt hay chưa.
2. **Component `PhotoCaptureBox.tsx`**:
   ```typescript
   const isReady = Boolean(photo) && !isCompressing
   ...
   {variant === 'angle' && isReady && (
     <span className="... bg-emerald-500 ...">
       <Check className="..." />
     </span>
   )}
   ```
   Ngay khi sự kiện `onChange` xảy ra và `compressImage` kết thúc (chỉ mất ~50ms), component coi slot là đã sẵn sàng và hiển thị icon tick xanh `Check`.
3. **Tiến độ `readyCount`**:
   `readyCount` được tính bằng `countReady` (đếm số lượng slot có `isReady == true`). Do đó thanh tiến độ nhảy 1/8, 2/8... mà không hề gọi API kiểm tra góc chụp hay căn chỉnh.

---

## 4. Danh sách các file dự kiến chỉnh sửa và bổ sung

### 4.1. AI Service (`ai-service/`)
- `ai-service/detector.py`: Bổ sung module Image Quality (`validate_image_quality`), Perceptual Hash (`compute_phash`), Viewpoint Verification (`verify_viewpoint`), và Alignment Coverage Calculation (`calculate_alignment_deviation`).
- `ai-service/app.py`: Bổ sung endpoint `POST /validate-slot` và schema request/response theo hợp đồng API chuẩn.
- `ai-service/test_validation.py` (Mới): Unit tests và integration tests kiểm thử độc lập cho endpoint `POST /validate-slot`.

### 4.2. Backend Spring Boot (`backend/`)
- `backend/src/main/resources/db/migration/V9__add_vehicle_reference_images_and_validation.sql` (Mới): Tạo bảng `vehicle_reference_images` để lưu 8 ảnh mẫu của từng xe và bảng `slot_validations` lưu vết kiểm định.
- `backend/src/main/java/com/autoclaim/api/entity/VehicleReferenceImage.java` (Mới): Entity quản lý 8 ảnh chuẩn của xe.
- `backend/src/main/java/com/autoclaim/api/entity/SlotValidation.java` (Mới): Entity lưu kết quả pre-validation của từng slot.
- `backend/src/main/java/com/autoclaim/api/repository/VehicleReferenceImageRepository.java` (Mới).
- `backend/src/main/java/com/autoclaim/api/repository/SlotValidationRepository.java` (Mới).
- `backend/src/main/java/com/autoclaim/api/dto/request/ValidateSlotRequest.java` (Mới).
- `backend/src/main/java/com/autoclaim/api/dto/response/SlotValidationResponseDto.java` (Mới).
- `backend/src/main/java/com/autoclaim/api/service/AiServiceClient.java`: Bổ sung phương thức gọi `POST /validate-slot` tới AI Service.
- `backend/src/main/java/com/autoclaim/api/service/InspectionService.java` & `InspectionServiceImpl.java`:
  - Triển khai `validateSlot(bookingId, vehicleId, angleCode, sessionType, file)`.
  - Cập nhật `checkIn()` và `checkOut()`: Gatekeeper bắt buộc 8/8 slot phải VALID với hash khớp trước khi commit.
- `backend/src/main/java/com/autoclaim/api/controller/InspectionController.java`: Bổ sung endpoint `POST /api/inspections/validate-slot`.

### 4.3. Frontend React (`frontend/`)
- `frontend/src/types/inspection.ts`: Bổ sung type cho Slot Validation State (`EMPTY`, `VALIDATING`, `VALID`, `INVALID`, `ERROR`) và `SlotValidationResponse`.
- `frontend/src/hooks/usePhotoCapture.ts`: Nâng cấp `PhotoSlot` để lưu trạng thái validation, độ lệch `deviationPercent`, `errorCode`, `validationMessage`. Bổ sung hàm validate qua API, hỗ trợ hủy request cũ khi chọn ảnh mới (`AbortController` / request version).
- `frontend/src/components/inspection/PhotoCaptureBox.tsx`:
  - Loại bỏ tick xanh ngay khi chọn file.
  - Hiển thị spinner "Đang kiểm tra góc chụp...".
  - Hiển thị tick xanh + viền xanh khi `VALID`.
  - Hiển thị viền đỏ + icon cảnh báo + thông báo lỗi tiếng Việt + nút Chụp lại khi `INVALID`.
- `frontend/src/components/inspection/VehicleAnglesStep.tsx`: Cập nhật tiến độ chỉ đếm slot `VALID`. Cập nhật copywriting riêng cho Check-out.
- `frontend/src/pages/staff/CheckIn.tsx`: Tích hợp pre-validation và hiển thị ảnh tham chiếu chuẩn của xe.
- `frontend/src/pages/staff/check-out/CheckOutCaptureStep.tsx`: Tích hợp pre-validation đối chiếu với ảnh Check-in.
- `frontend/src/services/inspectionService.ts`: Bổ sung `validateSlot()`.

---

## 5. Kết luận Audit & Đánh giá Rủi ro
- **Khả thi:** Hệ thống AI hiện tại có sẵn module YOLO segmentation và SIFT/RANSAC alignment. Không cần train lại model weights.
- **Rủi ro kiểm soát:**
  1. *Thiếu ảnh chuẩn xe khi Check-in:* Cần seed 8 ảnh chuẩn cho các xe sẵn có trong DB từ bộ ảnh thực tế `D:\testcar\BEFORE` để đảm bảo hệ thống hoạt động ngay mà không bị thiếu dữ liệu.
  2. *Độ lệch góc (deviation metric):* Cần công thức toán học chính xác đo diện tích giao thoa vùng thân xe thực tế sau homography warping, tránh nhầm lẫn giữa nền cảnh và thân xe.
  3. *Nguyên tắc Fail-closed:* Tuyệt đối không fallback sang "VALID" nếu AI Service bị timeout hoặc lỗi.
