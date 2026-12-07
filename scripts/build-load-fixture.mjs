import { Client } from "pg";
import { parse } from "dotenv";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const batch = "loadtest-v1";
function jsonLiteral(value) {
  const json = JSON.stringify(value);
  let tag = "$fixture$";
  while (json.includes(tag)) tag = tag.slice(0, -1) + "x$";
  return `${tag}${json}${tag}::jsonb`;
}

export function buildFixtureSql(source) {
  if (!source.vendors?.length) throw new Error("No source listings available");
  if (
    !source.vendors.some(
      (v) => v.category_slug === "library" && v.status === "PUBLISHED",
    )
  )
    throw new Error("A published library template is required");
  return `-- ${batch}: 100 Supabase-based test listings, 100 synthetic customers, 1000 synthetic bookings.
-- No source customer data, passwords, sessions or payment gateway identifiers.
BEGIN;
SET LOCAL standard_conforming_strings = on;
SELECT pg_advisory_xact_lock(hashtextextended('${batch}',0));
DO $load$
DECLARE
  src jsonb := ${jsonLiteral(source)};
  v jsonb; a jsonb; p jsonb; m jsonb; f jsonb;
  actor text; category text; vid text; pid text; fid text; sid text;
  eligible text[]; customer uuid; visit_day date; starts timestamptz; state admin."BookingStatus";
  i integer; j integer; existing integer; booking_id text;
BEGIN
  SELECT count(*) INTO existing FROM admin.vendors WHERE id LIKE '${batch}-vendor-%';
  IF existing > 0 THEN
    IF existing = 100 AND (SELECT count(*) FROM admin.bookings WHERE id LIKE '${batch}-booking-%') = 1000
      AND (SELECT count(*) FROM public.profiles WHERE id IN (SELECT md5('${batch}-customer-'||n)::uuid FROM generate_series(1,100) n)) = 100
      AND (SELECT count(*) FROM admin.payment_orders WHERE id LIKE '${batch}-payment-%') = 1000 THEN
      RAISE NOTICE 'Complete ${batch} batch already exists; nothing changed';
      RETURN;
    END IF;
    RAISE EXCEPTION 'Partial or conflicting ${batch} batch exists; inspect before continuing';
  END IF;
  SELECT u.id INTO actor FROM admin.users u JOIN admin.user_roles ur ON ur.user_id=u.id
    JOIN admin.roles r ON r.id=ur.role_id WHERE u.status='ACTIVE' AND r.name='SUPER_ADMIN' ORDER BY u.created_at LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'Seed an active SUPER_ADMIN first'; END IF;
  INSERT INTO admin.partners(id,name,email,status,approval_status,created_by,updated_at)
    VALUES('${batch}-partner','[LOAD TEST] Supabase sample organization','loadtest-v1@fixture.invalid','ACTIVE','APPROVED',actor,now());
  FOR i IN 1..100 LOOP
    v := src->'vendors'->((i-1) % jsonb_array_length(src->'vendors'));
    SELECT id INTO category FROM admin.vendor_categories WHERE slug=v->>'category_slug';
    IF category IS NULL THEN RAISE EXCEPTION 'Missing category %',v->>'category_slug'; END IF;
    vid := '${batch}-vendor-'||lpad(i::text,3,'0');
    INSERT INTO admin.vendors(id,name,slug,description,phone,email,category_id,partner_id,status,
      verification_status,created_by,approved_by,published_at,time_zone,capacity,updated_at)
    VALUES(vid,'[LOAD TEST '||lpad(i::text,3,'0')||'] '||(v->>'name'),vid,
      '[LOAD TEST ${batch}] '||coalesce(v->>'description',''),'0000000000',vid||'@fixture.invalid',category,
      '${batch}-partner',(v->>'status')::admin."VendorStatus",'VERIFIED',actor,actor,
      CASE WHEN v->>'status'='PUBLISHED' THEN now() END,coalesce(v->>'time_zone','Asia/Kolkata'),25,now());
    SELECT value INTO a FROM jsonb_array_elements(src->'addresses') WHERE value->>'vendor_id'=v->>'id' LIMIT 1;
    IF a IS NOT NULL THEN
      INSERT INTO admin.vendor_addresses(id,vendor_id,address_line_1,address_line_2,city,state,country,pincode,latitude,longitude,updated_at)
      VALUES(vid||'-address',vid,coalesce(a->>'address_line_1','Test address'),a->>'address_line_2',
        a->>'city',a->>'state',coalesce(a->>'country','India'),a->>'pincode',
        (a->>'latitude')::numeric,(a->>'longitude')::numeric,now());
    END IF;
    j := 0;
    FOR p IN SELECT value FROM jsonb_array_elements(src->'plans') WHERE value->>'vendor_id'=v->>'id' LOOP
      j := j+1;
      INSERT INTO admin.membership_plans(id,vendor_id,name,description,price,currency,duration_value,duration_unit,
        daily_hours,daily_start,is_flexible,status,updated_at)
      VALUES(vid||'-source-plan-'||j,vid,p->>'name',p->>'description',(p->>'price')::numeric,
        coalesce(p->>'currency','INR'),(p->>'duration_value')::integer,(p->>'duration_unit')::admin."DurationUnit",
        (p->>'daily_hours')::integer,p->>'daily_start',coalesce((p->>'is_flexible')::boolean,false),
        (p->>'status')::admin."PlanStatus",now());
    END LOOP;
    -- Consistent test plan and capacity for historical/future visit fixtures.
    INSERT INTO admin.membership_plans(id,vendor_id,name,price,duration_value,duration_unit,daily_hours,is_flexible,updated_at)
      VALUES(vid||'-test-plan',vid,'[LOAD TEST] One hour visit',100,1,'HOURS',1,false,now());
    INSERT INTO admin.vendor_schedules(id,vendor_id,day_of_week,open_time,close_time)
      SELECT vid||'-day-'||d,vid,d::admin."DayOfWeek",'06:00','22:00'
      FROM unnest(ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']) d;
    IF v->>'category_slug'='library' THEN
      -- The application's trigger materializes seats from the seat-type count.
      INSERT INTO admin.library_seat_types(id,vendor_id,name,total_count) VALUES(vid||'-seat-type',vid,'Standard',25);
    END IF;
    FOR f IN SELECT value FROM jsonb_array_elements(src->'facilities') WHERE value->>'vendor_id'=v->>'id' LOOP
      SELECT id INTO fid FROM admin.facilities WHERE name=f->>'name';
      IF fid IS NOT NULL THEN INSERT INTO admin.vendor_facilities(vendor_id,facility_id) VALUES(vid,fid) ON CONFLICT DO NOTHING; END IF;
    END LOOP;
    j := 0;
    FOR m IN SELECT value FROM jsonb_array_elements(src->'media') WHERE value->>'vendor_id'=v->>'id' LOOP
      j := j+1;
      INSERT INTO admin.vendor_media(id,vendor_id,media_url,media_type,is_primary,sort_order)
      VALUES(vid||'-media-'||j,vid,m->>'media_url',(m->>'media_type')::admin."MediaType",
        coalesce((m->>'is_primary')::boolean,false),coalesce((m->>'sort_order')::integer,0));
    END LOOP;
  END LOOP;
  SELECT array_agg(v.id ORDER BY v.id) INTO eligible FROM admin.vendors v JOIN admin.vendor_categories c ON c.id=v.category_id
    WHERE v.id LIKE '${batch}-vendor-%' AND v.status='PUBLISHED' AND c.slug='library' AND c.launch_enabled AND c.status='ACTIVE';
  IF coalesce(array_length(eligible,1),0)=0 THEN RAISE EXCEPTION 'No published, enabled library available for bookings'; END IF;
  FOR i IN 1..100 LOOP
    customer := md5('${batch}-customer-'||i)::uuid;
    INSERT INTO auth.users(id,email) VALUES(customer,'loadtest-v1-customer-'||i||'@fixture.invalid');
    INSERT INTO public.profiles(id,full_name) VALUES(customer,'Load Test Customer '||i);
  END LOOP;
  FOR i IN 1..1000 LOOP
    vid := eligible[1+((i-1)%array_length(eligible,1))];
    pid := vid||'-test-plan';
    SELECT id INTO sid FROM admin.library_seats WHERE vendor_id=vid AND is_active ORDER BY label LIMIT 1;
    IF sid IS NULL THEN RAISE EXCEPTION 'Seat materialization failed for %',vid; END IF;
    customer := md5('${batch}-customer-'||(1+((i-1)%100)))::uuid;
    visit_day := current_date - 30 + ((i-1)/array_length(eligible,1));
    starts := (visit_day+time '09:00') AT TIME ZONE 'Asia/Kolkata';
    state := CASE WHEN i%10=0 THEN 'CANCELLED' WHEN visit_day<current_date THEN 'COMPLETED' ELSE 'CONFIRMED' END;
    booking_id := '${batch}-booking-'||lpad(i::text,4,'0');
    INSERT INTO admin.bookings(id,user_id,vendor_id,plan_id,seat_id,start_at,end_at,duration_hours,
      booking_date,amount,status,booking_code,vendor_name,date_label,time_slot,time_label,seat_type,seat_label,created_at,updated_at)
    SELECT booking_id,customer::text,vid,pid,sid,starts,starts+interval '1 hour',1,visit_day,100,state,
      'LT1-'||lpad(i::text,4,'0'),name,visit_day::text,'09:00-10:00','09:00 AM - 10:00 AM',pid,'Standard',
      now()-make_interval(days => 1+(i%30)),now() FROM admin.vendors WHERE id=vid;
    INSERT INTO admin.payment_orders(id,user_id,vendor_id,target_type,target_id,amount_paise,status,
      idempotency_key,request_hash,starts_at,expires_at,captured_at,payment_method,updated_at)
    VALUES('${batch}-payment-'||i,customer::text,vid,'visit',booking_id,10000,
      CASE WHEN state='CANCELLED' THEN 'CANCELLED' ELSE 'CAPTURED' END,
      '${batch}-payment-'||i,'${batch}',starts,starts+interval '20 minutes',
      CASE WHEN state<>'CANCELLED' THEN now() END,'OFFLINE',now());
    INSERT INTO admin.booking_customer_snapshots(target_id,user_id,full_name,phone,education,purpose,requirements,phone_verified_at,verification_method)
      VALUES(booking_id,customer::text,'Load Test Customer '||(1+((i-1)%100)),'0000000000',
      'Test dataset','Load testing','[LOAD TEST ${batch}]',now(),'static');
  END LOOP;
END $load$;
COMMIT;
SELECT 'listings' AS kind,count(*) FROM admin.vendors WHERE id LIKE '${batch}-vendor-%'
UNION ALL SELECT 'bookings',count(*) FROM admin.bookings WHERE id LIKE '${batch}-booking-%'
UNION ALL SELECT 'customers',count(*) FROM auth.users WHERE email LIKE 'loadtest-v1-customer-%@fixture.invalid';
`;
}

