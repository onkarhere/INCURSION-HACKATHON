-- Rename the default fallback rule for the "other" category.
UPDATE sla_rules
SET name = 'Uncategorised default'
WHERE category = 'other' AND name = 'Other default';

-- Add the Illegal Posters category route (Pune Municipal Corp., 3 days).
-- On a fresh database this runs before the seed, which then inserts the rule.
INSERT INTO sla_rules (name, category, department_id, resolution_hours, followup_hours)
SELECT 'Illegal Posters default', 'posters', d.id, 72, 48
FROM departments d
WHERE d.code = 'PMC' AND d.is_active
ON CONFLICT (category) DO NOTHING;
