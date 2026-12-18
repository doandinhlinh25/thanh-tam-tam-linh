package com.linh.document.services.chunking;

import com.knuddels.jtokkit.Encodings;
import com.knuddels.jtokkit.api.Encoding;
import com.knuddels.jtokkit.api.EncodingType;

/** Đếm token văn bản bằng encoding cl100k_base tương thích tiktoken. */
public final class Cl100kTokenizer implements ChunkTokenizer {
    /** Định danh encoding được đóng gói trong adapter. */
    public static final String VERSION = "cl100k_base";
    private final Encoding encoding;

    /** Khởi tạo encoding đã đóng gói cùng thư viện. */
    public Cl100kTokenizer() {
        encoding = Encodings.newDefaultEncodingRegistry().getEncoding(EncodingType.CL100K_BASE);
    }

    /** @return phiên bản encoding dùng trong định danh chunk */
    @Override
    public String version() {
        return VERSION;
    }

    /**
     * Đếm văn bản thường, kể cả chuỗi có dạng special token.
     * @param text văn bản cần đếm
     * @return số token không bao gồm prefix do caller thêm
     * @throws IllegalArgumentException nếu text null
     */
    @Override
    public int count(String text) {
        if (text == null) throw new IllegalArgumentException("Text required");
        return encoding.countTokensOrdinary(text);
    }
}
