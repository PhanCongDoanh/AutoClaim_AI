package com.autoclaim.api.service;

import com.autoclaim.api.exception.BadRequestException;
import com.autoclaim.api.exception.FileProcessingException;
import com.autoclaim.api.exception.StorageException;
import com.autoclaim.api.validation.ImageFileType;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class S3StorageService {

    private static final Duration DOWNLOAD_TIMEOUT = Duration.ofSeconds(10);
    private static final HttpClient HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private final S3Client s3Client;

    @Value("${s3.endpoint}")
    private String endpoint;

    @Value("${s3.bucket-name}")
    private String bucketName;

    @Value("${s3.public-url:}")
    private String publicUrl;

    /** Default for vehicle photos: CDN / browsers may cache them for a day. */
    public static final String CACHE_PUBLIC_ONE_DAY = "public, max-age=86400";

    /**
     * For personal data (ID card photos): nothing may keep a copy, so a deleted object really disappears instead of
     * being served from the CDN / browser cache for up to a day.
     */
    public static final String CACHE_NO_STORE = "no-store";

    /** Outcome of {@link #deleteAndVerify(String)}. */
    public enum DeleteResult {
        /** The object is gone (HeadObject returned 404 / NoSuchKey). */
        DELETED,
        /** Not confirmed (storage error, object still there, unexpected status, or URL outside this bucket). */
        FAILED
    }

    /**
     * Uploads a file to the configured bucket under {@code folder/} and returns its public URL.
     */
    public String uploadFile(MultipartFile file, String folder) {
        return uploadFile(file, folder, CACHE_PUBLIC_ONE_DAY);
    }

    /** Same as {@link #uploadFile(MultipartFile, String)} with an explicit {@code Cache-Control} header. */
    public String uploadFile(MultipartFile file, String folder, String cacheControl) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Cannot upload an empty file");
        }
        String contentType = StringUtils.hasText(file.getContentType())
                ? file.getContentType()
                : "application/octet-stream";
        return put(file, buildKey(folder, file.getOriginalFilename()), contentType, cacheControl);
    }

    /**
     * Uploads an image already checked with {@link ImageFileType#require}: Content-Type and file extension come
     * from the detected type, not from what the client sent.
     */
    public String uploadImage(MultipartFile file, String folder, ImageFileType type) {
        return put(file, buildKey(folder, "image" + type.extension()), type.contentType(), CACHE_PUBLIC_ONE_DAY);
    }

    private String put(MultipartFile file, String key, String contentType, String cacheControl) {
        PutObjectRequest request = PutObjectRequest.builder()
                .bucket(bucketName)
                .key(key)
                .contentType(contentType)
                .cacheControl(StringUtils.hasText(cacheControl) ? cacheControl : CACHE_PUBLIC_ONE_DAY)
                .build();

        try (InputStream in = file.getInputStream()) {
            s3Client.putObject(request, RequestBody.fromInputStream(in, file.getSize()));
        } catch (IOException ex) {
            throw new FileProcessingException("Failed to read uploaded file '%s'".formatted(file.getOriginalFilename()), ex);
        } catch (SdkException ex) {
            throw new StorageException("Failed to upload file to object storage", ex);
        }

        return buildPublicUrl(key);
    }

    /**
     * Uploads raw bytes to the configured bucket under {@code folder/} and returns its public URL.
     */
    public String uploadBytes(byte[] data, String folder, String filename, String contentType) {
        if (data == null || data.length == 0) {
            throw new BadRequestException("Cannot upload empty data");
        }
        String key = buildKey(folder, filename);
        PutObjectRequest request = PutObjectRequest.builder()
                .bucket(bucketName)
                .key(key)
                .contentType(StringUtils.hasText(contentType) ? contentType : "image/jpeg")
                .cacheControl(CACHE_PUBLIC_ONE_DAY)
                .build();
        try {
            s3Client.putObject(request, RequestBody.fromBytes(data));
        } catch (SdkException ex) {
            throw new StorageException("Failed to upload bytes to object storage", ex);
        }
        return buildPublicUrl(key);
    }

    /**
     * Best-effort download of a stored file (e.g. an inspection photo for the PDF report). Objects of this
     * bucket are read through the S3 API (no need for a public bucket); other URLs over HTTP with short timeouts.
     * Never throws: any failure returns an empty Optional.
     */
    public Optional<byte[]> download(String url) {
        if (!StringUtils.hasText(url)) {
            return Optional.empty();
        }
        String key = extractKey(url);
        if (key != null) {
            try {
                return Optional.of(s3Client.getObjectAsBytes(
                        GetObjectRequest.builder().bucket(bucketName).key(key).build()).asByteArray());
            } catch (SdkException ex) {
                log.warn("Failed to download object '{}' from bucket '{}': {}", key, bucketName, ex.getMessage());
                return Optional.empty();
            }
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(DOWNLOAD_TIMEOUT).GET().build();
            HttpResponse<byte[]> response = HTTP_CLIENT.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() / 100 == 2) {
                return Optional.of(response.body());
            }
            log.warn("Failed to download '{}': HTTP {}", url, response.statusCode());
        } catch (IOException | IllegalArgumentException ex) {
            log.warn("Failed to download '{}': {}", url, ex.getMessage());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
        return Optional.empty();
    }

    /** Best-effort delete; never throws, so it is safe to call from cleanup paths. */
    public void deleteFileByUrl(String url) {
        String key = extractKey(url);
        if (key == null) {
            return;
        }
        try {
            s3Client.deleteObject(DeleteObjectRequest.builder().bucket(bucketName).key(key).build());
        } catch (SdkException ex) {
            log.warn("Failed to delete orphaned object '{}' from bucket '{}': {}", key, bucketName, ex.getMessage());
        }
    }

    /**
     * Deletes an object of this bucket and verifies it is gone: after DeleteObject, HeadObject must answer 404
     * (NoSuchKey). An object that is already missing counts as deleted, so this is safe to retry. Any other
     * outcome (storage error, object still present, 403 or another status) is {@link DeleteResult#FAILED} so the
     * caller keeps the record and tries again later. Never throws. The object key / URL is not logged (it is
     * personal data for ID card photos); {@code logRef} identifies the object in the log instead.
     */
    public DeleteResult deleteAndVerify(String url, String logRef) {
        String key = extractKey(url);
        if (key == null) {
            log.warn("Storage delete [{}]: URL is not an object of bucket '{}', cannot delete", logRef, bucketName);
            return DeleteResult.FAILED;
        }
        try {
            s3Client.deleteObject(DeleteObjectRequest.builder().bucket(bucketName).key(key).build());
        } catch (S3Exception ex) {
            if (ex.statusCode() != 404) {
                log.warn("Storage delete [{}]: DeleteObject failed, HTTP {} ({})", logRef, ex.statusCode(),
                        errorCode(ex));
                return DeleteResult.FAILED;
            }
            // 404 on delete: already gone, still verified below
        } catch (SdkException ex) {
            log.warn("Storage delete [{}]: DeleteObject failed: {}", logRef, ex.getMessage());
            return DeleteResult.FAILED;
        }

        try {
            s3Client.headObject(HeadObjectRequest.builder().bucket(bucketName).key(key).build());
            log.warn("Storage delete [{}]: HeadObject after delete returned HTTP 200, object still exists", logRef);
            return DeleteResult.FAILED;
        } catch (NoSuchKeyException ex) {
            log.info("Storage delete [{}]: HeadObject after delete returned HTTP {} (NoSuchKey), deleted", logRef,
                    ex.statusCode());
            return DeleteResult.DELETED;
        } catch (S3Exception ex) {
            if (ex.statusCode() == 404) {
                log.info("Storage delete [{}]: HeadObject after delete returned HTTP 404, deleted", logRef);
                return DeleteResult.DELETED;
            }
            // Deliberately not treated as deleted (e.g. 403): needs a human look at the log
            log.warn("Storage delete [{}]: HeadObject after delete returned HTTP {} ({}), NOT counted as deleted",
                    logRef, ex.statusCode(), errorCode(ex));
            return DeleteResult.FAILED;
        } catch (SdkException ex) {
            log.warn("Storage delete [{}]: HeadObject after delete failed: {}", logRef, ex.getMessage());
            return DeleteResult.FAILED;
        }
    }

    private static String errorCode(S3Exception ex) {
        return ex.awsErrorDetails() != null ? ex.awsErrorDetails().errorCode() : "no error code";
    }

    public void deleteOnRollback(String url) {
        if (StringUtils.hasText(url)) {
            deleteOnRollback(List.of(url));
        }
    }

    /**
     * Uploads happen before the DB commit. If the surrounding transaction rolls back,
     * delete the already-uploaded objects so the bucket does not accumulate orphans.
     */
    public void deleteOnRollback(List<String> urls) {
        if (urls == null || urls.isEmpty() || !TransactionSynchronizationManager.isSynchronizationActive()) {
            return;
        }
        List<String> snapshot = List.copyOf(urls);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    snapshot.forEach(S3StorageService.this::deleteFileByUrl);
                }
            }
        });
    }

    /** Deletes an object only once the surrounding transaction has committed (e.g. a replaced avatar). */
    public void deleteAfterCommit(String url) {
        if (!StringUtils.hasText(url)) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            deleteFileByUrl(url);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                deleteFileByUrl(url);
            }
        });
    }

    private String buildKey(String folder, String originalFilename) {
        String extension = "";
        if (StringUtils.hasText(originalFilename) && originalFilename.contains(".")) {
            extension = originalFilename.substring(originalFilename.lastIndexOf('.')).toLowerCase();
        }
        String cleanFolder = StringUtils.hasText(folder) ? StringUtils.trimTrailingCharacter(folder.trim(), '/') + "/" : "";
        return cleanFolder + UUID.randomUUID() + extension;
    }

    private String baseUrl() {
        if (StringUtils.hasText(publicUrl)) {
            return StringUtils.trimTrailingCharacter(publicUrl.trim(), '/');
        }
        return StringUtils.trimTrailingCharacter(endpoint.trim(), '/') + "/" + bucketName;
    }

    private String buildPublicUrl(String key) {
        return baseUrl() + "/" + key;
    }

    private String extractKey(String url) {
        if (!StringUtils.hasText(url)) {
            return null;
        }
        String prefix = baseUrl() + "/";
        return url.startsWith(prefix) ? url.substring(prefix.length()) : null;
    }
}
