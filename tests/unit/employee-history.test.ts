import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  query: vi.fn(),
  permission: vi.fn(),
  scope: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rbac", () => ({
  requirePermission: state.permission,
  resolveDataScope: state.scope,
  getAccessibleVendorIds: async () => null,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: state.query } }));
vi.mock("@/lib/imagekit", () => ({}));
vi.mock("@/lib/audit", () => ({}));
vi.mock("@/lib/profiles", () => ({}));
import { listEmployeeConfirmations } from "@/server/actions/membership-activation.actions";
beforeEach(() => {
  vi.clearAllMocks();
  state.permission.mockResolvedValue({ user: { id: "employee" } });
  state.scope.mockResolvedValue({ kind: "partner", partnerId: "tenant" });
  state.query.mockResolvedValue([]);
});
it("checks permission and tenant scope before reading only the current employee's last ten confirmations", async () => {
  await listEmployeeConfirmations();
  expect(state.permission).toHaveBeenCalledWith("payment.review");
  const [sql, ...values] = state.query.mock.calls[0];
  expect(sql.join("")).toContain("e.verified_by=");
  expect(sql.join("")).toContain("v.partner_id=");
  expect(sql.join("")).toContain("LIMIT 10");
  expect(values).toEqual(["employee", "tenant", "tenant", null, null, null, null]);
});
it("does not read any records when the account or partner is inactive", async () => {
  state.scope.mockRejectedValue(new Error("Active partner access required"));
  await expect(listEmployeeConfirmations()).rejects.toThrow("Active partner");
  expect(state.query).not.toHaveBeenCalled();
});
