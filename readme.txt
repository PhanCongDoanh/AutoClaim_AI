==========================================================================================
                    AUTOCLAIM AI - HỆ THỐNG KIỂM ĐỊNH HƯ HẠI XE THUÊ BẰNG AI
          HƯỚNG DẪN CÀI ĐẶT, CẤU HÌNH, TRIỂN KHAI VÀ CHẠY CHƯƠNG TRÌNH (readme.txt)
==========================================================================================

Repository : https://github.com/PhanCongDoanh/AutoClaim_AI
Áp dụng cho: commit cfdd3a4 (18/12/2026) trở về sau

MỤC LỤC
  1. Giới thiệu và kiến trúc
  2. Yêu cầu hệ thống
  3. Cấu trúc thư mục
  4. Chuẩn bị dịch vụ: PostgreSQL và Supabase Storage
  5. Cài đặt và chạy trên máy cá nhân (local)
       5.1 Bước 1 - Cơ sở dữ liệu PostgreSQL
       5.2 Bước 2 - Backend (Spring Boot)
       5.3 Bước 3 - AI Service (FastAPI + YOLOv8)
       5.4 Bước 4 - Frontend (React)
  6. Bảng biến môi trường (cấu hình)
  7. Chạy bằng Docker
  8. Triển khai lên Internet (cloud)
  9. Hướng dẫn sử dụng nhanh (kịch bản demo)
 10. Kiểm thử
 11. Lỗi thường gặp và cách khắc phục
 12. Lưu ý bảo mật


==========================================================================================
1. GIỚI THIỆU VÀ KIẾN TRÚC
==========================================================================================

AutoClaim AI chuẩn hoá việc kiểm tra xe khi giao xe (check-in) và trả xe (check-out).
Nhân viên chụp 8 góc xe theo khung chuẩn. AI kiểm tra chất lượng ảnh, so sánh từng
cặp ảnh cùng góc (YOLOv8-seg + SIFT/RANSAC) và chỉ ghi nhận HƯ HẠI MỚI. Nhân viên rà
soát, hoàn tất phiên và xuất biên bản PDF.

Hệ thống gồm 4 thành phần chạy độc lập và 1 dịch vụ lưu trữ bên ngoài:

  +-------------------+  HTTPS/REST   +--------------------+   HTTP    +-------------------+
  | Frontend (React)  | ------------> | Backend            | --------> | AI Service        |
  | cổng 5173         |               | (Spring Boot)      |           | (FastAPI, YOLOv8) |
  +-------------------+               | cổng 8080          |           | cổng 5000         |
           |                          +--------------------+           +-------------------+
           |  hiển thị ảnh                |          |                    |          |
           v                              v          | SQL                | SQL      | tải ảnh
  +-------------------------------------------+      v                    v          |
  | Supabase Storage (API chuẩn S3) - lưu ảnh |   +-------------------------------+  |
  +-------------------------------------------+   | PostgreSQL (cổng 5432)        |  |
           ^                                      +-------------------------------+  |
           +-------------------------------------------------------------------------+

  Thành phần      Công nghệ                                              Thư mục
  -------------   ----------------------------------------------------   -------------
  Frontend        React 19, TypeScript, Vite 8, Tailwind CSS             frontend/
  Backend         Java 27, Spring Boot 4.1.2, Spring Security (JWT),     backend/
                  Spring Data JPA, Flyway, OpenPDF, AWS SDK v2 (S3)
  AI Service      Python 3.11, FastAPI, Ultralytics YOLOv8-seg, OpenCV   ai-service/
  Cơ sở dữ liệu   PostgreSQL 16 (khuyến nghị)                            (cài riêng)
  Lưu trữ ảnh     Supabase Storage (S3-compatible)                       (dịch vụ ngoài)


==========================================================================================
2. YÊU CẦU HỆ THỐNG
==========================================================================================

