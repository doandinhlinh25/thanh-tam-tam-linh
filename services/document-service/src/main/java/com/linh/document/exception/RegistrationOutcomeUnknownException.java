package com.linh.document.exception;

/** Kết quả commit đăng ký chưa xác định; object S3 phải được giữ để reconciliation. */
public class RegistrationOutcomeUnknownException extends RuntimeException {
    /**
     * @param cause lỗi commit hoặc xác minh trạng thái
     */
    public RegistrationOutcomeUnknownException(Throwable cause) {
        super("Document registration outcome requires reconciliation", cause);
    }
}
