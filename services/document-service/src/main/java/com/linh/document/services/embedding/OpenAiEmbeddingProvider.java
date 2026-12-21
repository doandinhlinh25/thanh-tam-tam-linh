package com.linh.document.services.embedding;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** OpenAI-compatible protocol for a locally deployed, revision-pinned model only. */
public final class OpenAiEmbeddingProvider implements EmbeddingProvider, AutoCloseable {
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private final URI endpoint;
    private final HttpClient client;
    private final Duration timeout;

    public OpenAiEmbeddingProvider(int port, Duration timeout) {
        if (port < 1 || port > 65535 || timeout.isNegative() || timeout.isZero()
                || timeout.compareTo(Duration.ofSeconds(60)) > 0) throw new IllegalArgumentException("Invalid limits");
        this.endpoint = URI.create("http://127.0.0.1:" + port + "/v1/embeddings");
        this.timeout = timeout;
        // The loopback vLLM server rejects cleartext HTTP/2 upgrade requests.
        this.client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(timeout)
                .followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY).build();
    }

    @Override public List<double[]> embed(EmbeddingProfile profile, List<String> texts) {
        if (texts.isEmpty() || texts.size() > profile.batchSize() || texts.stream().anyMatch(String::isBlank))
            throw new IllegalArgumentException("Invalid embedding batch");
        String deployment = profile.model() + "@" + profile.revision();
        try {
            var payload = JSON.createObjectNode().put("model", deployment).put("encoding_format", "float");
            payload.set("input", JSON.valueToTree(texts));
            if (!profile.usesNativeQwenWidth()) payload.put("dimensions", profile.dimension());
            byte[] body = JSON.writeValueAsBytes(payload);
            HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(timeout)
                    .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            var future = client.sendAsync(request, ignored -> new LimitedBody());
            HttpResponse<byte[]> response;
            try {
                response = future.get(timeout.toNanos(), TimeUnit.NANOSECONDS);
            } catch (TimeoutException | InterruptedException failure) {
                future.cancel(true);
                throw failure;
            } catch (ExecutionException failure) {
                if (failure.getCause() instanceof IllegalArgumentException) throw invalid();
                throw new Unavailable();
            }
            int status = response.statusCode();
            if (status == 429 || status >= 500) throw new Unavailable();
            if (status != 200) throw invalid();
            var root = JSON.readTree(response.body());
            var data = root.path("data");
            if (!deployment.equals(root.path("model").textValue()) || !data.isArray()
                    || data.size() != texts.size()) throw invalid();
            double[][] result = new double[texts.size()][];
            for (var row : data) {
                var index = row.path("index");
                var vector = row.path("embedding");
                int i = index.intValue();
                if (!index.isInt() || i < 0 || i >= result.length || result[i] != null
                        || !vector.isArray() || vector.size() != profile.dimension()) throw invalid();
                result[i] = new double[profile.dimension()];
                for (int j = 0; j < vector.size(); j++) {
                    if (!vector.get(j).isNumber()) throw invalid();
                    result[i][j] = vector.get(j).doubleValue();
                }
            }
            return List.of(result);
        } catch (com.fasterxml.jackson.core.JsonProcessingException malformed) {
            throw invalid();
        } catch (IOException | TimeoutException failure) {
            throw new Unavailable();
        } catch (InterruptedException cancelled) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Embedding cancelled");
        }
    }

    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private int remaining = 8_388_608;

        @Override public CompletionStage<byte[]> getBody() { return delegate.getBody(); }
        @Override public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            delegate.onSubscribe(subscription);
        }
        @Override public void onNext(List<ByteBuffer> buffers) {
            for (var buffer : buffers) {
                if (buffer.remaining() > remaining) {
                    delegate.onError(invalid());
                    subscription.cancel();
                    return;
                }
                remaining -= buffer.remaining();
            }
            delegate.onNext(buffers);
        }
        @Override public void onError(Throwable error) { delegate.onError(error); }
        @Override public void onComplete() { delegate.onComplete(); }
    }

    private static IllegalArgumentException invalid() {
        return new IllegalArgumentException("Invalid embedding response");
    }

    @Override public void close() { client.close(); }
}
