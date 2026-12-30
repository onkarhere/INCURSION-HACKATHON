CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  phone text,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('CITIZEN', 'OFFICER', 'ASSIGNER', 'OVERSIGHT', 'ADMIN')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT users_password_hash_not_empty CHECK (length(btrim(password_hash)) > 0)
);

CREATE UNIQUE INDEX users_phone_unique_idx ON users (phone) WHERE phone IS NOT NULL;
CREATE INDEX users_role_active_idx ON users (role, is_active);

CREATE TABLE citizens (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code = upper(btrim(code)) AND length(code) BETWEEN 2 AND 20),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE officers (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES departments (id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  employee_code text UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT officers_user_department_unique UNIQUE (user_id, department_id)
);

CREATE INDEX officers_department_active_idx ON officers (department_id, is_active);

CREATE FUNCTION enforce_user_profile_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual_role text;
  expected_role text;
BEGIN
  expected_role := CASE TG_TABLE_NAME WHEN 'citizens' THEN 'CITIZEN' ELSE 'OFFICER' END;
  SELECT role INTO actual_role FROM users WHERE id = NEW.user_id AND is_active;
  IF actual_role IS DISTINCT FROM expected_role THEN
    RAISE EXCEPTION '% profile requires an active % user', TG_TABLE_NAME, expected_role USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER citizens_role_guard BEFORE INSERT OR UPDATE OF user_id ON citizens
  FOR EACH ROW EXECUTE FUNCTION enforce_user_profile_role();
CREATE TRIGGER officers_role_guard BEFORE INSERT OR UPDATE OF user_id ON officers
  FOR EACH ROW EXECUTE FUNCTION enforce_user_profile_role();

CREATE TABLE sla_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  category text NOT NULL UNIQUE CHECK (length(btrim(category)) BETWEEN 1 AND 80),
  department_id uuid REFERENCES departments (id) ON DELETE RESTRICT,
  resolution_hours integer NOT NULL CHECK (resolution_hours > 0),
  followup_hours integer NOT NULL DEFAULT 48 CHECK (followup_hours > 0),
  escalate_after_hours integer[] NOT NULL DEFAULT ARRAY[24, 48, 72],
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sla_rule_effective_range CHECK (effective_to IS NULL OR effective_to > effective_from),
  CONSTRAINT sla_rule_escalation_offsets CHECK (cardinality(escalate_after_hours) > 0 AND 0 < ALL (escalate_after_hours))
);

CREATE INDEX sla_rules_active_category_idx ON sla_rules (category, effective_from DESC) WHERE is_active;

CREATE TABLE grievances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tracking_id text NOT NULL UNIQUE CHECK (tracking_id ~ '^GR-[0-9]{4}-[0-9]{5,}$'),
  citizen_id uuid NOT NULL REFERENCES citizens (user_id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (length(btrim(category)) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 10 AND 5000),
  address text,
  landmark text,
  city text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  priority text NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
  status text NOT NULL DEFAULT 'FILED' CHECK (status IN ('FILED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION', 'DISPUTED', 'VERIFIED_RESOLVED')),
  department_id uuid,
  current_officer_id uuid,
  current_assignment_id uuid,
  sla_rule_id uuid REFERENCES sla_rules (id) ON DELETE RESTRICT,
  sla_started_at timestamptz,
  sla_deadline_at timestamptz,
  sla_stopped_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT grievances_id_citizen_unique UNIQUE (id, citizen_id),
  CONSTRAINT grievances_current_assignment_fields CHECK (
    (current_assignment_id IS NULL AND department_id IS NULL AND current_officer_id IS NULL)
    OR (current_assignment_id IS NOT NULL AND department_id IS NOT NULL AND current_officer_id IS NOT NULL)
  ),
  CONSTRAINT grievances_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  ),
  CONSTRAINT grievances_sla_pair CHECK (
    (sla_started_at IS NULL AND sla_deadline_at IS NULL AND sla_stopped_at IS NULL)
    OR (sla_started_at IS NOT NULL AND sla_deadline_at IS NOT NULL AND sla_deadline_at > sla_started_at
        AND (sla_stopped_at IS NULL OR sla_stopped_at >= sla_started_at))
  )
);

