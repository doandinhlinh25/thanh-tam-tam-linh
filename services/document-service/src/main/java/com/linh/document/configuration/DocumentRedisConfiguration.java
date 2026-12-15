package com.linh.document.configuration;

import io.lettuce.core.ClientOptions;
import io.lettuce.core.RedisURI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;

/** Supplies dedicated standalone connections for publication and its AOF confirmation. */
@Configuration
public class DocumentRedisConfiguration {
    /**
     * Creates connections without automatic reconnect so publication and WAITAOF
     * cannot silently use different physical connections.
     *
     * @param url configured Redis URI, including the service's scoped credential
     * @return a factory that does not share native connections
     */
    @Bean
    public LettuceConnectionFactory documentRedisConnectionFactory(@Value("${spring.data.redis.url}") String url) {
        RedisURI uri = RedisURI.create(url);
        RedisStandaloneConfiguration server = new RedisStandaloneConfiguration(uri.getHost(), uri.getPort());
        server.setDatabase(uri.getDatabase());
        if (uri.getUsername() != null) server.setUsername(uri.getUsername());
        if (uri.getPassword() != null && uri.getPassword().length > 0) {
            server.setPassword(new String(uri.getPassword()));
        }
        LettuceClientConfiguration.LettuceClientConfigurationBuilder client = LettuceClientConfiguration.builder()
                .clientOptions(ClientOptions.builder().autoReconnect(false).build());
        if (uri.isSsl()) client.useSsl();
        LettuceConnectionFactory factory = new LettuceConnectionFactory(server, client.build());
        factory.setShareNativeConnection(false);
        return factory;
    }
}
