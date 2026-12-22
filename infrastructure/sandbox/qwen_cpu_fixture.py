"""Offline single-input CPU fixture for the sandbox smoke and automatic READY test."""

import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from qwen_smoke import MODEL, validate


def read_input(body):
    if not isinstance(body, dict) or body.get("model") != MODEL or "dimensions" in body:
        raise ValueError("Expected the pinned native-width deployment")
    texts = body.get("input")
    if not isinstance(texts, list) or len(texts) != 1 or not isinstance(texts[0], str) or not texts[0].strip():
        raise ValueError("Only a single nonempty text is supported")
    return texts


def main():
    import torch
    from transformers import AutoModel, AutoTokenizer

    if os.environ.get("HF_HUB_OFFLINE") != "1" or os.environ.get("QWEN_SANDBOX") != "1":
        raise RuntimeError("Use the read-only offline model cache")
    model, revision = MODEL.split("@")
    torch.set_num_threads(2)
    tokenizer = AutoTokenizer.from_pretrained(model, revision=revision, local_files_only=True, padding_side="left")
    encoder = AutoModel.from_pretrained(
        model, revision=revision, local_files_only=True, dtype="auto", use_safetensors=True
    ).eval()
    if encoder.config.hidden_size != 1024:
        raise RuntimeError("Unexpected model width")

    class Handler(BaseHTTPRequestHandler):
        timeout = 10

        def log_message(self, *args):
            pass  # Never log request data.

        def do_GET(self):
            if self.path != "/health":
                return self.send_error(404)
            self.send_response(200)
            self.end_headers()

        def do_POST(self):
            if self.path != "/v1/embeddings":
                return self.send_error(404)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 16384:
                    return self.send_error(413)
                texts = read_input(json.loads(self.rfile.read(size)))
            except (ValueError, RecursionError):
                return self.send_error(400)
            inputs = tokenizer(texts, return_tensors="pt", padding=True)
            if inputs.input_ids.shape[1] > 1024:
                return self.send_error(413)
            with torch.inference_mode():
                # Single input with left padding. The last token always belongs to the text.
                pooled = encoder(**inputs, use_cache=False).last_hidden_state[:, -1, :].float()
                vector = torch.nn.functional.normalize(pooled, p=2, dim=1)[0].tolist()
            result = {"model": MODEL, "data": [{"index": 0, "embedding": vector}]}
            validate(result, 1)
            data = json.dumps(result, allow_nan=False).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    # The sandbox container publishes this port on host loopback only.
    with HTTPServer(("0.0.0.0", 8000), Handler) as server:
        print(f"Ready for sandbox requests: {MODEL}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
