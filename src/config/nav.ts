import type { PermissionKey } from "@/config/permissions";
import {
  ScanLine,
  BarChart3,
  Bell,
  BellRing,
  Building2,
  ClipboardCheck,
  CreditCard,
  FolderTree,
  History,
  Star,
  Store,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  requiredPermission: PermissionKey;
  icon: LucideIcon;
  platformOnly?: boolean;
  ownerOnly?: boolean;
  superAdminOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    label: "Marketing",
    href: "/marketing",
    requiredPermission: "vendor.read",
    icon: Store,
    platformOnly: true,
    superAdminOnly: true,
  },
  {
    label: "Waitlist",
    href: "/waitlist",
    requiredPermission: "customer.read",
    icon: BellRing,
    platformOnly: true,
    superAdminOnly: true,
  },
  {
    label: "Approvals & Actions",
    href: "/approvals",
    requiredPermission: "vendor.read",
    icon: ClipboardCheck,
    platformOnly: true,
  },
  {
    label: "Bookings",
    href: "/bookings",
    requiredPermission: "vendor.read",
    icon: ClipboardCheck,
  },
  {
    label: "Plans & Subscriptions",
    href: "/plans",
    requiredPermission: "vendor.read",
    icon: CreditCard,
  },
  {
    label: "Service Management",
    href: "/service-management",
    requiredPermission: "vendor.read",
    icon: Store,
  },
  {
    label: "Payments & Revenue",
    href: "/payments",
    requiredPermission: "subscription.read",
    icon: CreditCard,
  },
  {
    label: "Team Members",
    href: "/team",
    requiredPermission: "partnerUser.read",
    icon: Users,
  },
  {
    label: "Pass Approvals",
    href: "/member-approvals",
    requiredPermission: "vendor.update",
    icon: ClipboardCheck,
    ownerOnly: true,
  },
  {
    label: "Control Panel",
    href: "/control-panel",
    requiredPermission: "vendor.read",
    icon: BarChart3,
    ownerOnly: true,
  },
  {
    label: "Settings",
    href: "/settings",
    requiredPermission: "vendor.read",
    icon: Building2,
  },
  {
    label: "Help & Support",
    href: "/support",
    requiredPermission: "vendor.read",
    icon: UserRound,
  },
  {
    label: "Notifications",
    href: "/notifications",
    requiredPermission: "vendor.read",
    icon: Bell,
  },
  {
    label: "Dashboard",
    href: "/dashboard",
    requiredPermission: "dashboard.read",
    icon: BarChart3,
  },
  {
    label: "Partners",
    href: "/partners",
    requiredPermission: "partner.read",
    icon: Building2,
    platformOnly: true,
  },
  {
    label: "Listings",
    href: "/vendors",
    requiredPermission: "vendor.read",
    icon: Store,
  },
  {
    label: "Listing Categories",
    href: "/vendor-categories",
    requiredPermission: "vendorCategory.read",
    icon: FolderTree,
    platformOnly: true,
  },
  {
    label: "Facilities",
    href: "/facilities",
    requiredPermission: "facility.read",
    icon: ClipboardCheck,
    platformOnly: true,
  },
  {
    label: "Reviews",
    href: "/reviews",
    requiredPermission: "review.read",
    icon: Star,
  },
  {
    label: "Users",
    href: "/users",
    requiredPermission: "user.read",
    icon: Users,
    platformOnly: true,
  },
  {
    label: "Customers",
    href: "/customers",
    requiredPermission: "customer.read",
    icon: UserRound,
  },
  {
    label: "Subscriptions",
    href: "/subscriptions",
    requiredPermission: "subscription.read",
    icon: CreditCard,
    platformOnly: true,
  },
  {
    label: "Audit Logs",
    href: "/audit-logs",
    requiredPermission: "auditLog.read",
    icon: History,
    platformOnly: true,
  },
];

const PARTNER_MODULE_ORDER = [
  "/dashboard",
  "/vendors",
  "/bookings",
  "/member-approvals",
  "/customers",
  "/plans",
  "/service-management",
  "/payments",
  "/reviews",
  "/team",
  "/notifications",
  "/control-panel",
  "/settings",
  "/support",
];

export function visibleNavigation(
  permissions: PermissionKey[],
  roles: string[],
) {
  if (roles.includes("PARTNER_EMPLOYEE")) {
    return permissions.includes("payment.review")
      ? [
          {
            label: "Scan & confirm",
            href: "/employee",
            requiredPermission: "payment.review" as const,
            icon: ScanLine,
          },
        ]
      : [];
  }
  const partner = roles.some((role) =>
    ["PARTNER_ADMIN", "PARTNER_EMPLOYEE"].includes(role),
  );
  const items = NAV_ITEMS.filter(
    (item) =>
      permissions.includes(item.requiredPermission) &&
      (!item.superAdminOnly || roles.includes("SUPER_ADMIN")) &&
      (!item.ownerOnly ||
        (roles.includes("PARTNER_ADMIN") &&
          !roles.includes("PARTNER_EMPLOYEE"))) &&
      !(partner && item.platformOnly),
  );
  if (!partner && roles.includes("SUPER_ADMIN")) {
    const order = [
      "/dashboard",
      "/partners",
      "/approvals",
      "/support",
      "/marketing",
      "/waitlist",
      "/users",
      "/vendor-categories",
      "/facilities",
      "/reviews",
      "/audit-logs",
      "/settings",
    ];
    return items
      .filter((item) => order.includes(item.href))
      .sort((a, b) => order.indexOf(a.href) - order.indexOf(b.href));
  }
  return partner
    ? items.sort(
        (a, b) =>
          PARTNER_MODULE_ORDER.indexOf(a.href) -
          PARTNER_MODULE_ORDER.indexOf(b.href),
      )
    : items;
}