CREATE INDEX grievances_citizen_created_idx ON grievances (citizen_id, created_at DESC);
CREATE INDEX grievances_status_deadline_idx ON grievances (status, sla_deadline_at);
CREATE INDEX grievances_department_status_idx ON grievances (department_id, status);
CREATE INDEX grievances_officer_status_idx ON grievances (current_officer_id, status);
CREATE INDEX grievances_category_created_idx ON grievances (category, created_at DESC);

CREATE TABLE assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id uuid NOT NULL REFERENCES grievances (id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES departments (id) ON DELETE RESTRICT,
  officer_id uuid NOT NULL,
  assigned_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  handoff_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assignments_officer_department_fk FOREIGN KEY (officer_id, department_id)
    REFERENCES officers (user_id, department_id) ON DELETE RESTRICT,
  CONSTRAINT assignments_end_after_start CHECK (ended_at IS NULL OR ended_at >= assigned_at),
  CONSTRAINT assignments_end_reason CHECK (ended_at IS NULL OR length(btrim(handoff_reason)) > 0),
  CONSTRAINT assignments_id_grievance_officer_department_unique UNIQUE (id, grievance_id, officer_id, department_id),
  CONSTRAINT assignments_id_grievance_officer_unique UNIQUE (id, grievance_id, officer_id)
);

CREATE UNIQUE INDEX assignments_one_active_per_grievance_idx ON assignments (grievance_id) WHERE ended_at IS NULL;
CREATE INDEX assignments_grievance_history_idx ON assignments (grievance_id, assigned_at DESC);
CREATE INDEX assignments_officer_history_idx ON assignments (officer_id, assigned_at DESC);

CREATE FUNCTION enforce_assignment_actor_and_officer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor_role text;
  officer_active boolean;
BEGIN
  SELECT role INTO actor_role FROM users WHERE id = NEW.assigned_by AND is_active;
  IF actor_role NOT IN ('ASSIGNER', 'ADMIN') THEN
    RAISE EXCEPTION 'assignment actor must have ASSIGNER or ADMIN role' USING ERRCODE = '23514';
  END IF;
  SELECT is_active INTO officer_active FROM officers
    WHERE user_id = NEW.officer_id AND department_id = NEW.department_id;
  IF officer_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'assignment requires an active officer in the selected department' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assignments_actor_guard BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION enforce_assignment_actor_and_officer();

ALTER TABLE grievances ADD CONSTRAINT grievances_current_assignment_fk
  FOREIGN KEY (current_assignment_id, id, current_officer_id, department_id)
  REFERENCES assignments (id, grievance_id, officer_id, department_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE officer_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id uuid NOT NULL REFERENCES grievances (id) ON DELETE RESTRICT,
  officer_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  action_type text NOT NULL CHECK (length(btrim(action_type)) BETWEEN 1 AND 80),
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT officer_actions_assignment_fk FOREIGN KEY (assignment_id, grievance_id, officer_id)
    REFERENCES assignments (id, grievance_id, officer_id) ON DELETE RESTRICT,
  CONSTRAINT officer_actions_id_grievance_unique UNIQUE (id, grievance_id)
);

CREATE INDEX officer_actions_grievance_created_idx ON officer_actions (grievance_id, created_at DESC);
CREATE INDEX officer_actions_officer_created_idx ON officer_actions (officer_id, created_at DESC);

CREATE FUNCTION enforce_current_officer_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM assignments a JOIN grievances g ON g.id = a.grievance_id
    WHERE a.id = NEW.assignment_id AND a.grievance_id = NEW.grievance_id
      AND a.officer_id = NEW.officer_id AND a.ended_at IS NULL
      AND g.current_assignment_id = a.id AND g.current_officer_id = a.officer_id
  ) THEN
    RAISE EXCEPTION 'officer operation must use the active current assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER officer_actions_current_assignment_guard BEFORE INSERT ON officer_actions
  FOR EACH ROW EXECUTE FUNCTION enforce_current_officer_assignment();

