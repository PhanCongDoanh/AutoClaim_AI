package com.autoclaim.api.security;

import com.autoclaim.api.exception.ErrorResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;

/**
 * Writes an {@link ErrorResponse} straight to the servlet response, for errors raised by the security filter chain
 * (before any controller runs, so {@code GlobalExceptionHandler} never sees them).
 */
@Component
@RequiredArgsConstructor
public class SecurityErrorWriter {

    public static final String LOGIN_REQUIRED = "Vui lòng đăng nhập để tiếp tục.";
    public static final String FORBIDDEN = "Bạn không có quyền thực hiện thao tác này.";
    public static final String ACCOUNT_DISABLED = "Tài khoản đã bị vô hiệu hoá, vui lòng đăng nhập lại.";
    public static final String SESSION_EXPIRED = "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";

    private final JsonMapper jsonMapper;

    public void write(HttpServletRequest request, HttpServletResponse response, HttpStatus status, String message)
            throws IOException {
        ErrorResponse body = new ErrorResponse(
                LocalDateTime.now(),
                status.value(),
                status.getReasonPhrase(),
                message,
                request.getRequestURI(),
                null,
                null);
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        jsonMapper.writeValue(response.getOutputStream(), body);
    }
}
