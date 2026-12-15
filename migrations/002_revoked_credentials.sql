-- Minimal, personal-data-free record of revoked credentials so the public registry can keep answering
-- "revoked" after the account that earned the credential has been deleted (GDPR erasure support).
CREATE TABLE revoked_credentials (
  serial     text PRIMARY KEY,
  revoked_at timestamptz NOT NULL DEFAULT now(),
  reason     text NOT NULL DEFAULT ''
);