CREATE FUNCTION reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only history', TG_TABLE_NAME USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER officer_actions_append_only BEFORE UPDATE OR DELETE ON officer_actions
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TABLE resolution_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id uuid NOT NULL REFERENCES grievances (id) ON DELETE RESTRICT,
  officer_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  claim_text text NOT NULL CHECK (length(btrim(claim_text)) BETWEEN 8 AND 5000),
  status text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'ACCEPTED', 'DISPUTED')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resolution_attempts_assignment_fk FOREIGN KEY (assignment_id, grievance_id, officer_id)
    REFERENCES assignments (id, grievance_id, officer_id) ON DELETE RESTRICT,
  CONSTRAINT resolution_attempts_number_unique UNIQUE (grievance_id, attempt_number),
  CONSTRAINT resolution_attempts_id_grievance_unique UNIQUE (id, grievance_id),
  CONSTRAINT resolution_attempts_response_time CHECK (
    (status = 'SUBMITTED' AND responded_at IS NULL)
    OR (status IN ('ACCEPTED', 'DISPUTED') AND responded_at IS NOT NULL AND responded_at >= submitted_at)
  )
);

CREATE UNIQUE INDEX resolution_attempts_one_pending_idx ON resolution_attempts (grievance_id) WHERE status = 'SUBMITTED';
CREATE INDEX resolution_attempts_grievance_submitted_idx ON resolution_attempts (grievance_id, submitted_at DESC);
CREATE INDEX resolution_attempts_status_submitted_idx ON resolution_attempts (status, submitted_at DESC);

CREATE TRIGGER resolution_attempts_current_assignment_guard BEFORE INSERT ON resolution_attempts
  FOR EACH ROW EXECUTE FUNCTION enforce_current_officer_assignment();

CREATE TABLE citizen_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resolution_attempt_id uuid NOT NULL UNIQUE,
  grievance_id uuid NOT NULL,
  citizen_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('ACCEPT', 'DISPUTE')),
  note text,
  rating smallint CHECK (rating BETWEEN 1 AND 5),
  responded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT citizen_verifications_attempt_fk FOREIGN KEY (resolution_attempt_id, grievance_id)
    REFERENCES resolution_attempts (id, grievance_id) ON DELETE RESTRICT,
  CONSTRAINT citizen_verifications_owner_fk FOREIGN KEY (grievance_id, citizen_id)
    REFERENCES grievances (id, citizen_id) ON DELETE RESTRICT,
  CONSTRAINT citizen_verifications_attempt_outcome_unique UNIQUE (resolution_attempt_id, outcome),
  CONSTRAINT citizen_verifications_dispute_note CHECK (outcome <> 'DISPUTE' OR length(btrim(note)) > 0)
);

CREATE INDEX citizen_verifications_citizen_responded_idx ON citizen_verifications (citizen_id, responded_at DESC);

CREATE FUNCTION enforce_new_citizen_response() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM resolution_attempts ra
    WHERE ra.id = NEW.resolution_attempt_id AND ra.grievance_id = NEW.grievance_id
      AND ra.status = 'SUBMITTED'
  ) THEN
    RAISE EXCEPTION 'citizen response requires a submitted resolution attempt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER citizen_verifications_submitted_guard BEFORE INSERT ON citizen_verifications
  FOR EACH ROW EXECUTE FUNCTION enforce_new_citizen_response();

CREATE TRIGGER citizen_verifications_append_only BEFORE UPDATE OR DELETE ON citizen_verifications
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TABLE disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resolution_attempt_id uuid NOT NULL UNIQUE,
  grievance_id uuid NOT NULL,
  citizen_id uuid NOT NULL,
  outcome text NOT NULL DEFAULT 'DISPUTE' CHECK (outcome = 'DISPUTE'),
  reason_code text NOT NULL CHECK (length(btrim(reason_code)) BETWEEN 1 AND 80),
  explanation text NOT NULL CHECK (length(btrim(explanation)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT disputes_verification_fk FOREIGN KEY (resolution_attempt_id, outcome)
    REFERENCES citizen_verifications (resolution_attempt_id, outcome) ON DELETE RESTRICT,
  CONSTRAINT disputes_attempt_grievance_fk FOREIGN KEY (resolution_attempt_id, grievance_id)
    REFERENCES resolution_attempts (id, grievance_id) ON DELETE RESTRICT,
  CONSTRAINT disputes_owner_fk FOREIGN KEY (grievance_id, citizen_id)
    REFERENCES grievances (id, citizen_id) ON DELETE RESTRICT
);

CREATE INDEX disputes_grievance_created_idx ON disputes (grievance_id, created_at DESC);
CREATE INDEX disputes_citizen_created_idx ON disputes (citizen_id, created_at DESC);

CREATE TABLE evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id uuid NOT NULL REFERENCES grievances (id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  officer_action_id uuid,
  resolution_attempt_id uuid,
  storage_key text NOT NULL UNIQUE CHECK (length(btrim(storage_key)) BETWEEN 1 AND 500),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) BETWEEN 1 AND 255),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evidence_action_grievance_fk FOREIGN KEY (officer_action_id, grievance_id)
    REFERENCES officer_actions (id, grievance_id) ON DELETE RESTRICT,
  CONSTRAINT evidence_attempt_grievance_fk FOREIGN KEY (resolution_attempt_id, grievance_id)
    REFERENCES resolution_attempts (id, grievance_id) ON DELETE RESTRICT,
  CONSTRAINT evidence_single_parent CHECK (num_nonnulls(officer_action_id, resolution_attempt_id) <= 1)
);