export function buildCleanupSql() {
  return `-- Removes only the ${batch} fixture; unexpected dependencies abort the transaction.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('${batch}',0));
DELETE FROM admin.payment_events WHERE order_id IN (SELECT id FROM admin.payment_orders WHERE id LIKE '${batch}-payment-%');
DELETE FROM admin.payment_orders WHERE id LIKE '${batch}-payment-%';
DELETE FROM admin.booking_customer_snapshots WHERE target_id LIKE '${batch}-booking-%';
DELETE FROM admin.bookings WHERE id LIKE '${batch}-booking-%';
DELETE FROM admin.vendors WHERE id LIKE '${batch}-vendor-%';
DELETE FROM admin.partners WHERE id='${batch}-partner';
DELETE FROM public.profiles WHERE id IN (SELECT md5('${batch}-customer-'||n)::uuid FROM generate_series(1,100) n);
DELETE FROM auth.users WHERE id IN (SELECT md5('${batch}-customer-'||n)::uuid FROM generate_series(1,100) n);
COMMIT;
`;
}

async function main() {
  const envPath = process.argv[2];
  const out = process.argv[3] ?? ".local-data/loadtest-v1";
  if (!envPath)
    throw new Error(
      "Usage: node scripts/build-load-fixture.mjs <source.env> [output-directory]",
    );
  const env = parse(await readFile(envPath));
  const connectionString = env.DIRECT_URL || env.DATABASE_URL;
  if (!connectionString) throw new Error("Source database connection missing");
  const hostname = new URL(connectionString).hostname;
  if (!hostname.endsWith(".supabase.co") && !hostname.endsWith(".supabase.com"))
    throw new Error("Expected a Supabase source; no database was changed");
  const db = new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  let source;
  try {
    await db.connect();
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    source = {};
    const queries = {
      vendors: `SELECT v.id,v.name,v.description,v.status,v.time_zone,c.slug AS category_slug FROM admin.vendors v JOIN admin.vendor_categories c ON c.id=v.category_id ORDER BY v.id LIMIT 100`,
      addresses: `SELECT vendor_id,address_line_1,address_line_2,city,state,country,pincode,latitude,longitude FROM admin.vendor_addresses`,
      plans: `SELECT vendor_id,name,description,price,currency,duration_value,duration_unit,daily_hours,daily_start,is_flexible,status FROM admin.membership_plans`,
      facilities: `SELECT vf.vendor_id,f.name FROM admin.vendor_facilities vf JOIN admin.facilities f ON f.id=vf.facility_id`,
      media: `SELECT vendor_id,media_url,media_type,is_primary,sort_order FROM admin.vendor_media WHERE media_type='IMAGE' ORDER BY sort_order LIMIT 500`,
    };
    for (const [key, sql] of Object.entries(queries))
      source[key] = (await db.query(sql)).rows;
    await db.query("ROLLBACK");
  } finally {
    await db.end();
  }
  const sql = buildFixtureSql(source);
  await mkdir(out, { recursive: true, mode: 0o700 });
  await writeFile(path.join(out, "import.sql"), sql, { mode: 0o600 });
  await writeFile(path.join(out, "cleanup.sql"), buildCleanupSql(), {
    mode: 0o600,
  });
  console.log(
    JSON.stringify({
      sourceTemplates: source.vendors.length,
      listings: 100,
      bookings: 1000,
      syntheticCustomers: 100,
      output: out,
    }),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error("Fixture preparation failed:", error.code ?? error.message);
    process.exitCode = 1;
  });
