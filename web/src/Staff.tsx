import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, Copy, Plus, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { api, type Role } from "./api";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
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

/** SUPER_ADMIN is absent on purpose — `POST /users` returns 403 for it, since a
 *  platform operator is made from the host with `python -m app.bootstrap`. */
const ROLES: { value: Role; label: string; blurb: string }[] = [
  { value: "MARKER", label: "Marker", blurb: "Signs into the mobile app and marks attendance." },
  { value: "SITE_MANAGER", label: "Site manager", blurb: "Manages people and marks at their site." },
  { value: "TENANT_ADMIN", label: "Admin", blurb: "Full access, including staff and policy." },
  { value: "VIEWER", label: "Viewer", blurb: "Read-only access to reports." },
];

export function Staff() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const users = useQuery({ queryKey: ["users"], queryFn: api.users });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff"
        description="People who sign in. Give a marker an account so they can use the mobile app."
      >
        <Button onClick={() => setOpen(true)}>
          <Plus />
          Add staff
        </Button>
      </PageHeader>

      <ErrorBox error={users.error} />

      <Card title="Accounts">
        {users.isLoading && <TableSkeleton cols={4} />}
        {users.data?.length === 0 && (
          <Empty
            action={
              <Button onClick={() => setOpen(true)}>
                <Plus />
                Add your first staff account
              </Button>
            }
          >
            No staff accounts yet.
          </Empty>
        )}
        {!!users.data?.length && (
          <Table head={["Email", "Role", "Phone", "Status"]}>
            {users.data.map((u) => (
              <tr key={u.id}>
                <Td className="font-medium">
                  <span className="flex items-center gap-2">
                    {u.email}
                    {u.role === "MARKER" && (
                      <Smartphone className="size-3.5 text-muted-foreground" aria-label="Mobile app user" />
                    )}
                  </span>
                </Td>
                <Td className="text-muted-foreground">
                  {ROLES.find((r) => r.value === u.role)?.label ?? u.role}
                </Td>
                <Td className="text-muted-foreground">{u.phone ?? "—"}</Td>
                <Td>
                  <Badge value={u.is_active ? "ACTIVE" : "INACTIVE"} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <AddStaffDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={() => qc.invalidateQueries({ queryKey: ["users"] })}
      />
    </div>
  );
}

/** Password suggestion so an admin isn't tempted to reuse one across staff.
 *  crypto.getRandomValues, not Math.random — this is a real credential. */
function suggestPassword() {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(bytes, (n) => alphabet[n % alphabet.length]).join("");
}

const blank = { email: "", password: "", role: "MARKER" as Role, phone: "" };

function AddStaffDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState(blank);
  // Shown once after creation — the API never returns a password again.
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      api.createUser({
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        phone: form.phone.trim() || null,
      }),
    onSuccess: (user) => {
      toast.success(`${user.email} can now sign in`);
      setIssued({ email: form.email.trim(), password: form.password });
      setForm(blank);
      onCreated();
    },
  });

  const close = () => {
    setIssued(null);
    setCopied(false);
    save.reset();
    onOpenChange(false);
  };

  const blurb = ROLES.find((r) => r.value === form.role)?.blurb;
  const tooShort = form.password.length > 0 && form.password.length < 8;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        {issued ? (
          <>
            <DialogHeader>
              <DialogTitle>Account created</DialogTitle>
              <DialogDescription>
                Hand these over now — the password is not stored anywhere you can read
                it again.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">email</span>
                <span className="truncate">{issued.email}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">password</span>
                <span>{issued.password}</span>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={async () => {
                  await navigator.clipboard.writeText(
                    `${issued.email}\n${issued.password}`,
                  );
                  setCopied(true);
                }}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Add staff</DialogTitle>
              <DialogDescription>
                Creates a login for this tenant. Markers use it to sign into the mobile
                app.
              </DialogDescription>
            </DialogHeader>
            <form
              id="add-staff"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <Field label="Email">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="teacher@example.com"
                  autoComplete="off"
                  required
                  autoFocus
                />
              </Field>
              <Field label="Role" hint={blurb}>
                <Select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Password" hint="At least 8 characters.">
                <div className="flex gap-2">
                  <Input
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() => setForm({ ...form, password: suggestPassword() })}
                  >
                    Generate
                  </Button>
                </div>
              </Field>
              <Field label="Phone (optional)">
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              {tooShort && (
                <p className="text-xs text-destructive">Password must be at least 8 characters.</p>
              )}
              <ErrorBox error={save.error} />
            </form>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" form="add-staff" disabled={save.isPending || tooShort}>
                {save.isPending ? "Creating…" : "Create account"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
