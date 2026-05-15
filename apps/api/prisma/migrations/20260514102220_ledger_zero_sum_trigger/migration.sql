-- Enforce the zero-sum invariant for every LedgerTransaction.
-- The sum of entry amounts grouped by (transactionId, assetId) must be exactly 0
-- after every change to the entries table.

CREATE OR REPLACE FUNCTION check_ledger_zero_sum() RETURNS trigger AS $$
DECLARE
  tx_id text;
  bad_row record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    tx_id := OLD."transactionId";
  ELSE
    tx_id := NEW."transactionId";
  END IF;

  -- Allow inserts that build up a transaction inside one statement; only check
  -- at COMMIT (deferred). The constraint trigger is created as INITIALLY DEFERRED
  -- below so the actual enforcement happens at COMMIT time.
  SELECT le."assetId" AS asset_id, SUM(le.amount) AS total
    INTO bad_row
    FROM "LedgerEntry" le
    WHERE le."transactionId" = tx_id
    GROUP BY le."assetId"
    HAVING SUM(le.amount) <> 0
    LIMIT 1;

  IF bad_row IS NOT NULL THEN
    RAISE EXCEPTION 'Ledger zero-sum violation for transaction % (asset=% total=%)',
      tx_id, bad_row.asset_id, bad_row.total;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_entry_zero_sum
AFTER INSERT OR UPDATE OR DELETE ON "LedgerEntry"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_ledger_zero_sum();
