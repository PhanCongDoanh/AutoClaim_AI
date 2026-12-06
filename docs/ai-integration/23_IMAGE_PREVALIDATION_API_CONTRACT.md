# HỢP ĐỒNG API TIỀN THẨM ĐỊNH ẢNH (PRE-VALIDATION API CONTRACT)
**Tài liệu:** `docs/ai-integration/23_IMAGE_PREVALIDATION_API_CONTRACT.md`  
**Dự án:** AutoClaim_AI  

---

## 1. AI Service API

### `POST /validate-slot`
Tiền thẩm định chất lượng, nhận diện góc chụp và căn chỉnh Before/After cho 1 slot ảnh.

- **Content-Type:** `multipart/form-data`
- **Request Parameters:**
  - `image` (file, required): Dữ liệu nhị phân ảnh cần kiểm định.
  - `reference_image` (file, required): Dữ liệu nhị phân ảnh tham chiếu chuẩn (ảnh chuẩn xe khi Check-in, hoặc ảnh Check-in khi Check-out).
  - `expected_angle` (string, required): Mã góc yêu cầu (`ANGLE_1` đến `ANGLE_8`).
  - `inspection_type` (string, required): `CHECK_IN` hoặc `CHECK_OUT`.

- **Response Codes:**
  - `200 OK`: Xử lý thành công (kết quả có thể `valid: true` hoặc `valid: false` kèm mã lỗi nghiệp vụ).
  - `400 Bad Request`: Thiếu tham số bắt buộc hoặc định dạng file hỏng hoàn toàn.
  - `500 Internal Server Error`: Lỗi hệ thống nội bộ của AI Service.

#### Response Schema (JSON):
```json
{
  "valid": true,
  "expected_angle": "ANGLE_1",
  "detected_angle": "ANGLE_1",
  "viewpoint_verified": true,
  "viewpoint_score": 0.92,
  "viewpoint_score_type": "heuristic",
  "quality_passed": true,
  "quality_details": {
    "blur_score": 142.5,
    "brightness": 128.0,
    "width": 1280,
    "height": 960
  },
  "aligned": true,
  "alignment_reliable": true,
  "inliers": 84,
  "deviation_percent": 11.45,
  "comparable_coverage_percent": 88.55,
  "max_deviation_percent": 20.0,
  "error_code": null,
  "message": "Ảnh hợp lệ"
}
```

#### Ví dụ Response - Sai góc chụp (Wrong Viewpoint):
```json
{
  "valid": false,
  "expected_angle": "ANGLE_1",
  "detected_angle": "ANGLE_5",
  "viewpoint_verified": true,
  "viewpoint_score": 0.88,
  "viewpoint_score_type": "heuristic",
  "quality_passed": true,
  "aligned": false,
  "alignment_reliable": false,
  "inliers": 8,
  "deviation_percent": null,
  "comparable_coverage_percent": null,
  "max_deviation_percent": 20.0,
  "error_code": "WRONG_VIEWPOINT",
  "message": "Sai góc chụp: hệ thống nhận diện đây là Đuôi xe, vui lòng chụp đúng Đầu xe."
}
```

#### Ví dụ Response - Lệch góc quá mức (Excessive Deviation):
```json
{
  "valid": false,
  "expected_angle": "ANGLE_1",
  "detected_angle": "ANGLE_1",
  "viewpoint_verified": true,
  "viewpoint_score": 0.75,
  "viewpoint_score_type": "heuristic",
  "quality_passed": true,
  "aligned": true,
  "alignment_reliable": true,
  "inliers": 38,
  "deviation_percent": 26.8,
  "comparable_coverage_percent": 73.2,
  "max_deviation_percent": 20.0,
  "error_code": "EXCESSIVE_DEVIATION",
  "message": "Ảnh chụp bị lệch góc hoặc sai khung hình quá 20% so với ảnh đối chiếu, vui lòng căn chỉnh và chụp lại."
}
```

#### Bảng danh mục Error Codes:
- `INVALID_IMAGE`: File ảnh không đọc được hoặc hỏng cấu trúc.
- `IMAGE_TOO_BLURRY`: Ảnh bị rung mờ, thiếu độ nét (Laplacian var < 65.0).
- `IMAGE_TOO_DARK`: Ảnh quá tối (độ sáng trung bình < 45.0).
- `IMAGE_TOO_BRIGHT`: Ảnh quá sáng hoặc lóa đèn (độ sáng > 215.0).
- `LOW_RESOLUTION`: Kích thước ảnh quá nhỏ (< 480px).
- `VEHICLE_NOT_DETECTED`: Không phát hiện thấy xe hoặc bộ phận xe trong khung hình.
- `WRONG_VIEWPOINT`: Sai góc chụp (nhận diện được góc khác góc mong đợi).
- `VIEWPOINT_UNCERTAIN`: Không đủ bằng chứng để xác minh góc chụp một cách tin cậy.
- `ALIGNMENT_FAILED`: Không thể tìm điểm tương đồng để căn chỉnh với ảnh tham chiếu.
- `ALIGNMENT_UNRELIABLE`: Điểm khớp quá ít (< 25 inliers) hoặc ma trận biến đổi phối cảnh bị méo mó cực đoan.
- `EXCESSIVE_DEVIATION`: Độ lệch so với ảnh tham chiếu vượt quá 20.00%.
- `DUPLICATE_IMAGE`: Ảnh này đã được sử dụng ở một vị trí góc khác trong phiên.
- `REUSED_REFERENCE_IMAGE`: Ảnh Check-out trùng hoàn toàn với ảnh Check-in (tái sử dụng file cũ).
- `REFERENCE_IMAGE_MISSING`: Xe chưa có ảnh tham chiếu chuẩn cho góc này.
- `AI_SERVICE_UNAVAILABLE`: Không thể kết nối tới AI Service hoặc dịch vụ bị lỗi.
- `VALIDATION_TIMEOUT`: Quá thời gian chờ phản hồi từ AI Service.

