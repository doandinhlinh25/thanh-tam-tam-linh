CREATE TABLE IF NOT EXISTS extraction_message_audit (
    source_stream TEXT NOT NULL,
    consumer_group TEXT NOT NULL,
    stream_message_id TEXT NOT NULL,
    tenant_id TEXT,
    document_id TEXT,
    job_id TEXT,
    message_document_version INTEGER,
    current_document_version INTEGER,
    reason_code TEXT NOT NULL,
    decision TEXT NOT NULL,
    correlation_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (source_stream, consumer_group, stream_message_id)
);

CREATE INDEX IF NOT EXISTS extraction_message_audit_document_idx
    ON extraction_message_audit (tenant_id, document_id, message_document_version);
