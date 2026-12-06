# Hướng dẫn triển khai miễn phí AutoClaim AI

Kiến trúc triển khai 4 tầng miễn phí (vẫn giữ nguyên tương thích 100% với `docker-compose.yml` ở máy local):

1. **Supabase** — PostgreSQL Database + S3-compatible Object Storage
2. **Hugging Face Spaces (Docker SDK)** — `ai-service/` (Python FastAPI + YOLOv8-seg, CPU 16GB RAM)
3. **Render (Docker Web Service)** — `backend/` (Spring Boot + Flyway + OpenPDF, 512MB RAM)
4. **Vercel (Vite React SPA)** — `frontend/`

---

## 1. Biến môi trường cần cấu hình theo từng dịch vụ

### A. Supabase (PostgreSQL + S3 Storage)
* Tạo 1 project mới trên [Supabase](https://supabase.com/).
* **Database:** Vào *Project Settings → Database → Connection string (Session Pooler — hỗ trợ IPv4, khuyên dùng cho Render & Hugging Face)* để lấy:
  * `Host` (vd: `aws-0-ap-southeast-1.pooler.supabase.com`)
  * `Port` (`5432`)
  * `Database` (`postgres`)
  * `User` (vd: `postgres.<project-ref>`)
  * `Password`
* **Storage (S3):** Vào *Storage → Tạo bucket public tên `autoclaim` → Project Settings → Storage → S3 Access Keys* để lấy:
  * `S3_ENDPOINT`: `https://<project-ref>.storage.supabase.co/storage/v1/s3`
  * `S3_REGION`: `ap-southeast-1` (khớp region của project)
  * `S3_BUCKET_NAME`: `autoclaim`
  * `S3_ACCESS_KEY` & `S3_SECRET_KEY`
  * `S3_PUBLIC_URL`: `https://<project-ref>.storage.supabase.co/storage/v1/object/public/autoclaim`

---

### B. Hugging Face Spaces (`ai-service/`, Docker SDK)
* Tạo Space mới → chọn **SDK: Docker (Blank)** → phần cứng **CPU basic (16GB RAM, miễn phí)**.
* Push nội dung thư mục `ai-service/` (bao gồm `weights/damage_best.pt`, `weights/parts_best.pt` qua Git LFS).
* Cấu hình **Variables / Secrets** trong *Settings*:

| Biến | Giá trị mẫu | Ghi chú |
|---|---|---|
| `DB_HOST` | `aws-0-ap-southeast-1.pooler.supabase.com` | Host Session Pooler của Supabase |
| `DB_PORT` | `5432` | Cổng PostgreSQL |
| `DB_NAME` | `postgres` | Tên DB Supabase |
| `DB_USER` | `postgres.<project-ref>` | User Supabase |
| `DB_PASSWORD` | `<mật khẩu DB>` | Đặt trong **Secrets** |
| `DB_SSLMODE` | `require` | Bắt buộc SSL khi kết nối Supabase |
| `DEVICE` | `cpu` | Suy luận CPU |
| `DAMAGE_MODEL` | `weights/damage_best.pt` | Trọng số YOLOv8 hư hại |
| `PART_MODEL` | `weights/parts_best.pt` | Trọng số YOLOv8 bộ phận xe |
| `APP_ENV` | `production` | Đặt `dev` nếu muốn bật cờ test ảnh trùng |
| `ALLOW_IDENTICAL_CHECKOUT_IMAGE` | `false` | Chỉ bật `true` khi `APP_ENV=dev` |

*(Không cần đặt `PORT` vì `ai-service/Dockerfile` mặc định lắng nghe `${PORT:-7860}` đúng chuẩn Hugging Face Spaces.)*

---

### C. Render (`backend/`, Docker Web Service)
* Tạo **Web Service** mới từ repo GitHub:
  * **Root Directory:** `backend`
  * **Runtime:** `Docker`
  * **Instance Type:** `Free (512MB RAM)`
* Cấu hình **Environment Variables**:

| Biến | Giá trị mẫu | Ghi chú |
|---|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require` | Thêm `?sslmode=require` |
| `SPRING_DATASOURCE_USERNAME` | `postgres.<project-ref>` | User Supabase |
| `SPRING_DATASOURCE_PASSWORD` | `<mật khẩu DB>` | Mật khẩu Supabase |
| `SPRING_JPA_SHOW_SQL` | `false` | Tắt log SQL trên production cho gọn |
| `S3_ENDPOINT` | `https://<project-ref>.storage.supabase.co/storage/v1/s3` | Endpoint S3 Supabase |
| `S3_REGION` | `ap-southeast-1` | Region Supabase |
| `S3_ACCESS_KEY` | `<S3 Access Key>` | Từ Supabase Storage |
| `S3_SECRET_KEY` | `<S3 Secret Key>` | Từ Supabase Storage |
| `S3_BUCKET_NAME` | `autoclaim` | Tên bucket public |
| `S3_PUBLIC_URL` | `https://<project-ref>.storage.supabase.co/storage/v1/object/public/autoclaim` | URL public đọc ảnh |
| `APP_AI_DETECT_URL` | `https://<hf-user>-<space-name>.hf.space/api/ai/detect` | URL Hugging Face Space |
| `APP_AI_STATUS_URL` | `https://<hf-user>-<space-name>.hf.space/api/ai/status` | URL Hugging Face Space |
| `APP_AI_VALIDATE_SLOT_URL` | `https://<hf-user>-<space-name>.hf.space/api/ai/validate-slot` | URL Hugging Face Space |
| `CORS_ALLOWED_ORIGINS` | `https://<your-app>.vercel.app,https://*.vercel.app,http://localhost:5173` | Cho phép Frontend Vercel |
| `JWT_SECRET` | `<chuỗi bí mật tối thiểu 32 ký tự>` | Dùng ký token HS256 |
| `APP_ENV` | `production` | Môi trường chạy |

*(Render tự truyền biến `PORT`; `backend/Dockerfile` đã cấu hình `-XX:MaxRAMPercentage=75.0` và `-Dserver.port=${PORT:-8080}`.)*

---

### D. Vercel (`frontend/`, Vite SPA)
* Import repo GitHub vào [Vercel](https://vercel.com/):
  * **Root Directory:** `frontend`
  * **Framework Preset:** `Vite`
  * **Build Command:** `npm run build`
  * **Output Directory:** `dist`
* Cấu hình **Environment Variables**:

| Biến | Giá trị mẫu | Ghi chú |
|---|---|---|
| `VITE_API_BASE_URL` | `https://<your-backend>.onrender.com/api` | Trỏ tới Render Backend (không cần dấu `/` cuối) |

* Tệp `frontend/vercel.json` đã cấu hình SPA rewrite (`/(.*)` → `/index.html`) để tải lại trang ở mọi route (`/staff/check-in`, `/admin/vehicles`, ...) không bị lỗi 404.

---

## 2. Thứ tự triển khai chuẩn & Health-check từng tầng

Triển khai theo thứ tự từ tầng dữ liệu lên giao diện:

1. **Bước 1 — Supabase:**
   * Tạo project + bucket public `autoclaim` + lấy thông tin DB Pooler và S3 keys.
   * *Kiểm tra:* Xác nhận truy cập được URL public của 1 ảnh mẫu trong bucket `autoclaim`.

2. **Bước 2 — Render (`backend/`):**
   * Deploy trước (hoặc song song AI) để Flyway tự động chạy migration `V1` → `V10` và seed dữ liệu khởi tạo lên Supabase PostgreSQL.
   * *Health-check:* Mở `https://<your-backend>.onrender.com/swagger-ui/index.html` hoặc gọi:
     ```bash
     curl -i https://<your-backend>.onrender.com/api/vehicles/counts
     ```
     Kỳ vọng trả `200 OK` kèm JSON `{ "AVAILABLE": ..., "RENTED": ..., "MAINTENANCE": ... }`.

3. **Bước 3 — Hugging Face Spaces (`ai-service/`):**
   * Deploy `ai-service/` và cập nhật 3 biến `APP_AI_*_URL` trên Render (nếu chưa điền ở bước 2).
   * *Health-check:*
     ```bash
     curl https://<hf-user>-<space-name>.hf.space/health
     ```
     Kỳ vọng trả `200 OK`:
     ```json
     {"status":"ok","damageClasses":{...},"partModel":true}
     ```

4. **Bước 4 — Vercel (`frontend/`):**
   * Điền `VITE_API_BASE_URL` rồi Deploy; kiểm tra lại biến `CORS_ALLOWED_ORIGINS` trên Render đã bao gồm domain Vercel chính thức.
   * *Health-check:*
     * Mở `https://<your-app>.vercel.app/login`, đăng nhập bằng tài khoản Admin/Staff.
     * Nhấn `F5` trực tiếp trên `/admin/vehicles` và `/staff/check-in` để xác nhận không bị `404`.
     * Kiểm tra DevTools → Network không có lỗi CORS và ảnh xe tải thành công từ Supabase S3.

---

## 3. Chạy Local (giữ nguyên 100% tương thích)

```bash
# Chạy db (5432) + api (8080) + ai (5000)
docker compose up -d --build

# Chạy frontend (5173, proxy /api -> localhost:8080)
cd frontend && npm run dev
```