CREATE INDEX evidence_grievance_created_idx ON evidence (grievance_id, created_at DESC);
CREATE INDEX evidence_action_idx ON evidence (officer_action_id) WHERE officer_action_id IS NOT NULL;
CREATE INDEX evidence_attempt_idx ON evidence (resolution_attempt_id) WHERE resolution_attempt_id IS NOT NULL;

CREATE FUNCTION enforce_grievance_evidence_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  existing_count integer;
BEGIN
  PERFORM 1 FROM grievances WHERE id = NEW.grievance_id FOR UPDATE;
  SELECT count(*) INTO existing_count FROM evidence WHERE grievance_id = NEW.grievance_id;
  IF existing_count >= 10 THEN
    RAISE EXCEPTION 'a grievance may have at most 10 evidence files' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER evidence_grievance_limit_guard BEFORE INSERT ON evidence
  FOR EACH ROW EXECUTE FUNCTION enforce_grievance_evidence_limit();

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  grievance_id uuid REFERENCES grievances (id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (length(btrim(type)) BETWEEN 1 AND 100),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT notifications_read_time CHECK (read_at IS NULL OR read_at >= created_at)
);

CREATE INDEX notifications_recipient_created_idx ON notifications (recipient_user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (recipient_user_id, created_at DESC) WHERE read_at IS NULL;

CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grievance_id uuid REFERENCES grievances (id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users (id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (length(btrim(event_type)) BETWEEN 1 AND 120),
  entity_type text NOT NULL CHECK (length(btrim(entity_type)) BETWEEN 1 AND 80),
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_grievance_created_idx ON audit_events (grievance_id, created_at DESC);
CREATE INDEX audit_events_actor_created_idx ON audit_events (actor_user_id, created_at DESC);
CREATE INDEX audit_events_type_created_idx ON audit_events (event_type, created_at DESC);

CREATE FUNCTION reject_audit_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER audit_events_no_update_or_delete
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_audit_event_mutation();

CREATE TABLE escalations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id uuid NOT NULL REFERENCES grievances (id) ON DELETE RESTRICT,
  sla_rule_id uuid NOT NULL REFERENCES sla_rules (id) ON DELETE RESTRICT,
  resolution_attempt_id uuid REFERENCES resolution_attempts (id) ON DELETE RESTRICT,
  level smallint NOT NULL CHECK (level > 0),
  kind text NOT NULL CHECK (kind IN ('DEPARTMENT_SLA', 'DISPUTE_FOLLOWUP', 'VERIFICATION_REMINDER')),
  triggered_at timestamptz NOT NULL,
  resolved_at timestamptz,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT escalations_resolved_time CHECK (resolved_at IS NULL OR resolved_at >= triggered_at)
);

CREATE UNIQUE INDEX escalations_without_attempt_unique_idx
  ON escalations (grievance_id, kind, level) WHERE resolution_attempt_id IS NULL;
CREATE UNIQUE INDEX escalations_with_attempt_unique_idx
  ON escalations (grievance_id, kind, level, resolution_attempt_id) WHERE resolution_attempt_id IS NOT NULL;
CREATE INDEX escalations_open_triggered_idx ON escalations (status, triggered_at) WHERE status = 'OPEN';
CREATE INDEX escalations_grievance_triggered_idx ON escalations (grievance_id, triggered_at DESC);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  refresh_token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auth_sessions_expiry CHECK (expires_at > created_at),
  CONSTRAINT auth_sessions_revocation CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE INDEX auth_sessions_user_expiry_idx ON auth_sessions (user_id, expires_at DESC);
CREATE INDEX auth_sessions_active_idx ON auth_sessions (expires_at) WHERE revoked_at IS NULL;

CREATE FUNCTION enforce_grievance_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'FILED' THEN
      RAISE EXCEPTION 'new grievances must start in FILED' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF OLD.status <> NEW.status AND NOT (
      (OLD.status = 'FILED' AND NEW.status = 'ASSIGNED') OR
      (OLD.status = 'ASSIGNED' AND NEW.status = 'AWAITING_CITIZEN_VERIFICATION') OR
      (OLD.status = 'ASSIGNED' AND NEW.status = 'IN_PROGRESS') OR
      (OLD.status = 'IN_PROGRESS' AND NEW.status = 'AWAITING_CITIZEN_VERIFICATION') OR
      (OLD.status = 'AWAITING_CITIZEN_VERIFICATION' AND NEW.status IN ('DISPUTED', 'VERIFIED_RESOLVED')) OR
      (OLD.status = 'DISPUTED' AND NEW.status = 'IN_PROGRESS')
    ) THEN
      RAISE EXCEPTION 'invalid grievance status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '23514';
    END IF;

    IF OLD.sla_started_at IS NOT NULL AND (NEW.sla_started_at, NEW.sla_deadline_at) IS DISTINCT FROM (OLD.sla_started_at, OLD.sla_deadline_at) THEN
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
    IF NEW.current_assignment_id IS NOT NULL OR NEW.sla_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'FILED grievances cannot have an assignment or started SLA' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.current_assignment_id IS NULL OR NEW.sla_started_at IS NULL OR NEW.sla_deadline_at IS NULL THEN
      RAISE EXCEPTION 'assigned grievances require current assignment and original SLA timestamps' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER grievances_lifecycle_guard
  BEFORE INSERT OR UPDATE ON grievances
  FOR EACH ROW EXECUTE FUNCTION enforce_grievance_lifecycle();

CREATE FUNCTION check_current_assignment_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_grievance_id uuid;
  current_grievance grievances%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'grievances' THEN
    target_grievance_id := COALESCE(NEW.id, OLD.id);
  ELSE
    target_grievance_id := COALESCE(NEW.grievance_id, OLD.grievance_id);
  END IF;

  SELECT * INTO current_grievance FROM grievances WHERE id = target_grievance_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF current_grievance.status = 'FILED' THEN
    IF current_grievance.current_assignment_id IS NOT NULL THEN
      RAISE EXCEPTION 'FILED grievance cannot point to an assignment' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM assignments a
    WHERE a.id = current_grievance.current_assignment_id
      AND a.grievance_id = current_grievance.id
      AND a.officer_id = current_grievance.current_officer_id
      AND a.department_id = current_grievance.department_id
      AND a.ended_at IS NULL
  ) THEN
    RAISE EXCEPTION 'current grievance officer and department must reference its active assignment' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER grievances_assignment_consistency
  AFTER INSERT OR UPDATE ON grievances DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_current_assignment_consistency();

CREATE CONSTRAINT TRIGGER assignments_grievance_consistency
  AFTER INSERT OR UPDATE ON assignments DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_current_assignment_consistency();

CREATE FUNCTION enforce_assignment_history_immutability() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.grievance_id, NEW.department_id, NEW.officer_id, NEW.assigned_by, NEW.assigned_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.grievance_id, OLD.department_id, OLD.officer_id, OLD.assigned_by, OLD.assigned_at, OLD.created_at) THEN
    RAISE EXCEPTION 'assignment history fields are immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.ended_at IS NOT NULL AND (NEW.ended_at, NEW.handoff_reason) IS DISTINCT FROM (OLD.ended_at, OLD.handoff_reason) THEN
    RAISE EXCEPTION 'ended assignment history is immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assignments_history_guard
  BEFORE UPDATE ON assignments FOR EACH ROW EXECUTE FUNCTION enforce_assignment_history_immutability();

