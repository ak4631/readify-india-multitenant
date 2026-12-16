import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { ListPagination } from "@/components/layout/list-pagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { parsePage } from "@/lib/pagination";
import { requireSuperAdmin } from "@/lib/rbac";
import { getServiceWaitlist } from "@/server/actions/service-interests.actions";

export default async function WaitlistPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string; q?: string; page?: string }>;
}) {
  await requireSuperAdmin();
  const params = await searchParams;
  const { services, areas, entries } = await getServiceWaitlist({
    service: params.service,
    q: params.q,
    page: parsePage(params.page),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Waitlist"
        description="People who tapped Notify Me for a service, from the app and the website."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {services.map((service) => (
          <Card key={service.slug}>
            <CardContent>
              <p className="text-sm text-muted-foreground">{service.name}</p>
              <p className="mt-1 text-3xl font-semibold">{service.count}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <form
        key={JSON.stringify(params)}
        action="/waitlist"
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/40 p-4"
      >
        <label className="min-w-0 flex-1 basis-56 space-y-1 text-sm font-medium">
          <span>Area, city or pincode</span>
          <Input name="q" defaultValue={params.q} />
        </label>
        <label className="min-w-0 flex-1 basis-44 space-y-1 text-sm font-medium">
          <span>Service</span>
          <select
            name="service"
            defaultValue={params.service ?? ""}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All services</option>
            {services.map((service) => (
              <option key={service.slug} value={service.slug}>
                {service.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Apply filters</Button>
        <Link
          href="/waitlist"
          className="inline-flex h-9 items-center text-sm text-primary underline"
        >
          Clear filters
        </Link>
      </form>

      <Card>
        <CardContent>
          <h2 className="mb-3 text-lg font-semibold">Top areas by demand</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Area</TableHead>
                <TableHead>Service</TableHead>
                <TableHead>People</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {areas.map((area) => (
                <TableRow key={`${area.service}:${area.location}`}>
                  <TableCell>{area.location || "Map pin only"}</TableCell>
                  <TableCell>{area.service}</TableCell>
                  <TableCell>{area.count}</TableCell>
                </TableRow>
              ))}
              {!areas.length && (
                <TableRow>
                  <TableCell colSpan={3}>No entries yet.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h2 className="mb-3 text-lg font-semibold">People</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Service</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap">
                    {entry.updatedAt.toLocaleDateString("en-IN", {
                      dateStyle: "medium",
                      timeZone: "Asia/Kolkata",
                    })}
                  </TableCell>
                  <TableCell>{entry.service}</TableCell>
                  <TableCell>{entry.name ?? "—"}</TableCell>
                  <TableCell>
                    {[entry.email, entry.phone].filter(Boolean).join(" · ") ||
                      "App account"}
                  </TableCell>
                  <TableCell>
                    {entry.location ||
                      (entry.latitude != null && entry.longitude != null
                        ? `${entry.latitude.toFixed(4)}, ${entry.longitude.toFixed(4)}`
                        : "—")}
                  </TableCell>
                  <TableCell>
                    {entry.source === "app" ? "App" : "Website"}
                  </TableCell>
                </TableRow>
              ))}
              {!entries.items.length && (
                <TableRow>
                  <TableCell colSpan={6}>No entries match.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <ListPagination
            page={entries}
            path="/waitlist"
            params={params}
            noun="people"
          />
        </CardContent>
      </Card>
    </div>
  );
}
