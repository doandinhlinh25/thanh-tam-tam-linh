package com.linh.document.config;

import io.lettuce.core.RedisURI;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.data.redis.connection.RedisPassword;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Tách kết nối Redis của producer và extraction worker theo danh tính ACL. */
@Configuration
public class DocumentRedisConfiguration {
    /** Tên bean kết nối mặc định cho worker và health check. */
    public static final String WORKER_FACTORY = "redisConnectionFactory";
    /** Tên bean template mặc định cho worker. */
    public static final String WORKER_TEMPLATE = "stringRedisTemplate";
    /** Tên bean kết nối của producer. */
    public static final String PRODUCER_FACTORY = "producerRedisConnectionFactory";
    /** Tên bean template của producer. */
    public static final String PRODUCER_TEMPLATE = "producerRedisTemplate";

    /**
     * @param url Redis URL riêng của worker
     * @return kết nối Redis của worker
     */
    @Bean(name = WORKER_FACTORY)
    @Primary
    public LettuceConnectionFactory workerRedisConnectionFactory(
            @Value("${spring.data.redis.url}") String url) {
        return connectionFactory(url);
    }

    /**
     * @param factory kết nối Redis của worker
     * @return template mặc định cho worker
     */
    @Bean(name = WORKER_TEMPLATE)
    @Primary
    public StringRedisTemplate workerRedisTemplate(
            @Qualifier(WORKER_FACTORY) LettuceConnectionFactory factory) {
        return new StringRedisTemplate(factory);
    }

    /**
     * @param url Redis URL riêng của producer
     * @return kết nối Redis của producer
     */
    @Bean(name = PRODUCER_FACTORY)
    public LettuceConnectionFactory producerRedisConnectionFactory(
            @Value("${document.redis.producer-url}") String url) {
        return connectionFactory(url);
    }

    /**
     * @param factory kết nối Redis của producer
     * @return template chỉ dùng để phát ingestion event
     */
    @Bean(name = PRODUCER_TEMPLATE)
    public StringRedisTemplate producerRedisTemplate(
            @Qualifier(PRODUCER_FACTORY) LettuceConnectionFactory factory) {
        return new StringRedisTemplate(factory);
    }

    private LettuceConnectionFactory connectionFactory(String url) {
        RedisURI uri = RedisURI.create(url);
        if (uri.getUsername() == null || uri.getUsername().isBlank() || uri.getPassword().length == 0) {
            throw new IllegalArgumentException("Redis ACL username and password are required");
        }
        RedisStandaloneConfiguration config = new RedisStandaloneConfiguration(uri.getHost(), uri.getPort());
        config.setUsername(uri.getUsername());
        config.setPassword(RedisPassword.of(uri.getPassword()));
        config.setDatabase(uri.getDatabase());
        return new LettuceConnectionFactory(config);
    }
}