CREATE FUNCTION enforce_resolution_attempt_response() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.grievance_id, NEW.officer_id, NEW.assignment_id, NEW.attempt_number, NEW.claim_text, NEW.submitted_at, NEW.created_at)
       IS DISTINCT FROM
       (OLD.id, OLD.grievance_id, OLD.officer_id, OLD.assignment_id, OLD.attempt_number, OLD.claim_text, OLD.submitted_at, OLD.created_at) THEN
      RAISE EXCEPTION 'resolution attempt claim history is immutable' USING ERRCODE = '55000';
    END IF;
    IF OLD.status <> 'SUBMITTED' OR NEW.status NOT IN ('ACCEPTED', 'DISPUTED') OR NEW.responded_at IS NULL THEN
      RAISE EXCEPTION 'resolution attempt may only transition once from SUBMITTED to a citizen outcome' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM citizen_verifications cv
      WHERE cv.resolution_attempt_id = NEW.id
        AND cv.outcome = CASE NEW.status WHEN 'ACCEPTED' THEN 'ACCEPT' ELSE 'DISPUTE' END
        AND cv.responded_at = NEW.responded_at
    ) THEN
      RAISE EXCEPTION 'resolution attempt outcome requires matching citizen verification' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER resolution_attempt_response_guard
  BEFORE UPDATE ON resolution_attempts FOR EACH ROW EXECUTE FUNCTION enforce_resolution_attempt_response();

