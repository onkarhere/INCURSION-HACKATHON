ALTER TABLE disputes
  ADD COLUMN followup_started_at timestamptz,
  ADD COLUMN followup_deadline_at timestamptz,
  ADD COLUMN followup_completed_at timestamptz;

DROP TRIGGER disputes_append_only ON disputes;

UPDATE disputes d
SET followup_started_at = d.created_at,
    followup_deadline_at = d.created_at + make_interval(hours => COALESCE(sr.followup_hours, 48))
FROM resolution_attempts ra
JOIN grievances g ON g.id = ra.grievance_id
LEFT JOIN sla_rules sr ON sr.id = g.sla_rule_id
WHERE ra.id = d.resolution_attempt_id;

ALTER TABLE disputes
  ALTER COLUMN followup_started_at SET NOT NULL,
  ALTER COLUMN followup_deadline_at SET NOT NULL,
  ADD CONSTRAINT disputes_followup_deadline CHECK (followup_deadline_at > followup_started_at),
  ADD CONSTRAINT disputes_followup_completion CHECK (followup_completed_at IS NULL OR followup_completed_at >= followup_started_at);

CREATE INDEX disputes_followup_pending_idx ON disputes (followup_deadline_at) WHERE followup_completed_at IS NULL;

ALTER TABLE grievances ADD COLUMN sla_duration_hours integer;
UPDATE grievances g SET sla_duration_hours = sr.resolution_hours
FROM sla_rules sr WHERE sr.id = g.sla_rule_id AND g.sla_started_at IS NOT NULL;
ALTER TABLE grievances ADD CONSTRAINT grievances_sla_duration_snapshot
  CHECK ((sla_started_at IS NULL AND sla_duration_hours IS NULL)
      OR (sla_started_at IS NOT NULL AND sla_duration_hours > 0));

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
    IF NEW.current_assignment_id IS NOT NULL OR NEW.sla_started_at IS NOT NULL OR NEW.sla_rule_id IS NOT NULL THEN
      RAISE EXCEPTION 'FILED grievances cannot have an assignment or started SLA' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.current_assignment_id IS NULL OR NEW.sla_started_at IS NULL OR NEW.sla_deadline_at IS NULL
       OR NEW.sla_rule_id IS NULL OR NEW.sla_duration_hours IS NULL THEN
      RAISE EXCEPTION 'assigned grievances require current assignment and original SLA timestamps' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_current_assignment_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_grievance_id uuid;
  current_grievance grievances%ROWTYPE;
  first_assignment_at timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'grievances' THEN
    target_grievance_id := NEW.id;
  ELSE
    target_grievance_id := NEW.grievance_id;
  END IF;

  SELECT * INTO current_grievance FROM grievances WHERE id = target_grievance_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF current_grievance.status = 'FILED' THEN
    IF current_grievance.current_assignment_id IS NOT NULL OR current_grievance.sla_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'FILED grievance cannot have an assignment or started SLA' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM assignments a
    WHERE a.id = current_grievance.current_assignment_id
      AND a.grievance_id = current_grievance.id
      AND a.officer_id = current_grievance.current_officer_id
      AND a.department_id = current_grievance.department_id
      AND a.ended_at IS NULL
  ) THEN
    RAISE EXCEPTION 'current grievance officer and department must reference its active assignment' USING ERRCODE = '23514';
  END IF;

  SELECT a.assigned_at INTO first_assignment_at
  FROM assignments a WHERE a.grievance_id = current_grievance.id
  ORDER BY a.assigned_at ASC, a.id ASC LIMIT 1;
  IF first_assignment_at IS NULL OR current_grievance.sla_started_at <> first_assignment_at
     OR current_grievance.sla_duration_hours IS NULL
     OR current_grievance.sla_deadline_at <> first_assignment_at + make_interval(hours => current_grievance.sla_duration_hours)
     OR NOT EXISTS (SELECT 1 FROM sla_rules sr WHERE sr.id = current_grievance.sla_rule_id AND sr.category = current_grievance.category) THEN
    RAISE EXCEPTION 'original department SLA must equal first assignment plus the matching active rule' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_current_officer_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_status text;
