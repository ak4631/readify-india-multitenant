"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { VendorSchedule } from "@/generated/prisma/client";
import { DAYS_OF_WEEK } from "@/lib/validations/vendor-schedule.schema";
import { usePermission } from "@/hooks/use-permission";
import { updateVendorSchedule as serverAction_updateVendorSchedule } from "@/server/actions/vendor-schedule.actions";
import { actionClient } from "@/lib/action-client";

const updateVendorSchedule = actionClient(serverAction_updateVendorSchedule);

function toHHMM(date: Date): string {
  return date.toISOString().slice(11, 16);
}

// Availability SQL and planFitsSchedule both read a 23:59 close as midnight.
const ALL_DAY = { isClosed: false, openTime: "00:00", closeTime: "23:59" };
const DEFAULT_HOURS = {
  isClosed: false,
  openTime: "09:00",
  closeTime: "18:00",
};

function isAllDay(day: typeof ALL_DAY) {
  return (
    !day.isClosed &&
    day.openTime === ALL_DAY.openTime &&
    day.closeTime === ALL_DAY.closeTime
  );
}

export function VendorScheduleEditor({
  vendorId,
  schedules,
  readOnly = false,
}: {
  vendorId: string;
  schedules: VendorSchedule[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const canEdit = usePermission("vendor.update") && !readOnly;

  const [days, setDays] = useState(() =>
    DAYS_OF_WEEK.map((dayOfWeek) => {
      const existing = schedules.find((s) => s.dayOfWeek === dayOfWeek);
      return {
        dayOfWeek,
        isClosed: existing?.isClosed ?? false,
        openTime: existing ? toHHMM(existing.openTime) : "09:00",
        closeTime: existing ? toHHMM(existing.closeTime) : "18:00",
      };
    }),
  );

  function updateDay(index: number, patch: Partial<(typeof days)[number]>) {
    setDays((prev) =>
      prev.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );
  }

  const openAllWeek = days.every(isAllDay);

  function handleSave() {
    startTransition(async () => {
      try {
        await updateVendorSchedule(vendorId, { days });
        toast.success(
          "Saved. Changes to approved listings must be submitted from Changes.",
        );
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Update failed");
      }
    });
  }

  return (
    <div className="max-w-2xl space-y-4">
      <Label className="flex items-center gap-2 font-medium">
        <Checkbox
          checked={openAllWeek}
          disabled={!canEdit}
          onCheckedChange={(checked) =>
            setDays((prev) =>
              prev.map((d) => ({
                ...d,
                ...(checked === true ? ALL_DAY : DEFAULT_HOURS),
              })),
            )
          }
        />
        Open 24/7
      </Label>
      <div className="space-y-2">
        {days.map((day, index) => (
          <div key={day.dayOfWeek} className="flex items-center gap-4">
            <span className="w-28 text-sm font-medium">
              {day.dayOfWeek[0] + day.dayOfWeek.slice(1).toLowerCase()}
            </span>
            <Input
              type="time"
              className="w-36"
              value={day.openTime}
              disabled={!canEdit || day.isClosed || isAllDay(day)}
              onChange={(e) => updateDay(index, { openTime: e.target.value })}
            />
            <span className="text-muted-foreground">to</span>
            <Input
              type="time"
              className="w-36"
              value={day.closeTime}
              disabled={!canEdit || day.isClosed || isAllDay(day)}
              onChange={(e) => updateDay(index, { closeTime: e.target.value })}
            />
            <Label className="flex items-center gap-2 font-normal">
              <Checkbox
                checked={isAllDay(day)}
                disabled={!canEdit}
                onCheckedChange={(checked) =>
                  updateDay(index, checked === true ? ALL_DAY : DEFAULT_HOURS)
                }
              />
              24 hours
            </Label>
            <Label className="flex items-center gap-2 font-normal">
              <Checkbox
                checked={day.isClosed}
                disabled={!canEdit}
                onCheckedChange={(checked) =>
                  updateDay(index, { isClosed: checked === true })
                }
              />
              Closed
            </Label>
          </div>
        ))}
      </div>
      {canEdit && (
        <Button onClick={handleSave} disabled={isPending} aria-busy={isPending}>
          {isPending ? "Saving..." : "Save Timings"}
        </Button>
      )}
    </div>
  );
}
