# AutoClaim AI service - chạy suy luận bằng CPU (không cần GPU)
# Tương thích cả Docker Compose local (PORT=5000) và Hugging Face Spaces (PORT=7860 mặc định)
FROM python:3.11-slim-bookworm

# Thư viện hệ thống mà OpenCV cần
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Đưa toàn bộ thư mục cache/config của Ultralytics, Matplotlib, Hugging Face về /tmp
# để tránh PermissionError khi container chạy dưới non-root user trên Hugging Face Spaces
ENV YOLO_CONFIG_DIR=/tmp/Ultralytics \
    MPLCONFIGDIR=/tmp/matplotlib \
    HF_HOME=/tmp/huggingface \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Cài PyTorch bản CPU TRƯỚC, để ultralytics không kéo bản CUDA nặng vài GB
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Code + model (weights/ được copy vào image; compose còn mount đè để đổi model không cần build lại)
COPY . .

# Đảm bảo user không phải root vẫn có quyền ghi vào /app/out và /tmp
RUN mkdir -p /app/out /tmp/Ultralytics /tmp/matplotlib /tmp/huggingface \
    && chmod -R 777 /app/out /tmp

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860}"]
