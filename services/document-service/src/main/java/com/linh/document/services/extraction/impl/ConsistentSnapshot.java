package com.linh.document.services.extraction.impl;

import com.mongodb.ClientSessionOptions;
import com.mongodb.ReadConcern;
import com.mongodb.ReadPreference;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import com.mongodb.client.ClientSession;
import com.mongodb.client.MongoDatabase;
import java.util.function.BiFunction;
import org.springframework.data.mongodb.core.MongoTemplate;

/** Đọc các collection trong một session snapshot riêng, không chứa side effect ngoài MongoDB. */
final class ConsistentSnapshot {
    private ConsistentSnapshot() { }

    static <T> T read(MongoTemplate mongo, BiFunction<MongoDatabase, ClientSession, T> reader) {
        var factory = mongo.getMongoDatabaseFactory();
        try (ClientSession session = factory.getSession(ClientSessionOptions.builder().build())) {
            session.startTransaction(TransactionOptions.builder().readConcern(ReadConcern.SNAPSHOT)
                    .writeConcern(WriteConcern.MAJORITY).readPreference(ReadPreference.primary()).build());
            try {
                T result = reader.apply(factory.getMongoDatabase(), session);
                session.commitTransaction();
                return result;
            } catch (RuntimeException error) {
                try { session.abortTransaction(); }
                catch (RuntimeException abortError) { error.addSuppressed(abortError); }
                throw error;
            }
        }
    }
}
