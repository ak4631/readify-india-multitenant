-- Optional per-outlet partner-admin approval before a membership pass is issued.
ALTER TABLE admin.vendors ADD COLUMN require_admin_approval boolean NOT NULL DEFAULT false;

-- Holds the employee's verification until the partner admin decides. The membership
-- card is created only on approval, so "card exists" keeps meaning "pass issued".
CREATE TABLE admin.membership_approvals (
  order_id text PRIMARY KEY REFERENCES admin.payment_orders(id),
  customer_name text NOT NULL,
  photo_path text NOT NULL,
  submitted_by text NOT NULL REFERENCES admin.users(id),
  submitted_at timestamptz(3) NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
  decided_by text REFERENCES admin.users(id),
  decided_at timestamptz(3),
  rejection_reason text
);
CREATE INDEX membership_approvals_status_submitted_at_idx ON admin.membership_approvals(status,submitted_at);

-- Employees' own working hours (admin.attendance_visits records customer visits).
CREATE TABLE admin.staff_attendance (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES admin.users(id),
  vendor_id text NOT NULL REFERENCES admin.vendors(id) ON DELETE CASCADE,
  checked_in_at timestamptz(3) NOT NULL DEFAULT now(),
  checked_out_at timestamptz(3),
  CHECK(checked_out_at IS NULL OR checked_out_at>=checked_in_at)
);
CREATE UNIQUE INDEX staff_attendance_one_open ON admin.staff_attendance(user_id) WHERE checked_out_at IS NULL;
CREATE INDEX staff_attendance_vendor_id_checked_in_at_idx ON admin.staff_attendance(vendor_id,checked_in_at);

REVOKE ALL ON admin.membership_approvals,admin.staff_attendance FROM PUBLIC,anon,authenticated;
