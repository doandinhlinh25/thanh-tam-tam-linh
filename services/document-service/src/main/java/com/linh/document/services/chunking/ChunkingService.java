package com.linh.document.services.chunking;

import com.linh.document.services.extraction.ExtractedPage;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/** Chia văn bản bằng tokenizer theo model, giữ provenance và không cắt giữa surrogate pair. */
public final class ChunkingService {
    /** Phiên bản thuật toán tham gia định danh chunk. */
    public static final String CHUNKER_VERSION = "boundary-v2";
    private final ChunkingConfiguration configuration;
    private final ChunkTokenizer tokenizer;

    /**
     * @param configuration giới hạn model đã xác minh
     * @param tokenizer bộ đếm tương thích với cấu hình
     * @throws IllegalArgumentException nếu tokenizer không khớp
     */
    public ChunkingService(ChunkingConfiguration configuration, ChunkTokenizer tokenizer) {
        if (configuration == null || tokenizer == null
                || !configuration.tokenizerVersion().equals(tokenizer.version())) {
            throw new IllegalArgumentException("Matching chunk tokenizer required");
        }
        this.configuration = configuration;
        this.tokenizer = tokenizer;
    }

    /**
     * Chia các trang liên tiếp, kiểm tra ngân sách thực tế trên từng đoạn.
     * @param source định danh nguồn đã xác minh
     * @param pages các trang theo số gốc
     * @return các chunk theo thứ tự
     * @throws IllegalArgumentException nếu dữ liệu hoặc ngân sách không hợp lệ
     */
    public List<DocumentChunk> chunk(ChunkSource source, List<ExtractedPage> pages) {
        if (source == null || pages == null) throw new IllegalArgumentException("Source and pages required");
        StringBuilder builder = new StringBuilder();
        List<Integer> pageStarts = new ArrayList<>();
        int expected = 1;
        for (ExtractedPage page : pages) {
            if (page == null || page.pageNumber() != expected++ || page.text() == null) {
                throw new IllegalArgumentException("Pages must be contiguous and contain text");
            }
            if (!pageStarts.isEmpty()) builder.append('\n');
            pageStarts.add(builder.length());
            builder.append(page.text());
        }
        String text = builder.toString();
        if (!StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
            throw new IllegalArgumentException("Malformed Unicode input");
        }
        List<DocumentChunk> chunks = new ArrayList<>();
        int start = skipWhitespace(text, 0);
        int previousEnd = 0;
        int end;
        int firstPage;
        int lastPage;
        String content;
        while (start < text.length()) {
            end = fittingEnd(text, start);
            if (end <= start && previousEnd > start) {
                start = skipWhitespace(text, previousEnd);
                continue;
            }
            if (end <= start) throw new IllegalArgumentException("A code point exceeds the model budget");
            end = preferredEnd(text, start, end, pageStarts);
            if (end <= previousEnd) {
                start = skipWhitespace(text, previousEnd);
                continue;
            }
            content = text.substring(start, end);
            firstPage = pageAt(pageStarts, start);
            lastPage = pageAt(pageStarts, end - 1);
            chunks.add(new DocumentChunk(identity(source, chunks.size(), firstPage, lastPage, content),
                    chunks.size(), firstPage, lastPage, content, configuration.tokenizerVersion(), source, CHUNKER_VERSION));
            if (end == text.length()) break;
            previousEnd = end;
            start = nextStart(text, start, end);
        }
        return List.copyOf(chunks);
    }

    private boolean fits(String text) {
        int count = tokenizer.count(text);
        int input = tokenizer.count(configuration.prefix() + text);
        return count >= 0 && input >= 0 && count <= configuration.maxTokens()
                && (long) input + configuration.specialTokenOverhead() <= configuration.maxInputTokens();
    }

    private int fittingEnd(String text, int start) {
        // BPE counts can be nonmonotonic. Keep only explicitly verified candidates.
        int accepted = start;
        int rejected = text.length();
        int width = 1;
        int candidate;
        while (accepted < text.length()) {
            candidate = floorBoundary(text, start + Math.min(width, text.length() - start));
            if (candidate <= accepted) candidate = accepted + Character.charCount(text.codePointAt(accepted));
            if (!fits(text.substring(start, candidate))) {
                rejected = candidate;
                break;
            }
            accepted = candidate;
            if (accepted == text.length()) return accepted;
            width = (int) Math.min((long) width * 2, text.length() - start);
        }
        while (rejected - accepted > 1) {
            candidate = floorBoundary(text, accepted + (rejected - accepted) / 2);
            if (candidate <= accepted) break;
            if (fits(text.substring(start, candidate))) accepted = candidate;
            else rejected = candidate;
        }
        return accepted;
    }

