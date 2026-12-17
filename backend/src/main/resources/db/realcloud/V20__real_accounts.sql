CREATE TABLE registration_invites (
    token_hash char(64) PRIMARY KEY,
    email varchar(320) NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX registration_invites_email ON registration_invites(email);
ALTER TABLE private_documents DROP CONSTRAINT private_documents_user_id_fkey;
ALTER TABLE private_documents ADD CONSTRAINT private_documents_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
