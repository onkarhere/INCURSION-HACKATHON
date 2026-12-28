UPDATE sla_rules sr
SET department_id = d.id
FROM departments d
WHERE d.code = CASE sr.category
  WHEN 'roads' THEN 'PMC'
  WHEN 'water' THEN 'WSB'
  WHEN 'electricity' THEN 'MSEDCL'
  WHEN 'garbage' THEN 'SWD'
  WHEN 'traffic' THEN 'TP'
  WHEN 'other' THEN 'GA'
  ELSE NULL
END
AND sr.department_id IS DISTINCT FROM d.id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM sla_rules WHERE department_id IS NULL) THEN
    RAISE EXCEPTION 'Every active grievance category needs an assigned department before migration 004 can proceed.';
  END IF;
END;
$$;

ALTER TABLE sla_rules
  ALTER COLUMN department_id SET NOT NULL,
  ADD CONSTRAINT sla_rules_id_department_category_unique UNIQUE (id, department_id, category);

ALTER TABLE grievances ADD COLUMN target_department_id uuid REFERENCES departments (id) ON DELETE RESTRICT;
UPDATE grievances g
SET target_department_id = sr.department_id,
    sla_rule_id = COALESCE(g.sla_rule_id, sr.id)
FROM sla_rules sr
WHERE sr.category = g.category AND g.target_department_id IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM grievances g
    LEFT JOIN sla_rules sr ON sr.id = g.sla_rule_id AND sr.department_id = g.target_department_id AND sr.category = g.category
    WHERE g.target_department_id IS NULL OR sr.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Existing grievances need category, SLA rule and target department reconciliation before migration 004 can proceed.';
  END IF;
END;
$$;

ALTER TABLE grievances
  ALTER COLUMN sla_rule_id SET NOT NULL,
  ALTER COLUMN target_department_id SET NOT NULL,
  ADD CONSTRAINT grievances_category_route_fk FOREIGN KEY (sla_rule_id, target_department_id, category)
    REFERENCES sla_rules (id, department_id, category) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION enforce_grievance_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'FILED' THEN
      RAISE EXCEPTION 'new grievances must start in FILED' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'grievance version must increment by exactly one' USING ERRCODE = '23514';
    END IF;
    IF (NEW.category, NEW.sla_rule_id, NEW.target_department_id) IS DISTINCT FROM (OLD.category, OLD.sla_rule_id, OLD.target_department_id) THEN
      RAISE EXCEPTION 'grievance category routing is immutable after filing' USING ERRCODE = '23514';
    END IF;
    IF OLD.status = 'VERIFIED_RESOLVED'
       AND (to_jsonb(NEW) - 'updated_at' - 'version') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'version') THEN
      RAISE EXCEPTION 'verified grievance history is immutable' USING ERRCODE = '55000';
    END IF;
    IF OLD.status <> NEW.status AND NOT (
      (OLD.status = 'FILED' AND NEW.status = 'ASSIGNED') OR
      (OLD.status = 'ASSIGNED' AND NEW.status IN ('IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION')) OR
      (OLD.status = 'IN_PROGRESS' AND NEW.status = 'AWAITING_CITIZEN_VERIFICATION') OR
      (OLD.status = 'AWAITING_CITIZEN_VERIFICATION' AND NEW.status IN ('DISPUTED', 'VERIFIED_RESOLVED')) OR
      (OLD.status = 'DISPUTED' AND NEW.status = 'IN_PROGRESS')
    ) THEN
      RAISE EXCEPTION 'invalid grievance status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '23514';
    END IF;
    IF OLD.sla_started_at IS NOT NULL AND (NEW.sla_started_at, NEW.sla_deadline_at, NEW.sla_duration_hours, NEW.sla_rule_id)
       IS DISTINCT FROM (OLD.sla_started_at, OLD.sla_deadline_at, OLD.sla_duration_hours, OLD.sla_rule_id) THEN
      RAISE EXCEPTION 'original department SLA timestamps are immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.sla_stopped_at IS NOT NULL AND NEW.sla_stopped_at IS DISTINCT FROM OLD.sla_stopped_at THEN
      RAISE EXCEPTION 'department SLA stop timestamp is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.sla_stopped_at IS NULL AND NEW.sla_stopped_at IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM resolution_attempts ra
      WHERE ra.grievance_id = NEW.id AND ra.attempt_number = 1 AND ra.submitted_at = NEW.sla_stopped_at
    ) THEN
      RAISE EXCEPTION 'department SLA may stop only at first resolution attempt submission' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'VERIFIED_RESOLVED' AND NOT EXISTS (
      SELECT 1 FROM citizen_verifications cv
      JOIN resolution_attempts ra ON ra.id = cv.resolution_attempt_id
      WHERE ra.grievance_id = NEW.id AND ra.status = 'ACCEPTED' AND cv.outcome = 'ACCEPT'
    ) THEN
      RAISE EXCEPTION 'VERIFIED_RESOLVED requires a citizen ACCEPT response' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'DISPUTED' AND NOT EXISTS (
      SELECT 1 FROM disputes d JOIN resolution_attempts ra ON ra.id = d.resolution_attempt_id
      WHERE d.grievance_id = NEW.id AND ra.status = 'DISPUTED'
    ) THEN
      RAISE EXCEPTION 'DISPUTED requires a persisted citizen dispute' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'AWAITING_CITIZEN_VERIFICATION' AND NOT EXISTS (
      SELECT 1 FROM resolution_attempts ra WHERE ra.grievance_id = NEW.id AND ra.status = 'SUBMITTED'
    ) THEN
      RAISE EXCEPTION 'AWAITING_CITIZEN_VERIFICATION requires a submitted resolution attempt' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.status = 'FILED' THEN
    IF NEW.current_assignment_id IS NOT NULL OR NEW.sla_started_at IS NOT NULL OR NEW.sla_deadline_at IS NOT NULL
       OR NEW.sla_stopped_at IS NOT NULL OR NEW.sla_duration_hours IS NOT NULL
       OR NEW.sla_rule_id IS NULL OR NEW.target_department_id IS NULL THEN
      RAISE EXCEPTION 'FILED grievances require category routing but cannot have an assignment or started SLA' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.current_assignment_id IS NULL OR NEW.sla_started_at IS NULL OR NEW.sla_deadline_at IS NULL
       OR NEW.sla_rule_id IS NULL OR NEW.target_department_id IS NULL OR NEW.sla_duration_hours IS NULL THEN
      RAISE EXCEPTION 'assigned grievances require current assignment and original SLA timestamps' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
