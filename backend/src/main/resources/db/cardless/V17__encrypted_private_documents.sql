-- Only the cardless profile includes this location. Existing filesystem references stay untouched.
CREATE TABLE private_documents (
    user_id UUID NOT NULL REFERENCES users(id),
    storage_key VARCHAR(256) NOT NULL,
    nonce BYTEA NOT NULL UNIQUE CHECK (octet_length(nonce) = 12),
    ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) BETWEEN 17 AND 10485776),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, storage_key)
);
