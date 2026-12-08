package com.linh.document.configuration;
import com.mongodb.TransactionOptions;
import com.mongodb.WriteConcern;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.MongoDatabaseFactory;
import org.springframework.data.mongodb.MongoTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Transactions are confined to the Document-owned MongoDB database. */
@Configuration
public class MongoPersistenceConfiguration {
    /** @param factory Document MongoDB factory
     * @return transaction manager with majority commit durability */
    @Bean
    public MongoTransactionManager documentTransactionManager(MongoDatabaseFactory factory) {
        TransactionOptions options = TransactionOptions.builder().writeConcern(WriteConcern.MAJORITY).build();
        return new MongoTransactionManager(factory, options);
    }
    /** @param manager Document transaction manager
     * @return transaction template for Document operations */
    @Bean
    public TransactionTemplate documentTransactions(MongoTransactionManager manager) {
        return new TransactionTemplate(manager);
    }
}
