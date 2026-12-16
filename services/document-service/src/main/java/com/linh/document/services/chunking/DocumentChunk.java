package com.linh.document.services.chunking;

/** Đoạn văn bản và nguồn gốc bất biến để bước lập chỉ mục sử dụng. */
public record DocumentChunk(String chunkId, int chunkIndex, int pageFrom, int pageTo,
        String text, String tokenizerVersion, ChunkSource source, String chunkerVersion) {
}
