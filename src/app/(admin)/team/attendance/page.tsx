import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/rbac";
import { listStaffAttendance } from "@/server/actions/staff-attendance.actions";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function duration(from: Date, to: Date) {
  const minutes = Math.floor((to.getTime() - from.getTime()) / 60000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; vendorId?: string }>;
}) {
  const session = await getCurrentSession();
  if (
    !session?.user?.roles.includes("PARTNER_ADMIN") ||
    session.user.roles.includes("PARTNER_EMPLOYEE")
  )
    redirect("/403");
  const params = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "")
    ? params.date!
    : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const { outlets, records } = await listStaffAttendance({
    date,
    vendorId: params.vendorId || undefined,
  });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff Attendance"
        description="Employee check-in and check-out times, by the date the shift started."
      />
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          Date
          <input
            type="date"
            name="date"
            defaultValue={date}
            className="h-9 rounded-md border bg-background px-2"
          />
        </label>
        <label className="flex flex-col gap-1">
          Outlet
          <select
            name="vendorId"
            defaultValue={params.vendorId ?? ""}
            className="h-9 rounded-md border bg-background px-2"
          >
            <option value="">All outlets</option>
            {outlets.map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outlet.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Show</Button>
      </form>
      <Card>
        <CardContent>
          {records.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No check-ins on this date.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Outlet</TableHead>
                  <TableHead>Check in</TableHead>
                  <TableHead>Check out</TableHead>
                  <TableHead>Worked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.map((record) => {
                  const time = (value: Date) =>
                    value.toLocaleTimeString("en-IN", {
                      timeZone: record.timeZone,
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                  return (
                    <TableRow key={record.id}>
                      <TableCell>{record.employeeName}</TableCell>
                      <TableCell>{record.vendorName}</TableCell>
                      <TableCell>{time(record.checkedInAt)}</TableCell>
                      <TableCell>
                        {record.checkedOutAt
                          ? time(record.checkedOutAt)
                          : "Not checked out"}
                      </TableCell>
                      <TableCell>
                        {record.checkedOutAt
                          ? duration(record.checkedInAt, record.checkedOutAt)
                          : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
