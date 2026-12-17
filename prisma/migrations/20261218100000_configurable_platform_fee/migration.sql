-- Super-admin configurable customer booking fee. Defaults preserve the previous fixed Rs 6 fee.
ALTER TABLE admin.payment_settings
  ADD COLUMN platform_fee numeric(10,2) NOT NULL DEFAULT 6 CHECK(platform_fee >= 0 AND platform_fee <= 1000),
  ADD COLUMN platform_fee_enabled boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION "public"."create_customer_booking"(
  p_vendor_id text,
  p_plan_id text,
  p_booking_code text,
  p_booking_date text,
  p_date_label text,
  p_time_slot text,
  p_time_label text,
  p_seat_id text DEFAULT NULL,
  p_start_time text DEFAULT NULL
-- seat_number is the assigned seat's label ("Regular 5") for the customer to
-- find it in the library -- NULL for legacy (non-seat) vendors.
) RETURNS TABLE (id text, booking_code text, seat_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = admin, public
AS $$
DECLARE
  v_vendor_name text;
  v_tz text;
  v_vendor_capacity int;
  v_plan_name text;
  v_plan_price numeric;
  v_plan_unit text;
  v_plan_value int;
  v_plan_daily_hours int;
  v_id text := gen_random_uuid()::text;
  v_platform_fee numeric := 0;
  v_default_capacity CONSTANT int := 20;
  v_slot_date date;
  v_start_time time;
  v_end_time time;
  v_capacity int;
  v_locked_slot_id text;
  v_has_seats boolean;
  v_open timestamptz;
  v_close timestamptz;
  v_hours numeric;
  v_start timestamptz;
  v_end timestamptz;
  v_seat_id text;
  v_seat_label text;
BEGIN
  SELECT CASE WHEN ps.platform_fee_enabled THEN ps.platform_fee ELSE 0 END INTO v_platform_fee
    FROM admin.payment_settings ps WHERE ps.id = 'platform';
  v_platform_fee := COALESCE(v_platform_fee, 6);
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT v."name", v."time_zone", v."capacity" INTO v_vendor_name, v_tz, v_vendor_capacity
  FROM admin.vendors v
  WHERE v."id" = p_vendor_id AND v."status" = 'PUBLISHED';

  IF v_vendor_name IS NULL THEN
    RAISE EXCEPTION 'Listing not available for booking';
  END IF;

  SELECT p."name", p."price", p."duration_unit"::text, p."duration_value", p."daily_hours"
    INTO v_plan_name, v_plan_price, v_plan_unit, v_plan_value, v_plan_daily_hours
  FROM admin.membership_plans p
  WHERE p."id" = p_plan_id AND p."vendor_id" = p_vendor_id AND p."status" = 'ACTIVE';

  IF v_plan_name IS NULL THEN
    RAISE EXCEPTION 'Plan not available for this listing';
  END IF;

  v_slot_date := p_booking_date::date;

  SELECT EXISTS (SELECT 1 FROM admin.library_seats s WHERE s."vendor_id" = p_vendor_id AND s."is_active")
    INTO v_has_seats;

  IF v_has_seats THEN
    -- ---------------- seat + time path ----------------
    SELECT ow.open_at, ow.close_at INTO v_open, v_close
    FROM admin.vendor_open_window(p_vendor_id, v_slot_date) ow;
    IF v_open IS NULL THEN
      RAISE EXCEPTION 'This library is closed on the selected date';
    END IF;

    IF v_plan_unit = 'HOURS' THEN
      v_hours := v_plan_value;
    ELSIF v_plan_unit = 'DAYS' AND v_plan_value = 1 THEN
      v_hours := COALESCE(v_plan_daily_hours, extract(epoch FROM (v_close - v_open)) / 3600.0);
    ELSE
      RAISE EXCEPTION 'This plan is a subscription. Please subscribe instead of booking a single day.';
    END IF;

    IF p_start_time IS NULL THEN
      v_start := v_open;
    ELSE
      v_start := (v_slot_date + p_start_time::time) AT TIME ZONE v_tz;
      -- A time earlier than opening belongs to the next calendar day of an
      -- overnight window (e.g. open 22:00, book 02:00).
      IF v_start < v_open THEN v_start := v_start + interval '1 day'; END IF;
    END IF;
    v_end := v_start + make_interval(secs => (v_hours * 3600)::double precision);

    IF v_start < v_open OR v_end > v_close THEN
      RAISE EXCEPTION 'The selected time is outside the library''s opening hours';
    END IF;

    IF v_end <= now() THEN
      RAISE EXCEPTION 'The selected time has already passed';
    END IF;

    IF p_seat_id IS NULL THEN
      v_seat_id := admin.pick_seat(p_vendor_id, v_start, v_end, v_open, v_close);
      IF v_seat_id IS NULL THEN
        RAISE EXCEPTION 'No seats are available for that slot. Please choose another time.';
      END IF;
      -- The customer never picks a seat, but they do need to know which one
      -- they were assigned so they can find it in the library.
      SELECT s."label" INTO v_seat_label FROM admin.library_seats s WHERE s."id" = v_seat_id;
    ELSE
      -- Explicit seat (admin/tools): serialise writers, then check overlap.
      SELECT s."label" INTO v_seat_label
      FROM admin.library_seats s
      WHERE s."id" = p_seat_id AND s."vendor_id" = p_vendor_id AND s."is_active"
      FOR UPDATE;
      IF v_seat_label IS NULL THEN
        RAISE EXCEPTION 'Seat not available';
      END IF;
      IF EXISTS (SELECT 1 FROM admin.seat_busy_intervals(p_seat_id, v_start, v_end)) THEN
        RAISE EXCEPTION 'This seat is already booked for the selected time. Please choose another seat or time.';
      END IF;
      v_seat_id := p_seat_id;
    END IF;

    INSERT INTO admin.bookings (
      "id", "user_id", "vendor_id", "plan_id", "slot_id", "seat_id", "start_at", "end_at", "duration_hours",
      "booking_date", "amount", "status",
      "booking_code", "vendor_name", "date_label", "time_slot", "time_label", "seat_type", "seat_label",
      "updated_at"
    ) VALUES (
      v_id, auth.uid()::text, p_vendor_id, p_plan_id, NULL, v_seat_id, v_start, v_end, v_hours,
      p_booking_date::timestamp, v_plan_price + v_platform_fee, 'PENDING',
      p_booking_code, v_vendor_name, p_date_label, 'custom',
      to_char(v_start AT TIME ZONE v_tz, 'HH24:MI') || ' - ' || to_char(v_end AT TIME ZONE v_tz, 'HH24:MI'),
      p_plan_id, v_plan_name,
      now()
    );

    RETURN QUERY SELECT v_id, p_booking_code, v_seat_label;
    RETURN;
  END IF;

  -- ---------------- legacy bucket path (vendors without seats) ----------------
  CASE p_time_slot
    WHEN 'morning'   THEN v_start_time := TIME '06:00'; v_end_time := TIME '12:00';
    WHEN 'afternoon' THEN v_start_time := TIME '12:00'; v_end_time := TIME '17:00';
    WHEN 'evening'   THEN v_start_time := TIME '17:00'; v_end_time := TIME '22:00';
    WHEN 'night'     THEN v_start_time := TIME '22:00'; v_end_time := TIME '06:00';
    ELSE RAISE EXCEPTION 'Unknown time slot: %', p_time_slot;
  END CASE;

  -- Owner-set vendor.capacity (gym/co-working-space/exam-hub) wins over the seat-type
  -- sum (library vendors always take the seat path above, never reach here) and
  -- over the hardcoded default.
  SELECT COALESCE(v_vendor_capacity, SUM(lst."total_count"), v_default_capacity) INTO v_capacity
  FROM admin.library_seat_types lst
  WHERE lst."vendor_id" = p_vendor_id;

  INSERT INTO admin.booking_slots
    ("id", "vendor_id", "slot_date", "start_time", "end_time", "capacity", "available_capacity", "status")
  VALUES
    (gen_random_uuid()::text, p_vendor_id, v_slot_date, v_start_time, v_end_time, v_capacity, v_capacity, 'ACTIVE')
  ON CONFLICT ("vendor_id", "slot_date", "start_time", "end_time") DO NOTHING;

  UPDATE admin.booking_slots AS bs
  SET "available_capacity" = bs."available_capacity" - 1
  WHERE bs."vendor_id" = p_vendor_id
    AND bs."slot_date" = v_slot_date
    AND bs."start_time" = v_start_time
    AND bs."end_time" = v_end_time
    AND bs."available_capacity" > 0
    AND bs."status" = 'ACTIVE'
  RETURNING bs."id" INTO v_locked_slot_id;

  IF v_locked_slot_id IS NULL THEN
    RAISE EXCEPTION 'This time slot is fully booked. Please choose another slot.';
  END IF;

  INSERT INTO admin.bookings (
    "id", "user_id", "vendor_id", "plan_id", "slot_id", "booking_date", "amount", "status",
    "booking_code", "vendor_name", "date_label", "time_slot", "time_label", "seat_type", "seat_label",
    "updated_at"
  ) VALUES (
    v_id, auth.uid()::text, p_vendor_id, p_plan_id, v_locked_slot_id, p_booking_date::timestamp, v_plan_price + v_platform_fee, 'PENDING',
    p_booking_code, v_vendor_name, p_date_label, p_time_slot, p_time_label, p_plan_id, v_plan_name,
    now()
  );

  RETURN QUERY SELECT v_id, p_booking_code, NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION "public"."create_customer_booking" TO authenticated;
