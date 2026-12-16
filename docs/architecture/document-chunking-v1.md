# Document chunking v1

Leader approved the following D04 configuration on 2026-12-16.

| Setting | Value |
|---|---|
| Provider | OpenAI |
| Model | text-embedding-3-small |
| Revision | Provider alias, no immutable revision available |
| Tokenizer | cl100k_base, JTokkit 1.1.0 |
| Application input ceiling | 8191 tokens |
| Content size | 512 tokens |
| Overlap | 64 tokens |
| Nominal stride | 448 tokens |
| Prefix | Empty |
| Application-added overhead | 0 tokens |
| Embedding dimensions | 1536, provider default |

Chunking counts the actual text using ordinary cl100k_base encoding. Special-token-like text remains ordinary document content. The chunker checks the complete prefixed input and configured overhead before returning each chunk. It preserves source text and page provenance, prefers natural boundaries where feasible, and limits overlap to the configured token budget. Boundary selection may shorten chunks and change the actual stride.

The alias can drift. Changes to the model, tokenizer, encoding implementation or input formatting require compatibility evaluation and a decision on re-chunking and re-embedding. Chunk identities include model and chunking configuration. Index versions must not mix incompatible model spaces.

The chunker is disabled by default and has no provider network calls. D04 does not implement embedding, indexing or activation of the ingestion worker. ACL authority remains with Document authorization.

Sources
- https://developers.openai.com/api/docs/models/text-embedding-3-small
- https://developers.openai.com/api/docs/guides/embeddings
- https://developers.openai.com/cookbook/examples/embedding_long_inputs
- https://jtokkit.knuddels.de/docs/getting-started/usage
