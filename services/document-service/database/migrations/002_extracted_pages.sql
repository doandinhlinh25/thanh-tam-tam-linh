CREATE TABLE IF NOT EXISTS extracted_pages (
    tenant_id TEXT NOT NULL,
    document_id TEXT NOT NULL REFERENCES documents (document_id),
    document_version INTEGER NOT NULL CHECK (document_version > 0),
    page_number INTEGER NOT NULL CHECK (page_number > 0),
    text_content TEXT NOT NULL,
    PRIMARY KEY (tenant_id, document_id, document_version, page_number)
);

CREATE INDEX IF NOT EXISTS extracted_pages_document_idx
    ON extracted_pages (document_id, document_version);
