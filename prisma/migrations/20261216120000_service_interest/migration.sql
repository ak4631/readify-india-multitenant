-- "Notify Me" demand for services that have not launched in a customer's area.
-- contact_key (lower-cased email, else phone, else customer id) keeps one row
-- per person and service, so demand counts are counts of people.
CREATE TABLE admin.service_interests (
  id           text PRIMARY KEY,
  category_id  text NOT NULL REFERENCES admin.vendor_categories(id) ON DELETE CASCADE,
  contact_key  text NOT NULL,
  customer_id  uuid,
  name         text,
  email        text,
  phone        text,
  area         text,
  city         text,
  pincode      text,
  latitude     double precision,
  longitude    double precision,
  source       text NOT NULL CHECK (source IN ('app', 'website')),
  notified_at  timestamptz(3),
  created_at   timestamptz(3) NOT NULL DEFAULT now(),
  updated_at   timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (category_id, contact_key)
);
CREATE INDEX service_interests_demand_idx ON admin.service_interests (category_id, city, pincode);
REVOKE ALL ON admin.service_interests FROM anon, authenticated;
