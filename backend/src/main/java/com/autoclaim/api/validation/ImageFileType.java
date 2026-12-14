package com.autoclaim.api.validation;

import com.autoclaim.api.exception.BadRequestException;
import com.autoclaim.api.exception.FileProcessingException;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.Optional;

/**
 * Image type recognised from the file's first bytes (magic numbers); the client's Content-Type and file name are not
 * trusted. Used for vehicle avatars and reference photos.
 */
public enum ImageFileType {
    JPEG("image/jpeg", ".jpg"),
    PNG("image/png", ".png"),
    WEBP("image/webp", ".webp");

    public static final long MAX_BYTES = 5L * 1024 * 1024;
    public static final String UNSUPPORTED_MESSAGE = "Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.";
    public static final String TOO_LARGE_MESSAGE = "Ảnh tối đa 5MB.";

    private static final int HEADER_LENGTH = 12;

    private final String contentType;
    private final String extension;

    ImageFileType(String contentType, String extension) {
        this.contentType = contentType;
        this.extension = extension;
    }

    public String contentType() {
        return contentType;
    }

    public String extension() {
        return extension;
    }

    /** JPEG {@code FF D8 FF}, PNG {@code 89 50 4E 47}, WebP {@code RIFF....WEBP}; anything else is empty. */
    public static Optional<ImageFileType> detect(byte[] header) {
        if (header == null) {
            return Optional.empty();
        }
        if (startsWith(header, 0, 0xFF, 0xD8, 0xFF)) {
            return Optional.of(JPEG);
        }
        if (startsWith(header, 0, 0x89, 0x50, 0x4E, 0x47)) {
            return Optional.of(PNG);
        }
        if (startsWith(header, 0, 'R', 'I', 'F', 'F') && startsWith(header, 8, 'W', 'E', 'B', 'P')) {
            return Optional.of(WEBP);
        }
        return Optional.empty();
    }

    /** Checks size (≤ 5MB) and content of an uploaded image; 400 in Vietnamese otherwise. */
    public static ImageFileType require(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException(UNSUPPORTED_MESSAGE);
        }
        if (file.getSize() > MAX_BYTES) {
            throw new BadRequestException(TOO_LARGE_MESSAGE);
        }
        try (InputStream in = file.getInputStream()) {
            return detect(in.readNBytes(HEADER_LENGTH))
                    .orElseThrow(() -> new BadRequestException(UNSUPPORTED_MESSAGE));
        } catch (IOException ex) {
            throw new FileProcessingException("Không đọc được tệp ảnh.", ex);
        }
    }

    private static boolean startsWith(byte[] data, int offset, int... expected) {
        if (data.length < offset + expected.length) {
            return false;
        }
        for (int i = 0; i < expected.length; i++) {
            if ((data[offset + i] & 0xFF) != expected[i]) {
                return false;
            }
        }
        return true;
    }
}
