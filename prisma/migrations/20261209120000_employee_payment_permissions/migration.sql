-- Narrow employee accounts to booking review and payment confirmation.
INSERT INTO admin.permissions (id,key,description) VALUES
 ('employee_payment_review','payment.review','Review booking payments at authorized locations'),
 ('employee_payment_confirm','payment.confirm','Confirm offline payments and activate verified memberships')
ON CONFLICT (key) DO UPDATE SET description=EXCLUDED.description;

INSERT INTO admin.role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM admin.roles r CROSS JOIN admin.permissions p
WHERE r.name IN ('SUPER_ADMIN','ADMIN','VENDOR_MANAGER','PARTNER_ADMIN','PARTNER_EMPLOYEE')
 AND p.key IN ('payment.review','payment.confirm')
ON CONFLICT DO NOTHING;

DELETE FROM admin.role_permissions rp USING admin.roles r,admin.permissions p
WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.name='PARTNER_EMPLOYEE'
 AND p.key NOT IN ('payment.review','payment.confirm');