BEGIN
  SELECT g.status INTO current_status
  FROM assignments a JOIN grievances g ON g.id = a.grievance_id
  WHERE a.id = NEW.assignment_id AND a.grievance_id = NEW.grievance_id
    AND a.officer_id = NEW.officer_id AND a.ended_at IS NULL
    AND g.current_assignment_id = a.id AND g.current_officer_id = a.officer_id;

  IF current_status IS NULL THEN
    RAISE EXCEPTION 'officer operation must use the active current assignment' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'resolution_attempts' AND current_status NOT IN ('ASSIGNED', 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'resolution attempt requires ASSIGNED or IN_PROGRESS grievance' USING ERRCODE = '23514';
  ELSIF TG_TABLE_NAME = 'officer_actions' AND current_status NOT IN ('ASSIGNED', 'IN_PROGRESS', 'DISPUTED') THEN
    RAISE EXCEPTION 'officer action is not allowed in the current grievance status' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_new_citizen_response() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM resolution_attempts ra JOIN grievances g ON g.id = ra.grievance_id
    WHERE ra.id = NEW.resolution_attempt_id AND ra.grievance_id = NEW.grievance_id
      AND ra.status = 'SUBMITTED' AND g.status = 'AWAITING_CITIZEN_VERIFICATION'
  ) THEN
    RAISE EXCEPTION 'citizen response requires a submitted attempt awaiting verification' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_resolution_response_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_attempt_id uuid;
  attempt_row resolution_attempts%ROWTYPE;
  response_row citizen_verifications%ROWTYPE;
  current_grievance grievances%ROWTYPE;
  first_submitted_at timestamptz;
  response_found boolean;
BEGIN
  IF TG_TABLE_NAME = 'resolution_attempts' THEN
    target_attempt_id := COALESCE((to_jsonb(NEW) ->> 'id')::uuid, (to_jsonb(OLD) ->> 'id')::uuid);
  ELSE
    target_attempt_id := COALESCE((to_jsonb(NEW) ->> 'resolution_attempt_id')::uuid, (to_jsonb(OLD) ->> 'resolution_attempt_id')::uuid);
  END IF;
  SELECT * INTO attempt_row FROM resolution_attempts WHERE id = target_attempt_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO response_row FROM citizen_verifications WHERE resolution_attempt_id = target_attempt_id;
  response_found := FOUND;
  SELECT * INTO current_grievance FROM grievances WHERE id = attempt_row.grievance_id;

  IF attempt_row.status = 'SUBMITTED' AND response_found THEN
    RAISE EXCEPTION 'submitted attempt cannot already have a citizen response' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'ACCEPTED' AND (NOT response_found OR response_row.outcome <> 'ACCEPT' OR response_row.responded_at <> attempt_row.responded_at) THEN
    RAISE EXCEPTION 'accepted attempt requires one matching ACCEPT response' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'DISPUTED' AND (NOT response_found OR response_row.outcome <> 'DISPUTE' OR response_row.responded_at <> attempt_row.responded_at) THEN
    RAISE EXCEPTION 'disputed attempt requires one matching DISPUTE response' USING ERRCODE = '23514';
  END IF;

  IF attempt_row.status = 'ACCEPTED' AND current_grievance.status <> 'VERIFIED_RESOLVED' THEN
    RAISE EXCEPTION 'accepted attempt requires VERIFIED_RESOLVED grievance' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'DISPUTED' AND current_grievance.status NOT IN
      ('DISPUTED', 'IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION', 'VERIFIED_RESOLVED') THEN
    RAISE EXCEPTION 'disputed attempt requires a grievance still in the reopened lifecycle' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'SUBMITTED' AND current_grievance.status <> 'AWAITING_CITIZEN_VERIFICATION' THEN
    RAISE EXCEPTION 'submitted attempt requires AWAITING_CITIZEN_VERIFICATION grievance' USING ERRCODE = '23514';
  END IF;

  IF attempt_row.status = 'DISPUTED' AND NOT EXISTS (
    SELECT 1 FROM disputes d WHERE d.resolution_attempt_id = target_attempt_id
  ) THEN
    RAISE EXCEPTION 'disputed attempt requires a dispute record' USING ERRCODE = '23514';
  END IF;
  IF attempt_row.status = 'ACCEPTED' AND EXISTS (
    SELECT 1 FROM disputes d WHERE d.resolution_attempt_id = target_attempt_id
  ) THEN
    RAISE EXCEPTION 'accepted attempt cannot have a dispute record' USING ERRCODE = '23514';
  END IF;

  SELECT submitted_at INTO first_submitted_at FROM resolution_attempts
  WHERE grievance_id = attempt_row.grievance_id AND attempt_number = 1;
  IF first_submitted_at IS NULL AND current_grievance.sla_stopped_at IS NOT NULL THEN
    RAISE EXCEPTION 'department SLA cannot stop without a first resolution attempt' USING ERRCODE = '23514';
  ELSIF first_submitted_at IS NOT NULL AND current_grievance.sla_stopped_at IS DISTINCT FROM first_submitted_at THEN
    RAISE EXCEPTION 'department SLA stop must equal first resolution attempt submission' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION set_dispute_followup_clock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  configured_hours integer;
