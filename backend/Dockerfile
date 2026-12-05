# ==========================================
# Stage 1: Build the application using Maven
# ==========================================
FROM public.ecr.aws/docker/library/eclipse-temurin:27-jdk-alpine AS builder

WORKDIR /app

# Cài đặt trực tiếp Maven trên Alpine (không phụ thuộc file mvnw)
RUN apk add --no-cache maven

# Copy pom.xml trước để tận dụng Docker cache
COPY pom.xml ./
RUN mvn dependency:go-offline -B

# Copy source code và đóng gói file JAR
COPY src ./src
RUN mvn clean package -DskipTests -B

# ==========================================
# Stage 2: Run the JAR on lightweight JDK 27 Alpine
# ==========================================
FROM public.ecr.aws/docker/library/eclipse-temurin:27-jdk-alpine

WORKDIR /app

# Install fontconfig and DejaVu fonts for OpenPDF report generation on Alpine
RUN apk add --no-cache fontconfig ttf-dejavu

COPY --from=builder /app/target/*.jar app.jar

EXPOSE 8080

# Tối ưu RAM và nhận cổng động PORT (mặc định 8080 cho Docker Compose)
ENTRYPOINT ["sh", "-c", "java -XX:MaxRAMPercentage=75.0 -Djava.awt.headless=true -Duser.timezone=Asia/Ho_Chi_Minh -Dserver.port=${PORT:-8080} -jar app.jar"]