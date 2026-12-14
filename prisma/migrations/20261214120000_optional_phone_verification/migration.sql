-- Mobile OTP is deferred to February 2027, so a booking can be made with a
-- mobile number that has not been verified.
ALTER TABLE admin.booking_customer_snapshots
  ALTER COLUMN phone_verified_at DROP NOT NULL,
  ALTER COLUMN verification_method DROP NOT NULL;