2.1 Phần mềm cần cài

  Phần mềm            Phiên bản        Dùng cho              Kiểm tra bằng lệnh
  -----------------   --------------   -------------------   ---------------------------
  JDK                 27               Backend               java -version
  Apache Maven        3.9 trở lên      Build backend         mvn -v
  Node.js             22 LTS (>=20.19) Frontend              node -v
  npm                 đi kèm Node.js   Frontend              npm -v
  Python              3.11             AI Service            python --version
  PostgreSQL          16 (hoặc 14+)    Cơ sở dữ liệu         psql --version
  Git                 bất kỳ           Tải mã nguồn          git --version
  Docker Desktop      (tuỳ chọn)       Chạy bằng container   docker -v

  Lưu ý:
  - Repo KHÔNG có Maven Wrapper (mvnw), nên phải cài Maven riêng.
  - Backend cần đúng JDK 27 (khai báo <java.version>27</java.version> trong pom.xml).
  - Nếu không muốn cài PostgreSQL, có thể chạy PostgreSQL bằng Docker (mục 5.1).

2.2 Phần cứng
  - RAM: tối thiểu 8 GB (AI Service chiếm khoảng 1,5-2,5 GB khi chạy).
  - Không cần GPU: AI chạy suy luận bằng CPU.
  - Dung lượng trống: khoảng 5 GB (thư viện Python/PyTorch, Maven, node_modules).

2.3 Cổng mạng sử dụng
  5173 (Frontend), 8080 (Backend), 5000 (AI Service), 5432 (PostgreSQL).
  Các cổng này phải còn trống trước khi chạy.


==========================================================================================
3. CẤU TRÚC THƯ MỤC
==========================================================================================

  AutoClaim_AI/
  |-- backend/                    Spring Boot API
  |   |-- pom.xml
  |   |-- Dockerfile
  |   `-- src/main/
  |       |-- java/com/autoclaim/api/   controller, service, repository, entity, dto,
  |       |                             security, config, exception, validation
  |       `-- resources/
  |           |-- application.properties    cấu hình (đọc từ biến môi trường)
  |           |-- db/migration/             15 file Flyway (V1 -> V15), tự chạy khi khởi động
  |           `-- fonts/                    font tiếng Việt cho PDF
  |-- ai-service/                 FastAPI + YOLOv8
  |   |-- app.py                  API: /health, /api/ai/validate-slot, /api/ai/detect,
  |   |                           /api/ai/status/{id}
  |   |-- detector.py             YOLOv8-seg, kiểm tra chất lượng ảnh, SIFT/RANSAC, so khớp
  |   |-- db.py                   đọc/ghi PostgreSQL
  |   |-- requirements.txt
  |   |-- .env.example            mẫu cấu hình
  |   |-- weights/                damage_best.pt, parts_best.pt (đã có sẵn trong repo)
  |   `-- test_pair.py ...        script kiểm thử AI
  |-- frontend/                   React + Vite
  |   |-- package.json
  |   |-- .env.example            mẫu cấu hình
  |   `-- src/
  |-- docker-compose.yml          chạy Backend bằng Docker
  |-- DEPLOY.md                   hướng dẫn triển khai cloud chi tiết
  `-- readme.txt                  tài liệu này


==========================================================================================
4. CHUẨN BỊ DỊCH VỤ: POSTGRESQL VÀ SUPABASE STORAGE
==========================================================================================

4.1 PostgreSQL
  Cần một database trống, ví dụ tên "autoclaim_db". KHÔNG cần tạo bảng bằng tay:
  Backend dùng Flyway, tự tạo toàn bộ bảng và extension (uuid-ossp, unaccent) ở lần
  khởi động đầu tiên. Cách tạo database xem mục 5.1.

4.2 Supabase Storage (bắt buộc - nơi lưu ảnh)
  Hệ thống lưu mọi ảnh (CCCD, 8 góc xe, ảnh tham chiếu xe) qua API chuẩn S3.
  1. Đăng ký và tạo project tại https://supabase.com (gói miễn phí là đủ).
  2. Vào Storage -> New bucket -> tên: autoclaim -> bật "Public bucket".
  3. Vào Project Settings -> Storage -> S3 Access Keys -> tạo key mới. Ghi lại:
       S3_ENDPOINT    = https://<project-ref>.storage.supabase.co/storage/v1/s3
       S3_REGION      = region của project (ví dụ ap-southeast-1)
       S3_ACCESS_KEY  = <Access key ID>
       S3_SECRET_KEY  = <Secret access key>
       S3_BUCKET_NAME = autoclaim
       S3_PUBLIC_URL  = https://<project-ref>.storage.supabase.co/storage/v1/object/public/autoclaim
     (<project-ref> là mã project, xem trong URL của trang quản trị Supabase.)

  Có thể dùng luôn PostgreSQL của Supabase thay cho PostgreSQL cài trên máy
  (Project Settings -> Database -> Connection string, chọn "Session pooler").