BEGIN
  SELECT COALESCE(sr.followup_hours, 48) INTO configured_hours
  FROM resolution_attempts ra
  JOIN grievances g ON g.id = ra.grievance_id
  LEFT JOIN sla_rules sr ON sr.id = g.sla_rule_id
  WHERE ra.id = NEW.resolution_attempt_id AND ra.grievance_id = NEW.grievance_id;
  IF configured_hours IS NULL THEN configured_hours := 48; END IF;
  NEW.followup_started_at := NEW.created_at;
  NEW.followup_deadline_at := NEW.created_at + make_interval(hours => configured_hours);
  RETURN NEW;
END;
$$;

CREATE TRIGGER disputes_followup_clock BEFORE INSERT ON disputes
  FOR EACH ROW EXECUTE FUNCTION set_dispute_followup_clock();

CREATE OR REPLACE FUNCTION enforce_dispute_history_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'dispute decision history cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF (NEW.id, NEW.resolution_attempt_id, NEW.grievance_id, NEW.citizen_id, NEW.outcome, NEW.reason_code,
      NEW.explanation, NEW.created_at, NEW.followup_started_at, NEW.followup_deadline_at)
     IS DISTINCT FROM
     (OLD.id, OLD.resolution_attempt_id, OLD.grievance_id, OLD.citizen_id, OLD.outcome, OLD.reason_code,
      OLD.explanation, OLD.created_at, OLD.followup_started_at, OLD.followup_deadline_at) THEN
    RAISE EXCEPTION 'dispute decision history is immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.followup_completed_at IS NOT NULL OR NEW.followup_completed_at IS NULL OR NEW.followup_completed_at < OLD.followup_started_at THEN
    RAISE EXCEPTION 'dispute follow-up may be completed once by a subsequent officer action' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER disputes_history_guard BEFORE UPDATE OR DELETE ON disputes
  FOR EACH ROW EXECUTE FUNCTION enforce_dispute_history_immutability();

CREATE FUNCTION complete_dispute_followup_on_action() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE disputes d SET followup_completed_at = NEW.created_at
  FROM resolution_attempts ra
  WHERE ra.id = d.resolution_attempt_id AND ra.grievance_id = NEW.grievance_id
    AND ra.status = 'DISPUTED' AND d.followup_completed_at IS NULL
    AND d.created_at <= NEW.created_at;
  RETURN NULL;
END;
$$;

CREATE TRIGGER officer_action_completes_dispute_followup
  AFTER INSERT ON officer_actions FOR EACH ROW EXECUTE FUNCTION complete_dispute_followup_on_action();