    private int floorBoundary(String text, int position) {
        return position < text.length() && Character.isLowSurrogate(text.charAt(position))
                ? position - 1 : position;
    }

    private int preferredEnd(String text, int start, int end, List<Integer> pageStarts) {
        if (end == text.length()) return end;
        int minimum = start + (end - start) / 2;
        int candidate;
        for (candidate = end; candidate > minimum; candidate--) {
            if (!isBoundary(text, candidate)) continue;
            if ((java.util.Collections.binarySearch(pageStarts, candidate) >= 0 || text.charAt(candidate - 1) == '\n'
                    && candidate >= 2 && text.charAt(candidate - 2) == '\n')
                    && !text.substring(start, candidate).isBlank() && fits(text.substring(start, candidate))) {
                return candidate;
            }
        }
        for (candidate = end; candidate > minimum; candidate--) {
            if (isBoundary(text, candidate) && Character.isWhitespace(text.codePointAt(candidate))
                    && !text.substring(start, candidate).isBlank() && fits(text.substring(start, candidate))) {
                return candidate;
            }
        }
        return end;
    }

    private int nextStart(String text, int start, int end) {
        if (configuration.overlapTokens() == 0) return skipWhitespace(text, end);
        int rejected = start;
        int accepted = end;
        int candidate;
        int count;
        while (accepted - rejected > 1) {
            candidate = floorBoundary(text, rejected + (accepted - rejected) / 2);
            if (candidate <= rejected) {
                candidate = rejected + Character.charCount(text.codePointAt(rejected));
            }
            if (candidate >= accepted) break;
            count = tokenizer.count(text.substring(candidate, end));
            if (count >= 0 && count <= configuration.overlapTokens()) accepted = candidate;
            else rejected = candidate;
        }
        candidate = skipWhitespace(text, accepted);
        if (candidate < end && tokenizer.count(text.substring(candidate, end)) > configuration.overlapTokens()) {
            return skipWhitespace(text, end);
        }
        return candidate > start ? candidate : skipWhitespace(text, end);
    }

    private int skipWhitespace(String text, int position) {
        int next = position;
        while (next < text.length() && Character.isWhitespace(text.codePointAt(next))) {
            next += Character.charCount(text.codePointAt(next));
        }
        return next;
    }

    private boolean isBoundary(String text, int position) {
        return position == text.length() || !Character.isLowSurrogate(text.charAt(position));
    }

    private int pageAt(List<Integer> starts, int position) {
        int index = java.util.Collections.binarySearch(starts, position);
        return index >= 0 ? index + 1 : -index - 1;
    }

    private String identity(ChunkSource source, int index, int firstPage, int lastPage, String text) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            update(digest, CHUNKER_VERSION);
            update(digest, configuration.modelId());
            update(digest, configuration.modelRevision());
            update(digest, configuration.tokenizerVersion());
            update(digest, Integer.toString(configuration.maxInputTokens()));
            update(digest, Integer.toString(configuration.specialTokenOverhead()));
            update(digest, configuration.prefix());
            update(digest, Integer.toString(configuration.maxTokens()));
            update(digest, Integer.toString(configuration.overlapTokens()));
            update(digest, source.tenantId());
            update(digest, source.courseId());
            update(digest, source.documentId());
            update(digest, Integer.toString(source.documentVersion()));
            update(digest, Integer.toString(index));
            update(digest, Integer.toString(firstPage));
            update(digest, Integer.toString(lastPage));
            update(digest, text);
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 unavailable", error);
        }
    }

    private void update(MessageDigest digest, String value) {
        if (!StandardCharsets.UTF_8.newEncoder().canEncode(value)) {
            throw new IllegalArgumentException("Malformed Unicode identity");
        }
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        digest.update(ByteBuffer.allocate(Integer.BYTES).putInt(bytes.length).array());
        digest.update(bytes);
    }
}