==========================================================================================
5. CÀI ĐẶT VÀ CHẠY TRÊN MÁY CÁ NHÂN (LOCAL)
==========================================================================================

THỨ TỰ BẮT BUỘC: (1) PostgreSQL -> (2) Backend -> (3) AI Service -> (4) Frontend
  Lý do: Backend phải chạy trước để Flyway tạo bảng; AI Service đọc/ghi chính các bảng đó.

Tải mã nguồn:
    git clone https://github.com/PhanCongDoanh/AutoClaim_AI.git
    cd AutoClaim_AI

------------------------------------------------------------------------------------------
5.1 BƯỚC 1 - CƠ SỞ DỮ LIỆU POSTGRESQL
------------------------------------------------------------------------------------------
  Cách A - Chạy PostgreSQL bằng Docker (nhanh nhất):
    docker run -d --name autoclaim-db -p 5432:5432 ^
      -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=autoclaim_db postgres:16
    (Trên macOS/Linux thay dấu ^ cuối dòng bằng dấu \ )

  Cách B - PostgreSQL đã cài trên máy:
    psql -U postgres -c "CREATE DATABASE autoclaim_db;"

  Kết quả: database autoclaim_db chạy ở localhost:5432, user postgres.

------------------------------------------------------------------------------------------
5.2 BƯỚC 2 - BACKEND (SPRING BOOT, CỔNG 8080)
------------------------------------------------------------------------------------------
  a) Đặt biến môi trường (thay giá trị trong <...> bằng thông tin của bạn, xem mục 4).

     Windows (PowerShell):
       cd backend
       $env:SPRING_DATASOURCE_URL="jdbc:postgresql://localhost:5432/autoclaim_db"
       $env:SPRING_DATASOURCE_USERNAME="postgres"
       $env:SPRING_DATASOURCE_PASSWORD="postgres"
       $env:S3_ENDPOINT="https://<project-ref>.storage.supabase.co/storage/v1/s3"
       $env:S3_REGION="ap-southeast-1"
       $env:S3_ACCESS_KEY="<access-key>"
       $env:S3_SECRET_KEY="<secret-key>"
       $env:S3_BUCKET_NAME="autoclaim"
       $env:S3_PUBLIC_URL="https://<project-ref>.storage.supabase.co/storage/v1/object/public/autoclaim"
       $env:JWT_SECRET="<chuoi-bi-mat-ngau-nhien-toi-thieu-32-ky-tu>"
       $env:APP_AI_DETECT_URL="http://localhost:5000/api/ai/detect"
       $env:APP_AI_STATUS_URL="http://localhost:5000/api/ai/status"
       $env:APP_AI_VALIDATE_SLOT_URL="http://localhost:5000/api/ai/validate-slot"

     macOS / Linux (bash, zsh):
       cd backend
       export SPRING_DATASOURCE_URL="jdbc:postgresql://localhost:5432/autoclaim_db"
       export SPRING_DATASOURCE_USERNAME="postgres"
       export SPRING_DATASOURCE_PASSWORD="postgres"
       export S3_ENDPOINT="https://<project-ref>.storage.supabase.co/storage/v1/s3"
       export S3_REGION="ap-southeast-1"
       export S3_ACCESS_KEY="<access-key>"
       export S3_SECRET_KEY="<secret-key>"
       export S3_BUCKET_NAME="autoclaim"
       export S3_PUBLIC_URL="https://<project-ref>.storage.supabase.co/storage/v1/object/public/autoclaim"
       export JWT_SECRET="<chuoi-bi-mat-ngau-nhien-toi-thieu-32-ky-tu>"
       export APP_AI_DETECT_URL="http://localhost:5000/api/ai/detect"
       export APP_AI_STATUS_URL="http://localhost:5000/api/ai/status"
       export APP_AI_VALIDATE_SLOT_URL="http://localhost:5000/api/ai/validate-slot"

     Biến môi trường chỉ có hiệu lực trong cửa sổ terminal hiện tại. Mở terminal mới thì
     phải đặt lại (hoặc cấu hình trong IntelliJ: Run -> Edit Configurations ->
     Environment variables).

  b) Chạy backend (cùng cửa sổ terminal vừa đặt biến):
       mvn spring-boot:run

     Hoặc đóng gói thành file JAR rồi chạy:
       mvn clean package -DskipTests
       java -Duser.timezone=Asia/Ho_Chi_Minh -jar target/*.jar
       (Trên Windows, gõ tên file JAR đầy đủ trong thư mục target thay cho *.jar)

  c) Lần chạy đầu tiên, backend tự động:
     - Chạy 15 migration Flyway để tạo bảng.
     - Tạo 2 tài khoản mặc định (xem mục 9):
         admin@autoclaim.vn / 123456   (ADMIN)
         staff@autoclaim.vn / 123456   (STAFF)

  d) Kiểm tra: mở http://localhost:8080/swagger-ui/index.html
     Thấy trang tài liệu API (Swagger UI) là backend đã chạy.

------------------------------------------------------------------------------------------
5.3 BƯỚC 3 - AI SERVICE (FASTAPI + YOLOV8, CỔNG 5000)
------------------------------------------------------------------------------------------
  Mở một terminal MỚI:

  a) Tạo môi trường ảo Python:
       cd ai-service
       python -m venv .venv
       Windows:      .venv\Scripts\activate
       macOS/Linux:  source .venv/bin/activate

  b) Cài PyTorch bản CPU TRƯỚC (nhẹ hơn nhiều so với bản CUDA), rồi cài thư viện còn lại:
       pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
       pip install -r requirements.txt

  c) Tạo file cấu hình .env từ file mẫu:
       Windows:      copy .env.example .env
       macOS/Linux:  cp .env.example .env
     Mở .env và sửa thông tin database cho TRÙNG với database của backend:
       DB_HOST=localhost
       DB_PORT=5432
       DB_NAME=autoclaim_db
       DB_USER=postgres
       DB_PASSWORD=postgres
       DB_SSLMODE=prefer          (dùng "require" nếu là PostgreSQL của Supabase)
     Các dòng còn lại (DAMAGE_MODEL, PART_MODEL, DEVICE, ngưỡng) giữ nguyên.

  d) Kiểm tra file model đã có trong ai-service/weights/:
       damage_best.pt   (model phát hiện hư hại)
       parts_best.pt    (model nhận diện bộ phận xe)

  e) Chạy AI Service:
       uvicorn app:app --host 0.0.0.0 --port 5000

     Lần khởi động đầu mất khoảng 10-30 giây để nạp model.

  f) Kiểm tra:
       http://localhost:5000/health   ->  {"status":"ok", ... ,"partModel":true}
       http://localhost:5000/docs     ->  trang thử API của FastAPI

------------------------------------------------------------------------------------------
5.4 BƯỚC 4 - FRONTEND (REACT + VITE, CỔNG 5173)
------------------------------------------------------------------------------------------
  Mở một terminal MỚI:

       cd frontend
       Windows:      copy .env.example .env
       macOS/Linux:  cp .env.example .env
       npm ci
       npm run dev

  File .env chỉ có một biến: VITE_API_BASE_URL=/api
  Khi chạy local, Vite tự chuyển tiếp (proxy) mọi request /api sang
  http://localhost:8080 (xem frontend/vite.config.ts), nên không cần sửa gì.

  Mở trình duyệt: http://localhost:5173  -> trang đăng nhập.

  Dùng trên điện thoại trong cùng mạng Wi-Fi (để chụp ảnh bằng camera điện thoại):
       npm run dev -- --host
  rồi mở địa chỉ "Network: http://<IP-máy-tính>:5173" mà Vite in ra.
  Lưu ý: trình duyệt chỉ cho truy cập camera trên localhost hoặc HTTPS; qua địa chỉ IP
  thường vẫn chọn ảnh từ thư viện được, nhưng camera trong ứng dụng có thể bị chặn.

  Build bản production (thư mục kết quả: frontend/dist):
       npm run build
       npm run preview          (xem thử bản build)


==========================================================================================
6. BẢNG BIẾN MÔI TRƯỜNG (CẤU HÌNH)
==========================================================================================

6.1 Backend (đọc trong backend/src/main/resources/application.properties)

  Biến                              Mặc định / ví dụ                      Ý nghĩa
  -------------------------------   -----------------------------------   -------------------------------
  PORT                              8080                                  Cổng backend
  SPRING_DATASOURCE_URL             jdbc:postgresql://localhost:5432/...  Chuỗi kết nối PostgreSQL
                                    (thêm ?sslmode=require khi dùng Supabase)
  SPRING_DATASOURCE_USERNAME        postgres                              User database
  SPRING_DATASOURCE_PASSWORD        (bắt buộc đặt)                        Mật khẩu database
  SPRING_JPA_SHOW_SQL               true                                  In câu SQL ra log ("false" khi
                                                                          triển khai thật)
  S3_ENDPOINT                       (xem mục 4.2)                         Endpoint S3 của Supabase
  S3_REGION                         ap-southeast-1                        Region
  S3_ACCESS_KEY / S3_SECRET_KEY     (bắt buộc đặt)                        Khoá truy cập Storage
  S3_BUCKET_NAME                    autoclaim                             Tên bucket
  S3_PUBLIC_URL                     (xem mục 4.2)                         URL công khai đọc ảnh
  JWT_SECRET                        (bắt buộc đặt, >= 32 ký tự)           Khoá ký token đăng nhập
  JWT_EXPIRATION_MS                 86400000 (24 giờ)                     Thời hạn token
  CORS_ALLOWED_ORIGINS              http://localhost:5173,                Địa chỉ frontend được gọi API
                                    https://*.vercel.app
  APP_AI_DETECT_URL                 http://localhost:5000/api/ai/detect   URL AI: phân tích hư hại
  APP_AI_STATUS_URL                 http://localhost:5000/api/ai/status   URL AI: tiến độ
  APP_AI_VALIDATE_SLOT_URL          http://localhost:5000/api/ai/         URL AI: kiểm định ảnh
                                    validate-slot
  APP_AI_VALIDATE_SLOT_TIMEOUT_SECONDS  60                                Thời gian chờ kiểm định 1 ảnh
  APP_STAFF_ALLOWED_EMAIL_DOMAINS   autoclaim.vn                          Tên miền email được phép khi
                                                                          tạo nhân viên (phân cách dấu ,)
  APP_CCCD_RETENTION                12d                                   Thời gian giữ ảnh CCCD sau khi
                                                                          trả xe (demo: 3m = 3 phút)
  APP_CCCD_PURGE_CRON               0 0 3 * * *                           Lịch xoá CCCD (cron 6 trường,
                                                                          giờ Việt Nam; demo: 0 * * * * *)
  APP_CCCD_PURGE_ENABLED            true                                  Bật/tắt lượt xoá theo lịch
  APP_CCCD_PURGE_ON_STARTUP         true                                  Bật/tắt lượt xoá bù khi khởi động
  APP_ENV                           production                            "dev" để bật cờ thử nghiệm
  ALLOW_IDENTICAL_CHECKOUT_IMAGE    false                                 Chỉ có tác dụng khi APP_ENV=dev:
                                                                          cho dùng lại ảnh check-in khi trả
                                                                          xe (chỉ để test)

6.2 AI Service (file ai-service/.env hoặc biến môi trường)

  Biến                    Mặc định                    Ý nghĩa
  ---------------------   -------------------------   ------------------------------------------
  DB_HOST / DB_PORT       localhost / 5432            PostgreSQL (TRÙNG với database của backend)
  DB_NAME                 autoclaim_db                Tên database
  DB_USER / DB_PASSWORD   postgres / (bắt buộc đặt)   Tài khoản database
  DB_SSLMODE              prefer                      "require" khi dùng PostgreSQL cloud
  DAMAGE_MODEL            weights/damage_best.pt      Model hư hại
  PART_MODEL              weights/parts_best.pt       Model bộ phận xe
  DEVICE                  cpu                         "cpu" hoặc "cuda" nếu có GPU NVIDIA
  CONF_AFTER              0.35                        Ngưỡng tin cậy ảnh trả xe
  CONF_BEFORE             0.15                        Ngưỡng tin cậy ảnh giao xe
  IOU_THR                 0.6                         IoU để coi là vết cũ
  CONTAIN_THR             0.5                         Tỉ lệ bị phủ để coi là vết cũ
  MIN_INLIERS             25                          Số điểm khớp tối thiểu (RANSAC)
  MAX_DEVIATION_PERCENT   20                          Độ lệch khung tối đa khi trả xe (%)
  APP_ENV / ALLOW_IDENTICAL_CHECKOUT_IMAGE            Giống backend (chỉ dùng khi test)
  PORT                    7860 (khi chạy bằng Docker) Cổng khi chạy trong container

6.3 Frontend (file frontend/.env)

  Biến                Local     Khi triển khai
  -----------------   -------   -------------------------------------------------------
  VITE_API_BASE_URL   /api      https://<địa-chỉ-backend>/api   (không có dấu / ở cuối)

  Lưu ý: biến VITE_ được gắn vào lúc build. Đổi giá trị thì phải build lại frontend.


==========================================================================================
7. CHẠY BẰNG DOCKER
==========================================================================================

7.1 Backend bằng docker-compose
  File docker-compose.yml hiện chỉ có service "api" (backend) và đang trỏ tới
  database/AI trên cloud của nhóm. Để chạy với máy của bạn, sửa phần "environment"
  của service api theo bảng mục 6.1, ví dụ:
       SPRING_DATASOURCE_URL: jdbc:postgresql://host.docker.internal:5432/autoclaim_db
       APP_AI_DETECT_URL: http://host.docker.internal:5000/api/ai/detect
       APP_AI_STATUS_URL: http://host.docker.internal:5000/api/ai/status
       APP_AI_VALIDATE_SLOT_URL: http://host.docker.internal:5000/api/ai/validate-slot
       (cùng các biến S3_*, JWT_SECRET)
  ("host.docker.internal" là địa chỉ của máy thật nhìn từ bên trong container.)

  Chạy:
       docker compose up -d --build
       docker compose logs -f api        (xem log)
       docker compose down               (dừng)

7.2 AI Service bằng Docker
       cd ai-service
       docker build -t autoclaim-ai .
       docker run -d --name autoclaim-ai -p 5000:5000 -e PORT=5000 --env-file .env autoclaim-ai
  Trong file .env dùng cho container, đặt DB_HOST=host.docker.internal nếu PostgreSQL
  chạy trên máy thật.

7.3 Frontend
  Không có Dockerfile; chạy bằng "npm run dev" (mục 5.4) hoặc triển khai lên Vercel (mục 8).


==========================================================================================
8. TRIỂN KHAI LÊN INTERNET (CLOUD)
==========================================================================================

Hướng dẫn chi tiết từng biến xem file DEPLOY.md. Tóm tắt phương án miễn phí:

  Thành phần     Nền tảng                                    Cấu hình chính
  ------------   -----------------------------------------   ---------------------------------
  Database +     Supabase                                    Tạo project, bucket public
  Storage                                                    "autoclaim", lấy S3 keys và chuỗi
                                                             kết nối Session Pooler
  Backend        Render (Docker Web Service) hoặc Railway    Root directory: backend
                                                             Đặt toàn bộ biến mục 6.1
                                                             (SPRING_DATASOURCE_URL thêm
                                                             ?sslmode=require)
  AI Service     Hugging Face Spaces (Docker, CPU basic)     Đẩy thư mục ai-service/ (kèm
                 hoặc Railway                                weights/); đặt biến mục 6.2,
                                                             DB_SSLMODE=require
  Frontend       Vercel                                      Root directory: frontend,
                                                             Framework: Vite, Build: npm run
                                                             build, Output: dist,
                                                             VITE_API_BASE_URL=<backend>/api

Thứ tự triển khai: Supabase -> Backend (để Flyway tạo bảng) -> AI Service -> cập nhật
3 biến APP_AI_*_URL của backend theo địa chỉ AI -> Frontend -> thêm domain frontend vào
CORS_ALLOWED_ORIGINS của backend.

Kiểm tra sau triển khai:
  - Backend : https://<backend>/swagger-ui/index.html mở được.
  - AI      : https://<ai-service>/health trả {"status":"ok", ...}.
  - Frontend: đăng nhập được; nhấn F5 ở /admin/vehicles không bị lỗi 404 (đã cấu hình
              frontend/vercel.json); DevTools -> Network không có lỗi CORS.


==========================================================================================
9. HƯỚNG DẪN SỬ DỤNG NHANH (KỊCH BẢN DEMO)
==========================================================================================

Tài khoản mặc định (tạo tự động ở lần chạy đầu):
  ADMIN : admin@autoclaim.vn / 123456
  STAFF : staff@autoclaim.vn / 123456
  (Hãy đổi mật khẩu ngay khi triển khai thật - xem mục 12.)

Kịch bản demo đầy đủ:
  1. Đăng nhập ADMIN -> Quản lý xe -> Thêm xe (biển số, hãng, mẫu; có thể tải ảnh
     tham chiếu 8 góc để hướng dẫn nhân viên chụp).
  2. Quản lý nhân viên -> tạo tài khoản nhân viên (email phải thuộc tên miền cho phép,
     mặc định @autoclaim.vn; mật khẩu 6-12 ký tự, có chữ hoa, chữ thường, số, ký tự
     đặc biệt).
  3. Đăng nhập STAFF -> Check-in (giao xe):
       - Chọn xe đang sẵn sàng, nhập thông tin người thuê (có thể quét QR trên CCCD),
         chọn thời gian trả dự kiến.
       - Chụp CCCD mặt trước, mặt sau và 8 góc xe theo hướng dẫn trên màn hình.
       - Mỗi ảnh được kiểm tra ngay (mờ, tối, chói, sai góc...). Ảnh bị chặn phải chụp
         lại; ảnh cảnh báo có thể chụp lại hoặc chọn "Giữ ảnh này".
       - Gửi -> xe chuyển sang "Đang thuê".
  4. Check-out (trả xe): chọn lượt thuê đang hoạt động, chụp lại 8 góc (ảnh lúc giao xe
     hiện mờ phía sau để canh đúng khung) -> Gửi.
  5. Màn hình theo dõi AI hiển thị tiến độ từng góc. Nếu AI lỗi hoặc quá 3 phút chưa
     xong, bấm "Thử lại".
  6. Rà soát kết quả: vết đỏ là hư hại mới. Nếu AI báo sai, bấm gỡ và nhập lý do.
  7. Hoàn tất -> xe chuyển "Bảo trì" (nếu có hư hại) hoặc "Sẵn sàng".
  8. Bấm "Tải biên bản PDF" ở trang chi tiết lịch sử kiểm định.
  9. ADMIN: xem thống kê, lịch sử; xác nhận hoàn tất bảo trì; giữ hồ sơ CCCD hoặc bấm
     "Dọn dữ liệu CCCD hết hạn ngay".

Demo tính năng tự xoá ảnh CCCD nhanh: đặt APP_CCCD_RETENTION=3m (và tuỳ chọn
APP_CCCD_PURGE_CRON=0 * * * * *), khởi động lại backend. CHỈ dùng trên database demo,
vì quy tắc áp dụng cho mọi lượt thuê đã hoàn tất.


==========================================================================================
10. KIỂM THỬ
==========================================================================================

  Backend (cần đặt biến môi trường database như mục 5.2 vì có test khởi động context):
       cd backend
       mvn test

  AI Service - thử 1 cặp ảnh không cần backend (kết quả ảnh lưu ở ai-service/out/):
       cd ai-service
       python test_pair.py --before anh_giao_xe.jpg --after anh_tra_xe.jpg --angle ANGLE_3
       python test_pair.py --folder demo_xe1
         (demo_xe1/before/ANGLE_1.jpg ... và demo_xe1/after/ANGLE_1.jpg ...)

  Frontend:
       cd frontend
       npm run lint
       npm run build


==========================================================================================
11. LỖI THƯỜNG GẶP VÀ CÁCH KHẮC PHỤC
==========================================================================================

  Hiện tượng                                  Nguyên nhân / cách xử lý
  -----------------------------------------   ---------------------------------------------
  Backend: "invalid target release: 27" /     Chưa cài đúng JDK 27 hoặc JAVA_HOME trỏ sai.
  "release version 27 not supported"          Kiểm tra: java -version, mvn -v.
  Backend: "mvn: command not found"           Chưa cài Maven (repo không có mvnw).
  Backend: lỗi Flyway khi tạo extension       User database cần quyền tạo extension
  unaccent / uuid-ossp                        (dùng user postgres, hoặc chạy
                                              CREATE EXTENSION bằng tài khoản quản trị).
  Backend: "Connection refused" tới 5432      PostgreSQL chưa chạy hoặc sai
                                              SPRING_DATASOURCE_URL.
  Upload ảnh lỗi 502 / lỗi Storage            Sai S3_* hoặc bucket chưa bật Public.
  Ảnh không hiển thị trên giao diện           Sai S3_PUBLIC_URL hoặc bucket không public.
  Frontend báo lỗi CORS                       Thêm địa chỉ frontend vào CORS_ALLOWED_ORIGINS.
  Frontend báo lỗi mạng khi đăng nhập         Backend chưa chạy ở cổng 8080.
  Mọi ảnh đều cảnh báo                        AI Service chưa chạy hoặc sai APP_AI_*_URL.
  "AI_SERVICE_UNAVAILABLE"                    Hệ thống vẫn cho làm tiếp; chạy AI rồi bấm
                                              nút "Thử lại" ở thẻ tiến độ AI.
  AI: phân tích FAILED ngay                   AI không kết nối được database: kiểm tra
                                              ai-service/.env trùng database của backend.
  AI: pip tải bản torch vài GB                Chưa cài torch bản CPU trước (mục 5.3 b).
  AI: "Address already in use" cổng 5000      macOS: tắt AirPlay Receiver (System Settings
                                              -> General -> AirDrop & Handoff), hoặc đổi
                                              cổng và cập nhật APP_AI_*_URL của backend.
  AI: ImportError libGL (Linux)               sudo apt install libgl1 libglib2.0-0
  Camera không mở trên điện thoại             Camera chỉ hoạt động qua HTTPS hoặc localhost;
                                              dùng bản triển khai HTTPS hoặc chọn ảnh từ máy.
  Đăng nhập bị đăng xuất liên tục             Token hết hạn hoặc JWT_SECRET đã đổi; đăng
                                              nhập lại.


==========================================================================================
12. LƯU Ý BẢO MẬT
==========================================================================================

  - ĐỔI MẬT KHẨU 2 tài khoản mặc định (admin@autoclaim.vn, staff@autoclaim.vn) ngay sau
    khi triển khai; mật khẩu 123456 chỉ dùng cho môi trường demo.
  - KHÔNG ghi mật khẩu database, S3 key, JWT_SECRET trực tiếp vào mã nguồn hay
    docker-compose.yml; chỉ đặt qua biến môi trường hoặc file .env. Hiện chỉ
    ai-service/.env nằm trong .gitignore; nên thêm dòng ".env" vào .gitignore gốc để
    các file .env khác không bị commit. Nếu khoá từng bị đưa lên Git, hãy tạo khoá mới.
  - JWT_SECRET phải là chuỗi ngẫu nhiên dài (>= 32 ký tự), mỗi môi trường một khoá.
  - Khi triển khai thật: đặt SPRING_JPA_SHOW_SQL=false, APP_ENV=production,
    ALLOW_IDENTICAL_CHECKOUT_IMAGE=false.

==========================================================================================
