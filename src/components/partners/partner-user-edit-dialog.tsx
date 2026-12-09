"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { User } from "@/generated/prisma/client";
import {
  partnerUserUpdateSchema,
  type PartnerUserUpdateInput,
} from "@/lib/validations/partner.schema";
import { updatePartnerUser as serverAction_updatePartnerUser } from "@/server/actions/partners.actions";
import { actionClient } from "@/lib/action-client";
import { setPartnerEmployeeOutlets as serverAction_setPartnerEmployeeOutlets } from "@/server/actions/partners.actions";

const updatePartnerUser = actionClient(serverAction_updatePartnerUser);
const setPartnerEmployeeOutlets = actionClient(serverAction_setPartnerEmployeeOutlets);

type Outlet = { id: string; name: string; categoryName: string; location: string };

export function PartnerUserEditDialog({
  user,
  outlets = [],
  assignedOutletIds = [],
  isEmployee = false,
}: {
  user: Pick<User, "id" | "name" | "email">;
  outlets?: Outlet[];
  assignedOutletIds?: string[];
  isEmployee?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [selectedOutlets, setSelectedOutlets] = useState(assignedOutletIds);
  const form = useForm<PartnerUserUpdateInput>({
    resolver: zodResolver(partnerUserUpdateSchema),
    defaultValues: { userId: user.id, name: user.name, email: user.email },
  });
  async function onSubmit(values: PartnerUserUpdateInput) {
    setPending(true);
    try {
      await updatePartnerUser(values);
      if (isEmployee && outlets.length)
        await setPartnerEmployeeOutlets({ userId: user.id, vendorIds: selectedOutlets });
      toast.success("Team member updated");
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not update account",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button size="sm" variant="ghost">
            Edit
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit team member</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {isEmployee && outlets.length ? (
              <div className="space-y-2">
                <FormLabel>Outlet access</FormLabel>
                <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                  {outlets.map(outlet => (
                    <label key={outlet.id} className="flex cursor-pointer items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedOutlets.includes(outlet.id)}
                        onChange={event =>
                          setSelectedOutlets(current =>
                            event.target.checked
                              ? [...current, outlet.id]
                              : current.filter(id => id !== outlet.id),
                          )
                        }
                      />
                      <span>
                        <span className="block font-medium">{outlet.name}</span>
                        <span className="text-muted-foreground">{outlet.categoryName}{outlet.location ? ` · ${outlet.location}` : ""}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input type="email" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={pending} aria-busy={pending}>
                {pending ? "Saving..." : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
