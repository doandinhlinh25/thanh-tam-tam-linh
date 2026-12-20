package com.linh.document.services.extraction.impl;

import com.linh.document.services.chunking.ChunkSource;
import com.linh.document.services.embedding.EmbeddingProfile;
import com.linh.document.services.embedding.EmbeddingProvider;
import java.util.concurrent.TimeUnit;

/** Explicit D05 entry point. No provider calls inside a Mongo transaction or Redis ACK path. */
public record VersionedEmbeddingWorker(CommittedChunkReader reader, VersionedVectorStore store,
        EmbeddingProvider provider, EmbeddingProfile profile) {

    /** Returns the staged chunk count only. Publication belongs to the lifecycle coordinator. */
    public int stage(ChunkSource source, String operation) throws InterruptedException {
        return stage(source, operation, () -> { });
    }

    int stage(ChunkSource source, String operation, Runnable renew) throws InterruptedException {
        var chunks = reader.read(source, operation);
        for (int start = 0; start < chunks.size(); start += profile.batchSize()) {
            var batch = chunks.subList(start, Math.min(chunks.size(), start + profile.batchSize()));
            var texts = batch.stream().map(chunk -> chunk.text()).toList();
            for (int attempt = 0; ; attempt++) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                try {
                    renew.run();
                    var vectors = provider.embed(profile, texts);
                    renew.run();
                    store.stage(source, operation, profile, batch, vectors);
                    break;
                } catch (EmbeddingProvider.Unavailable failed) {
                    if (attempt >= 2) throw failed;
                    TimeUnit.MILLISECONDS.sleep(100L << attempt);
                }
            }
        }
        return chunks.size();
    }
}
