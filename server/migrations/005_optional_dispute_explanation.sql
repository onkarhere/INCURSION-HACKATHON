ALTER TABLE disputes
  ALTER COLUMN explanation DROP NOT NULL,
  DROP CONSTRAINT disputes_explanation_check,
  ADD CONSTRAINT disputes_explanation_length CHECK (
    explanation IS NULL OR length(btrim(explanation)) BETWEEN 1 AND 5000
  );
