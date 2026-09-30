-- M3-B: per-batch nonce for the push optimistic lock. The bump sets it only while last_rev still
-- matches what the handler read; every other statement in the batch checks that it holds our nonce.
ALTER TABLE households ADD COLUMN push_nonce TEXT;
