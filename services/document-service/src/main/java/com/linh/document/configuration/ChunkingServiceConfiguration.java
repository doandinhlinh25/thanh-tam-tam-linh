package com.linh.document.configuration;

import com.linh.document.services.chunking.ChunkingConfiguration;
import com.linh.document.services.chunking.ChunkingService;
import com.linh.document.services.chunking.ChunkTokenizer;
import com.linh.document.services.chunking.Cl100kTokenizer;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Chỉ kích hoạt khi operator cung cấp đầy đủ cấu hình model đã duyệt. */
@Configuration
@ConditionalOnProperty(name = "document.chunking.enabled", havingValue = "true")
public class ChunkingServiceConfiguration {
    private static final String CL100K_MODEL = "text-embedding-3-small";
    private static final String CL100K_MODEL_REVISION = "unversioned-alias";
    // Conservative input ceiling used in the OpenAI long-input cookbook.
    private static final int CL100K_MODEL_INPUT_CEILING = 8191;
    private static final Pattern PINNED_REVISION = Pattern.compile("[0-9a-f]{40}");
    /**
     * Tạo chunker với encoding được chọn tường minh, không fallback.
     * @param modelId định danh model
     * @param modelRevision phiên bản model
     * @param tokenizerVersion encoding
     * @param maxInputTokens giới hạn đầu vào
     * @param specialTokenOverhead token đặc biệt dành riêng
     * @param prefix tiền tố thực tế, có thể rỗng
     * @param maxTokens ngân sách chunk
     * @param overlapTokens giới hạn lặp
     * @return bộ chia đoạn
     * @throws IllegalArgumentException khi cấu hình không hợp lệ
     */
    @Bean
    public ChunkingService chunkingService(
            @Value("${document.chunking.model-id}") String modelId,
            @Value("${document.chunking.model-revision}") String modelRevision,
            @Value("${document.chunking.tokenizer-version}") String tokenizerVersion,
            @Value("${document.chunking.max-input-tokens}") int maxInputTokens,
            @Value("${document.chunking.special-token-overhead}") int specialTokenOverhead,
            @Value("${document.chunking.prefix}") String prefix,
            @Value("${document.chunking.max-tokens}") int maxTokens,
            @Value("${document.chunking.overlap-tokens}") int overlapTokens) {
        ChunkingConfiguration settings = new ChunkingConfiguration(modelId, modelRevision, tokenizerVersion,
                maxInputTokens, specialTokenOverhead, prefix, maxTokens, overlapTokens);
        ChunkTokenizer tokenizer;
        boolean legacy = CL100K_MODEL.equals(modelId) && CL100K_MODEL_REVISION.equals(modelRevision);
        // A model pinned to a full commit hash may use cl100k as a length proxy. The model server's
        // own input limit must still exceed max-input-tokens; see the Qwen sandbox runbook.
        boolean pinnedProxy = !legacy && modelRevision != null && PINNED_REVISION.matcher(modelRevision).matches()
                && prefix.isEmpty();
        if (Cl100kTokenizer.VERSION.equals(tokenizerVersion) && (legacy || pinnedProxy)
                && maxInputTokens <= CL100K_MODEL_INPUT_CEILING) {
            tokenizer = new Cl100kTokenizer();
        } else {
            throw new IllegalArgumentException("Unsupported tokenizer");
        }
        return new ChunkingService(settings, tokenizer);
    }
}
