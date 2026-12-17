-- Online checkout (flex, subscription, extension) uses the super-admin booking fee instead of a fixed Rs 6.
CREATE OR REPLACE FUNCTION admin.reserve_purchase(p_kind text, p_vendor_id text, p_plan_id text, p_date date, p_start time, p_days integer, p_hours integer)
RETURNS TABLE (target_id text, amount_paise integer, starts_at timestamptz, seat_number text, booking_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, admin AS $$
DECLARE fee numeric; v admin.vendors; plan admin.membership_plans; sid text; tz text; until_day date; daily time;
  hours integer; day date; opening timestamptz; closing timestamptz; start_ts timestamptz;
  ref text := gen_random_uuid()::text; code text := 'VR-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  cost numeric; legacy record; customer text;
BEGIN
  SELECT CASE WHEN ps.platform_fee_enabled THEN ps.platform_fee ELSE 0 END INTO fee FROM admin.payment_settings ps WHERE ps.id='platform';
  fee := COALESCE(fee, 6);
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v FROM admin.vendors WHERE id = p_vendor_id AND status = 'PUBLISHED' FOR SHARE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Listing not available'; END IF;
  SELECT * INTO plan FROM admin.membership_plans WHERE id = p_plan_id AND vendor_id = p_vendor_id AND status = 'ACTIVE' FOR SHARE;
  IF plan.id IS NULL THEN RAISE EXCEPTION 'Plan not available'; END IF;
  tz := v.time_zone;
  IF p_date IS NULL OR p_date < (now() AT TIME ZONE tz)::date THEN RAISE EXCEPTION 'Choose today or a future date'; END IF;
  IF p_kind = 'visit' THEN
    IF plan.is_flexible OR plan.duration_unit NOT IN ('HOURS','DAYS') OR (plan.duration_unit = 'DAYS' AND plan.duration_value <> 1) THEN RAISE EXCEPTION 'Choose a single-visit plan'; END IF;
    SELECT * INTO legacy FROM admin.reserve_single_visit(p_vendor_id,p_plan_id,code,p_date::text,p_date::text,'custom',p_start::text,NULL,p_start::text);
    RETURN QUERY SELECT legacy.id, (b.amount * 100)::integer, b.start_at, legacy.seat_number, code FROM admin.bookings b WHERE b.id = legacy.id;
    RETURN;
  END IF;
  IF p_kind = 'flex' THEN
    IF NOT plan.is_flexible OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 14 OR p_start IS NULL THEN RAISE EXCEPTION 'Flex requires a flexible plan, time and 1-14 days'; END IF;
    daily := p_start; hours := coalesce(p_hours, plan.daily_hours); until_day := p_date + p_days;
    IF hours IS NULL OR (p_hours IS NOT NULL AND hours NOT IN (4,6,8,12,16,18,24)) THEN RAISE EXCEPTION 'Choose 4, 6, 8, 12, 16, 18 or 24 daily hours'; END IF;
    cost := plan.price * hours * p_days + fee;
  ELSIF p_kind = 'subscription' THEN
    IF plan.is_flexible OR NOT ((plan.duration_unit = 'MONTHS' AND plan.duration_value IN (1,3)) OR (plan.duration_unit = 'YEARS' AND plan.duration_value = 1)) THEN RAISE EXCEPTION 'Choose a monthly, quarterly or yearly subscription'; END IF;
    IF plan.daily_start IS NULL OR plan.daily_hours IS NULL THEN RAISE EXCEPTION 'The owner must configure this plan''s daily access window'; END IF;
    daily := plan.daily_start::time; hours := plan.daily_hours;
    until_day := (p_date + make_interval(months => CASE WHEN plan.duration_unit = 'YEARS' THEN 12 ELSE plan.duration_value END))::date;
    cost := plan.price + fee;
    UPDATE admin.subscriptions SET status='EXPIRED',updated_at=now() WHERE vendor_id=p_vendor_id AND user_id=auth.uid()::text AND status='ACTIVE' AND end_date::date <= (now() AT TIME ZONE tz)::date;
    IF EXISTS (SELECT 1 FROM admin.subscriptions s WHERE s.vendor_id = p_vendor_id AND s.user_id = auth.uid()::text AND s.status IN ('PENDING','ACTIVE')) THEN RAISE EXCEPTION 'You already have a subscription or pending checkout at this library'; END IF;
  ELSE RAISE EXCEPTION 'Unsupported purchase type'; END IF;
  -- Flex spans cover consecutive calendar days; closed days are rejected rather
  -- than silently charging for unusable days. Subscription access skips closures.
  FOR day IN SELECT generate_series(p_date, until_day - 1, interval '1 day')::date LOOP
    SELECT ow.open_at, ow.close_at INTO opening, closing FROM admin.vendor_open_window(p_vendor_id, day) ow;
    IF opening IS NULL THEN
      IF p_kind = 'flex' THEN RAISE EXCEPTION 'This Flex span includes a closed day'; ELSE CONTINUE; END IF;
    END IF;
    start_ts := (day + daily) AT TIME ZONE tz;
    IF start_ts < opening THEN start_ts := start_ts + interval '1 day'; END IF;
    IF start_ts + make_interval(hours => hours) > closing THEN RAISE EXCEPTION 'The daily window is outside opening hours'; END IF;
  END LOOP;
  start_ts := (p_date + daily) AT TIME ZONE tz;
  SELECT ow.open_at INTO opening FROM admin.vendor_open_window(p_vendor_id, p_date) ow;
  IF opening IS NULL THEN RAISE EXCEPTION 'Choose a start date when this library is open'; END IF;
  IF opening IS NOT NULL AND start_ts < opening THEN start_ts := start_ts + interval '1 day'; END IF;
  IF start_ts <= now() THEN RAISE EXCEPTION 'This access window has already started; choose a future date'; END IF;
  sid := admin.pick_seat_for_span(p_vendor_id,p_date,until_day,daily,hours,tz);
  IF sid IS NULL THEN RAISE EXCEPTION 'No seat is free for the whole selected span'; END IF;
  IF p_kind = 'flex' THEN
    INSERT INTO admin.flex_bookings(id,user_id,vendor_id,plan_id,seat_id,start_date,days,slot_start,slot_hours,amount,booking_code,updated_at)
    VALUES(ref,auth.uid()::text,p_vendor_id,p_plan_id,sid,p_date,p_days,daily,hours,cost,code,now());
  ELSE
    SELECT coalesce(full_name,'Reader') INTO customer FROM public.profiles WHERE id = auth.uid();
    INSERT INTO admin.subscriptions(id,user_id,vendor_id,plan_id,seat_id,start_date,end_date,status,amount_paid,customer_name,vendor_name,plan_name,slot_start_time,slot_hours,updated_at)
    VALUES(ref,auth.uid()::text,p_vendor_id,p_plan_id,sid,p_date,until_day,'PENDING',cost,coalesce(customer,'Reader'),v.name,plan.name,daily,hours,now());
  END IF;
  RETURN QUERY SELECT ref,(cost * 100)::integer,start_ts,s.label,CASE WHEN p_kind = 'flex' THEN code ELSE NULL::text END FROM admin.library_seats s WHERE s.id = sid;
END $$;

CREATE OR REPLACE FUNCTION admin.reserve_extension(p_target_id text,p_plan_id text,p_hours integer)
RETURNS TABLE(target_id text,amount_paise integer,starts_at timestamptz,seat_number text,booking_code text,vendor_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,admin AS $$
DECLARE fee numeric;original admin.payment_orders;plan admin.membership_plans;seat text;tz text;beginning timestamptz;ending timestamptz;service_day date;
  ref text:=gen_random_uuid()::text;code text:='VR-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
BEGIN
  SELECT CASE WHEN ps.platform_fee_enabled THEN ps.platform_fee ELSE 0 END INTO fee FROM admin.payment_settings ps WHERE ps.id='platform';
  fee := COALESCE(fee, 6);
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 24 THEN RAISE EXCEPTION 'Choose 1-24 extra hours'; END IF;
  SELECT o.* INTO original FROM admin.payment_orders o WHERE o.target_id=p_target_id AND o.user_id=auth.uid()::text AND o.status='CAPTURED' FOR UPDATE;
  IF original.id IS NULL THEN RAISE EXCEPTION 'A paid current reservation is required'; END IF;
  SELECT p.* INTO plan FROM admin.membership_plans p WHERE p.id=p_plan_id AND p.vendor_id=original.vendor_id AND p.is_flexible AND p.status='ACTIVE' FOR SHARE;
  IF plan.id IS NULL THEN RAISE EXCEPTION 'Choose an active hourly Flex rate'; END IF;
  SELECT r.seat_id,upper(r."window"),v.time_zone INTO seat,beginning,tz
  FROM admin.seat_reservations r JOIN admin.library_seats s ON s.id=r.seat_id JOIN admin.vendors v ON v.id=s.vendor_id
  JOIN public.published_listings pub ON pub.id=v.id
  WHERE r.source_id=p_target_id AND r."window" @> now() LIMIT 1;
  IF seat IS NULL THEN RAISE EXCEPTION 'Only a currently running stay can be extended'; END IF;
  PERFORM 1 FROM admin.library_seats WHERE id=seat AND is_active FOR UPDATE;
  ending:=beginning+make_interval(hours=>p_hours);
  SELECT d::date INTO service_day FROM generate_series(((beginning AT TIME ZONE tz)::date-1)::timestamp,((beginning AT TIME ZONE tz)::date)::timestamp,interval '1 day') d
  CROSS JOIN LATERAL admin.vendor_open_window(original.vendor_id,d::date) ow
  WHERE ow.open_at<=beginning AND ow.close_at>=ending LIMIT 1;
  IF service_day IS NULL THEN RAISE EXCEPTION 'The extra hours extend beyond opening hours'; END IF;
  IF EXISTS(SELECT 1 FROM admin.seat_reservations r WHERE r.seat_id=seat AND r."window" && tstzrange(beginning,ending,'[)')) THEN RAISE EXCEPTION 'This seat is reserved after your current window'; END IF;
  INSERT INTO admin.flex_bookings(id,user_id,vendor_id,plan_id,parent_id,seat_id,start_date,days,slot_start,slot_hours,amount,booking_code,updated_at)
  VALUES(ref,auth.uid()::text,original.vendor_id,p_plan_id,p_target_id,seat,service_day,1,(beginning AT TIME ZONE tz)::time,p_hours,plan.price*p_hours+fee,code,now());
  RETURN QUERY SELECT ref,((plan.price*p_hours+fee)*100)::integer,beginning,s.label,code,original.vendor_id FROM admin.library_seats s WHERE s.id=seat;
END $$;
