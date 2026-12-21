"""Validate and time the local D05 protocol with synthetic inputs only."""
import argparse
import json
import math
import statistics
import time
from http.client import HTTPConnection

MODEL = "Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3"
PREFIX = "Instruct: Given a question, retrieve passages that answer the question\nQuery: "


def validate(result, count):
    rows = result.get("data")
    if result.get("model") != MODEL or not isinstance(rows, list) or len(rows) != count:
        raise ValueError("Deployment or batch size mismatch")
    seen = set()
    for row in rows:
        index, vector = row.get("index"), row.get("embedding")
        if type(index) is not int or index not in range(count) or index in seen:
            raise ValueError("Invalid response index")
        seen.add(index)
        if not isinstance(vector, list) or len(vector) != 1024 or not all(
            type(x) in (float, int) and math.isfinite(x) for x in vector
        ) or not any(vector):
            raise ValueError("Invalid 1024-dimensional embedding")


def embed(texts):
    body = json.dumps(dict(model=MODEL, encoding_format="float", input=texts))
    connection = HTTPConnection("127.0.0.1", 8090, timeout=60)
    try:
        connection.request("POST", "/v1/embeddings", body, {"Content-Type": "application/json"})
        response = connection.getresponse()
        raw = response.read(1048577)
        if response.status != 200:
            reason = "check dimensions support" if b"dimensions" in raw else "check deployment"
            raise RuntimeError(f"HTTP {response.status}: {reason}. Stop before indexing.")
        if len(raw) > 1048576:
            raise ValueError("Unexpected response size")
        result = json.loads(raw)
        validate(result, len(texts))
        return [row["embedding"] for row in sorted(result["data"], key=lambda row: row["index"])]
    finally:
        connection.close()


def measure(texts):
    start = time.perf_counter()
    embed(texts)
    return (time.perf_counter() - start) * 1000


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--benchmark", action="store_true", help="time 20 questions and one batch of 8 passages")
    args = parser.parse_args()
    print(f"model={MODEL} smoke_ms={measure([PREFIX + 'What is a test?']):.2f}")
    if args.benchmark:
        samples = [measure([PREFIX + f"What is requirement {i}?"]) for i in range(20)]
        print(f"batch=1 n=20 median_ms={statistics.median(samples):.2f} "
              f"p95_ms={sorted(samples)[18]:.2f} max_ms={max(samples):.2f}")
        passages = [f"Section 1.{j}. " + "Software testing checks requirements. " * 64 for j in range(8)]
        print(f"batch=8 n=1 elapsed_ms={measure(passages):.2f}")