---

## 2. Backend Spring Boot API

### `POST /api/inspections/validate-slot`
Endpoint trung gian do Frontend gọi khi người dùng chụp hoặc tải lên ảnh cho một slot. Backend tự động phân giải ảnh tham chiếu tin cậy và kiểm tra trùng lặp trước khi gọi AI.

- **Content-Type:** `multipart/form-data`
- **Request Parameters:**
  - `file` (MultipartFile, required): File ảnh người dùng chụp/chọn.
  - `expectedAngle` (string, required): `ANGLE_1` đến `ANGLE_8`.
  - `sessionType` (string, required): `CHECK_IN` hoặc `CHECK_OUT`.
  - `vehicleId` (UUID, required nếu là CHECK_IN): ID của xe đang giao.
  - `bookingId` (UUID, required nếu là CHECK_OUT): ID của booking đang nhận lại xe.
  - `clientSlotHashes` (string JSON, optional): Danh sách `{angleCode, sha256}` các slot đã upload trong phiên để kiểm tra trùng lặp race condition.

- **Backend Enforcement Workflow:**
  1. **Xác thực quyền & dữ liệu:** Kiểm tra người dùng đã đăng nhập, booking/xe tồn tại và đúng trạng thái (`AVAILABLE` cho Check-in, `RENTED` cho Check-out).
  2. **Kiểm tra Exact Duplicate (SHA-256):**
     - Tính hash SHA-256 của file vừa nhận.
     - So sánh với các ảnh đã được ghi nhận trong phiên hiện tại. Nếu trùng slot khác $\implies$ Trả lỗi `400` với mã `DUPLICATE_IMAGE`.
     - Nếu Check-out và hash trùng với ảnh Check-in tương ứng $\implies$ Trả lỗi `400` với mã `REUSED_REFERENCE_IMAGE`.
  3. **Phân giải Reference Image tin cậy:**
     - Nếu `CHECK_IN`: Lấy ảnh chuẩn từ bảng `vehicle_reference_images` theo `(vehicle_id, angle_code)`. Nếu không có $\implies$ Trả lỗi `REFERENCE_IMAGE_MISSING`.
     - Nếu `CHECK_OUT`: Lấy ảnh đã xác nhận từ phiên `CHECK_IN` của booking hiện tại theo `angle_code`. Nếu không có $\implies$ Trả lỗi `REFERENCE_IMAGE_MISSING`.
  4. **Gọi AI Service:**
     - Forward `image`, `reference_image`, `expected_angle`, `inspection_type` tới `POST /validate-slot`.
  5. **Lưu vết và phản hồi:**
     - Ghi nhận trạng thái kiểm định vào cache/DB tạm thời cho session.
     - Trả về `SlotValidationResponseDto` cho Frontend.

#### Response DTO Schema:
```json
{
  "valid": true,
  "angleCode": "ANGLE_1",
  "detectedAngle": "ANGLE_1",
  "viewpointVerified": true,
  "aligned": true,
  "alignmentReliable": true,
  "deviationPercent": 11.45,
  "maxDeviationPercent": 20.0,
  "fileHash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "referenceImageUrl": "https://.../references/vehicle-1/ANGLE_1.jpg",
  "errorCode": null,
  "message": "Ảnh hợp lệ"
}
```

### `GET /api/vehicles/{id}/references`
Lấy danh sách URL 8 ảnh tham chiếu chuẩn của xe để hiển thị ảnh mẫu trên giao diện Check-in.
- **Response:**
```json
{
  "vehicleId": "e12d84f7-fed2-4cb6-9f13-a898dc3706de",
  "references": {
    "ANGLE_1": "https://.../references/e12d84f7.../ANGLE_1.jpg",
    "ANGLE_2": "https://.../references/e12d84f7.../ANGLE_2.jpg",
    "ANGLE_3": "https://.../references/e12d84f7.../ANGLE_3.jpg",
    "ANGLE_4": "https://.../references/e12d84f7.../ANGLE_4.jpg",
    "ANGLE_5": "https://.../references/e12d84f7.../ANGLE_5.jpg",
    "ANGLE_6": "https://.../references/e12d84f7.../ANGLE_6.jpg",
    "ANGLE_7": "https://.../references/e12d84f7.../ANGLE_7.jpg",
    "ANGLE_8": "https://.../references/e12d84f7.../ANGLE_8.jpg"
  }
}
```

### `Final Gatekeeper` trên `POST /api/inspections/check-in` và `POST /api/inspections/check-out`
Khi nhấn "Xác nhận cho thuê" hoặc "Gửi AI kiểm tra hư hại":
- Backend duyệt qua toàn bộ 8 file gửi lên trong request multipart.
- Tính lại SHA-256 hash của từng file.
- Kiểm tra tính duy nhất (8 hash phân biệt) và đối chiếu với kết quả validation đã lưu.
- Nếu có bất kỳ slot nào chưa VALID hoặc hash không khớp $\implies$ Từ chối giao dịch với mã lỗi `422 Unprocessable Entity` và trả danh sách các slot không hợp lệ.
