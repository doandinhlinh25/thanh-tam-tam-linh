package com.linh.document.services.queue.impl;

import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.api.async.RedisAsyncCommands;
import io.lettuce.core.codec.ByteArrayCodec;
import io.lettuce.core.protocol.CommandArgs;
import io.lettuce.core.protocol.ProtocolKeyword;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

/** Publishes minimal terminal records and confirms them with WAITAOF on their write connection. */
final class TerminalStreamPublisher {
    static final String QUARANTINE_STREAM = "document-extraction-security-quarantine";
    static final String DEAD_LETTER_STREAM = "document-ingestion-dlq";
    static final String TERMINAL_STREAM = "document-extraction-terminal";
    private static final String DEDUP_PREFIX = "document-terminal:published:";
    // Redis scripts do not roll back earlier writes when a later command is denied.
    private static final String PUBLISH_SCRIPT = "if not redis.acl_check_cmd('SET',KEYS[1],ARGV[1]) "
            + "or not redis.acl_check_cmd('XADD',KEYS[2],'*','identity',ARGV[1],'payload',ARGV[2]) then "
            + "return redis.error_reply('terminal publication permission denied') end "
            + "if redis.call('EXISTS',KEYS[1]) == 0 then "
            + "redis.call('XADD',KEYS[2],'*','identity',ARGV[1],'payload',ARGV[2]) end "
            + "redis.call('SET',KEYS[1],ARGV[1]); return 1";
    private final StringRedisTemplate redis;

    TerminalStreamPublisher(StringRedisTemplate redis) {
        this.redis = redis;
    }

    boolean publish(String stream, String identity, String payload, long timeoutMillis) {
        if ((!QUARANTINE_STREAM.equals(stream) && !DEAD_LETTER_STREAM.equals(stream)
                && !TERMINAL_STREAM.equals(stream))
                || identity == null || identity.isBlank() || payload == null || payload.isBlank()
                || timeoutMillis <= 0) throw new IllegalArgumentException("Invalid terminal publication");
        if (!(redis.getConnectionFactory() instanceof LettuceConnectionFactory factory)
                || factory.getShareNativeConnection() || factory.getClusterConfiguration() != null) {
            throw new IllegalStateException("Dedicated standalone Redis connection required");
        }
        try (RedisConnection connection = factory.getConnection()) {
            Object nativeConnection = connection.getNativeConnection();
            if (!(nativeConnection instanceof RedisAsyncCommands<?, ?>)) {
                throw new IllegalStateException("Standalone Lettuce connection required");
            }
            @SuppressWarnings("unchecked")
            var commands = (RedisAsyncCommands<byte[], byte[]>) nativeConnection;
            var physical = commands.getStatefulConnection();
            if (!physical.isOpen() || physical.getOptions().isAutoReconnect()) {
                throw new IllegalStateException("Non-reconnecting Redis connection required");
            }
            byte[] dedupKey = bytes(DEDUP_PREFIX + identity);
            byte[][] keys = {dedupKey, bytes(stream)};
            byte[][] arguments = {bytes(identity), bytes(payload)};
            Long written = physical.sync().eval(PUBLISH_SCRIPT, ScriptOutputType.INTEGER, keys, arguments);
            if (!Long.valueOf(1).equals(written) || !physical.isOpen()) return false;
            ProtocolKeyword waitaof = () -> bytes("WAITAOF");
            CommandArgs<byte[], byte[]> waitArgs = new CommandArgs<>(ByteArrayCodec.INSTANCE)
                    .add(1).add(0).add(timeoutMillis);
            List<Long> response = physical.sync().dispatch(waitaof,
                    new io.lettuce.core.output.IntegerListOutput<>(ByteArrayCodec.INSTANCE), waitArgs);
            return response != null && response.size() == 2 && response.get(0) != null
                    && response.get(0) >= 1 && response.get(1) != null && response.get(1) >= 0;
        }
    }

    private byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }
}