CREATE FUNCTION enforce_dispute_response_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM citizen_verifications cv
    WHERE cv.resolution_attempt_id = NEW.resolution_attempt_id
      AND cv.grievance_id = NEW.grievance_id
      AND cv.citizen_id = NEW.citizen_id
      AND cv.outcome = 'DISPUTE'
  ) THEN
    RAISE EXCEPTION 'dispute requires matching citizen DISPUTE verification' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER disputes_verification_guard
  BEFORE INSERT ON disputes FOR EACH ROW EXECUTE FUNCTION enforce_dispute_response_consistency();

CREATE TRIGGER disputes_append_only BEFORE UPDATE OR DELETE ON disputes
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE FUNCTION check_resolution_response_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_attempt_id uuid;
  attempt_row resolution_attempts%ROWTYPE;
  response_row citizen_verifications%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'resolution_attempts' THEN
    target_attempt_id := COALESCE((to_jsonb(NEW) ->> 'id')::uuid, (to_jsonb(OLD) ->> 'id')::uuid);
  ELSE
    target_attempt_id := COALESCE((to_jsonb(NEW) ->> 'resolution_attempt_id')::uuid, (to_jsonb(OLD) ->> 'resolution_attempt_id')::uuid);
  END IF;
  SELECT * INTO attempt_row FROM resolution_attempts WHERE id = target_attempt_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO response_row FROM citizen_verifications WHERE resolution_attempt_id = target_attempt_id;

  IF attempt_row.status = 'SUBMITTED' AND FOUND THEN
    RAISE EXCEPTION 'submitted attempt cannot already have a citizen response' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'ACCEPTED' AND (NOT FOUND OR response_row.outcome <> 'ACCEPT' OR response_row.responded_at <> attempt_row.responded_at) THEN
    RAISE EXCEPTION 'accepted attempt requires one matching ACCEPT response' USING ERRCODE = '23514';
  ELSIF attempt_row.status = 'DISPUTED' AND (NOT FOUND OR response_row.outcome <> 'DISPUTE' OR response_row.responded_at <> attempt_row.responded_at) THEN
    RAISE EXCEPTION 'disputed attempt requires one matching DISPUTE response' USING ERRCODE = '23514';
  END IF;
  IF attempt_row.status = 'DISPUTED' AND NOT EXISTS (SELECT 1 FROM disputes WHERE resolution_attempt_id = target_attempt_id) THEN
    RAISE EXCEPTION 'disputed attempt requires a dispute record' USING ERRCODE = '23514';
  END IF;
  IF attempt_row.status = 'ACCEPTED' AND EXISTS (SELECT 1 FROM disputes WHERE resolution_attempt_id = target_attempt_id) THEN
    RAISE EXCEPTION 'accepted attempt cannot have a dispute record' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER resolution_attempt_response_consistency
  AFTER INSERT OR UPDATE ON resolution_attempts DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_resolution_response_consistency();
CREATE CONSTRAINT TRIGGER citizen_response_attempt_consistency
  AFTER INSERT ON citizen_verifications DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_resolution_response_consistency();
CREATE CONSTRAINT TRIGGER dispute_attempt_consistency
  AFTER INSERT ON disputes DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_resolution_response_consistency();
