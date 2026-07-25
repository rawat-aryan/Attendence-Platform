import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Building2, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, type SiteIn } from "./api";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Table,
  TableSkeleton,
  Td,
} from "./ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** A site is a physical place — a branch, a floor, a gate. It carries its own
 *  timezone and the geofence Phase 4 will enforce, and every person and policy
 *  can be scoped to one. Until this page existed there was no way to make one
 *  outside of curl, so a fresh tenant had none. */
export function Sites() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const sites = useQuery({ queryKey: ["sites"], queryFn: api.sites });

  return (
    <div className="space-y-5">
      <PageHeader title="Sites" description="Places where attendance is taken.">
        <Button onClick={() => setOpen(true)}>
          <Plus />
          Add site
        </Button>
      </PageHeader>

      <ErrorBox error={sites.error} />

      <Card title="All sites">
        {sites.isLoading && <TableSkeleton cols={5} />}
        {sites.data?.length === 0 && (
          <Empty
            action={
              <Button onClick={() => setOpen(true)}>
                <Plus />
                Add your first site
              </Button>
            }
          >
            No sites yet. Add one so people and policies can be scoped to a place.
          </Empty>
        )}
        {!!sites.data?.length && (
          <Table head={["Name", "Timezone", "Geofence", "Radius", "Status"]}>
            {sites.data.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">
                  <span className="flex items-center gap-2">
                    <Building2 className="size-4 text-muted-foreground" />
                    {s.name}
                  </span>
                </Td>
                <Td className="text-muted-foreground">{s.timezone}</Td>
                <Td className="text-muted-foreground">
                  {s.geofence_lat != null && s.geofence_lng != null
                    ? `${s.geofence_lat.toFixed(5)}, ${s.geofence_lng.toFixed(5)}`
                    : "—"}
                </Td>
                <Td className="text-muted-foreground">
                  {s.geofence_radius_m != null ? `${s.geofence_radius_m} m` : "—"}
                </Td>
                <Td>
                  <Badge value={s.is_active ? "ACTIVE" : "INACTIVE"} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <AddSiteDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={() => {
          qc.invalidateQueries({ queryKey: ["sites"] });
          setOpen(false);
        }}
      />
    </div>
  );
}

const blank = { name: "", timezone: "Asia/Kolkata", lat: "", lng: "", radius: "" };

function AddSiteDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState(blank);

  const save = useMutation({
    mutationFn: () => {
      const body: SiteIn = {
        name: form.name.trim(),
        timezone: form.timezone.trim(),
        // Empty inputs mean "not set", not zero — a 0,0 geofence is a real
        // point in the Atlantic and would silently fail every check.
        geofence_lat: form.lat === "" ? null : Number(form.lat),
        geofence_lng: form.lng === "" ? null : Number(form.lng),
        geofence_radius_m: form.radius === "" ? null : Number(form.radius),
      };
      return api.createSite(body);
    },
    onSuccess: (site) => {
      toast.success(`Site “${site.name}” created`);
      setForm(blank);
      onCreated();
    },
  });

  // A half-set geofence would enforce nothing; require both or neither.
  const geoIncomplete = (form.lat === "") !== (form.lng === "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add site</DialogTitle>
          <DialogDescription>
            The geofence is optional — Phase 4 uses it to enforce where a mark can
            be taken.
          </DialogDescription>
        </DialogHeader>
        <form
          id="add-site"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Name">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Main branch"
              required
              autoFocus
            />
          </Field>
          <Field label="Timezone" hint="IANA name — attendance is displayed in this zone.">
            <Input
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              placeholder="Asia/Kolkata"
              required
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Latitude">
              <Input
                type="number"
                step="any"
                value={form.lat}
                onChange={(e) => setForm({ ...form, lat: e.target.value })}
              />
            </Field>
            <Field label="Longitude">
              <Input
                type="number"
                step="any"
                value={form.lng}
                onChange={(e) => setForm({ ...form, lng: e.target.value })}
              />
            </Field>
            <Field label="Radius (m)">
              <Input
                type="number"
                min="1"
                value={form.radius}
                onChange={(e) => setForm({ ...form, radius: e.target.value })}
              />
            </Field>
          </div>
          {geoIncomplete && (
            <p className="text-xs text-destructive">
              Set both latitude and longitude, or neither.
            </p>
          )}
          <ErrorBox error={save.error} />
        </form>
        <DialogFooter>
          <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="add-site" disabled={save.isPending || geoIncomplete}>
            {save.isPending ? "Creating…" : "Create site"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
