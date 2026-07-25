import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pencil, Plus, Search, Upload, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { api, type Site, type Subject, type SubjectIn } from "./api";
import { parseCsv, toRecords } from "./csv";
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

/** "People" on screen, `subjects` in the API and DB — the schema word is
 *  deliberately generic (gym member, student, worker) and reads badly in a UI.
 *  If a client wants "Students" or "Members", this is the string to change. */

const blank: SubjectIn = { display_name: "", site_id: "", external_ref: "", phone: "" };

/** Blank strings are what an untouched form field holds; the API wants null
 *  (and would reject "" for a uuid). */
const clean = (form: SubjectIn): SubjectIn =>
  Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, v === "" ? null : v]),
  ) as unknown as SubjectIn;

export function People() {
  const qc = useQueryClient();
  const [siteFilter, setSiteFilter] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Subject | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const sites = useQuery({ queryKey: ["sites"], queryFn: api.sites });
  const subjects = useQuery({
    queryKey: ["subjects", siteFilter],
    queryFn: () => api.subjects(siteFilter || undefined),
  });

  const setActive = useMutation({
    // display_name is required by SubjectIn, so it rides along unchanged.
    mutationFn: (s: Subject) =>
      api.updateSubject(s.id, { display_name: s.display_name, is_active: !s.is_active }),
    onSuccess: (s) => {
      toast.success(`${s.display_name} ${s.is_active ? "reactivated" : "deactivated"}`);
      qc.invalidateQueries({ queryKey: ["subjects"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update"),
  });

  const siteName = (id: string | null) =>
    sites.data?.find((s) => s.id === id)?.name ?? (id ? "—" : "No site");

  const needle = search.trim().toLowerCase();
  const rows = (subjects.data ?? []).filter(
    (s) =>
      !needle ||
      s.display_name.toLowerCase().includes(needle) ||
      (s.external_ref ?? "").toLowerCase().includes(needle) ||
      (s.phone ?? "").includes(needle),
  );

  const open = (subject: Subject | null) => {
    setEditing(subject);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="People"
        description="Everyone whose attendance is taken. These sync down to the mobile app."
      >
        <Button onClick={() => open(null)}>
          <Plus />
          Add person
        </Button>
      </PageHeader>

      <ErrorBox error={subjects.error} />

      <Card
        title={`${rows.length} ${rows.length === 1 ? "person" : "people"}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                className="w-44 pl-8"
                type="search"
              />
            </div>
            <Select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="w-40"
              aria-label="Filter by site"
            >
              <option value="">All sites</option>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
        }
      >
        {subjects.isLoading && <TableSkeleton cols={6} />}
        {subjects.data?.length === 0 && (
          <Empty
            action={
              <Button onClick={() => open(null)}>
                <Plus />
                Add your first person
              </Button>
            }
          >
            Nobody here yet. Add people, or import a CSV below.
          </Empty>
        )}
        {!!subjects.data?.length && rows.length === 0 && (
          <Empty>No match for “{search}”.</Empty>
        )}
        {rows.length > 0 && (
          <Table head={["Name", "Site", "Ref", "Phone", "Valid until", "Status", ""]}>
            {rows.map((s) => (
              <tr key={s.id} className={s.is_active ? undefined : "opacity-60"}>
                <Td className="font-medium">{s.display_name}</Td>
                <Td className="text-muted-foreground">{siteName(s.site_id)}</Td>
                <Td className="text-muted-foreground">{s.external_ref ?? "—"}</Td>
                <Td className="text-muted-foreground">{s.phone ?? "—"}</Td>
                <Td className="text-muted-foreground">{s.valid_until ?? "—"}</Td>
                <Td>
                  <Badge value={s.is_active ? "ACTIVE" : "INACTIVE"} />
                </Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    <Button variant="quiet" size="icon-sm" onClick={() => open(s)} aria-label="Edit">
                      <Pencil />
                    </Button>
                    <Button
                      variant="quiet"
                      size="icon-sm"
                      disabled={setActive.isPending}
                      onClick={() => setActive.mutate(s)}
                      aria-label={s.is_active ? "Deactivate" : "Reactivate"}
                      title={s.is_active ? "Deactivate" : "Reactivate"}
                    >
                      {s.is_active ? <UserX /> : <UserCheck />}
                    </Button>
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <BulkImport sites={sites.data ?? []} />

      <PersonDialog
        key={editing?.id ?? "new"}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        sites={sites.data ?? []}
        onSaved={() => {
          qc.invalidateQueries({ queryKey: ["subjects"] });
          setDialogOpen(false);
        }}
      />
    </div>
  );
}

function PersonDialog({
  open,
  onOpenChange,
  editing,
  sites,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: Subject | null;
  sites: Site[];
  onSaved: () => void;
}) {
  const [form, setForm] = useState<SubjectIn>(() =>
    editing
      ? {
          display_name: editing.display_name,
          site_id: editing.site_id ?? "",
          external_ref: editing.external_ref ?? "",
          phone: editing.phone ?? "",
          valid_from: editing.valid_from ?? "",
          valid_until: editing.valid_until ?? "",
        }
      : blank,
  );

  const save = useMutation({
    mutationFn: (body: SubjectIn) =>
      editing ? api.updateSubject(editing.id, clean(body)) : api.createSubject(clean(body)),
    onSuccess: (s) => {
      toast.success(editing ? `${s.display_name} updated` : `${s.display_name} added`);
      onSaved();
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.display_name}` : "Add person"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Changes appear on devices at their next roster refresh."
              : "They appear in the mobile app's roster after the next sign-in or sync."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="person-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(form);
          }}
        >
          <Field label="Display name">
            <Input
              value={form.display_name}
              onChange={(e) => setForm({ ...form, display_name: e.target.value })}
              required
              autoFocus
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Site">
              <Select
                value={form.site_id ?? ""}
                onChange={(e) => setForm({ ...form, site_id: e.target.value })}
              >
                <option value="">— none —</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="External ref" hint="Roll number, employee ID.">
              <Input
                value={form.external_ref ?? ""}
                onChange={(e) => setForm({ ...form, external_ref: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={form.phone ?? ""}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <div />
            <Field label="Valid from">
              <Input
                type="date"
                value={form.valid_from ?? ""}
                onChange={(e) => setForm({ ...form, valid_from: e.target.value })}
              />
            </Field>
            <Field label="Valid until" hint="Powers membership expiry.">
              <Input
                type="date"
                value={form.valid_until ?? ""}
                onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
              />
            </Field>
          </div>
          <ErrorBox error={save.error} />
        </form>
        <DialogFooter>
          <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="person-form" disabled={save.isPending}>
            {save.isPending ? "Saving…" : editing ? "Save changes" : "Add person"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ImportResult = { name: string; error: string | null };

/** POSTs one subject per row — the API has no bulk endpoint, so this is a
 *  loop, not a transaction. Rows are reported individually and a failure
 *  partway through leaves the earlier rows created; re-importing the same
 *  file is safe only for rows carrying an `external_ref`, which is unique
 *  per tenant and will 409 the second time. */
function BulkImport({ sites }: { sites: Site[] }) {
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const siteIdByName = new Map(sites.map((s) => [s.name.toLowerCase(), s.id]));

  async function readFile(file: File) {
    setResults(null);
    setParseError(null);
    const records = toRecords(parseCsv(await file.text()));
    if (!records.length) {
      setParseError("No data rows found.");
      setRows([]);
      return;
    }
    if (!("display_name" in records[0]) && !("name" in records[0])) {
      setParseError("CSV needs a `display_name` (or `name`) column.");
      setRows([]);
      return;
    }
    setRows(records);
  }

  const run = useMutation({
    mutationFn: async () => {
      const out: ImportResult[] = [];
      for (const row of rows) {
        const name = row.display_name || row.name;
        const site = row.site ? siteIdByName.get(row.site.toLowerCase()) : undefined;
        try {
          if (row.site && !site) throw new Error(`Unknown site "${row.site}"`);
          await api.createSubject({
            display_name: name,
            site_id: site ?? null,
            external_ref: row.external_ref || null,
            phone: row.phone || null,
            valid_from: row.valid_from || null,
            valid_until: row.valid_until || null,
          });
          out.push({ name, error: null });
        } catch (err) {
          out.push({ name, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return out;
    },
    onSuccess: (out) => {
      setResults(out);
      setRows([]);
      if (fileInput.current) fileInput.current.value = "";
      const failed = out.filter((r) => r.error).length;
      if (failed) toast.warning(`Imported ${out.length - failed} of ${out.length}`);
      else toast.success(`Imported ${out.length}`);
      qc.invalidateQueries({ queryKey: ["subjects"] });
    },
  });

  const failed = results?.filter((r) => r.error) ?? [];

  return (
    <Card
      title="Bulk import"
      description="CSV columns: display_name, and optionally site (by name), external_ref, phone, valid_from, valid_until. Extra columns are ignored."
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50">
          <Upload className="size-4" />
          Choose CSV
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
          />
        </label>
        {!!rows.length && (
          <>
            <p className="text-sm text-muted-foreground">
              {rows.length} row{rows.length === 1 ? "" : "s"} ready — first:{" "}
              <span className="font-medium text-foreground">
                {rows[0].display_name || rows[0].name}
              </span>
            </p>
            <Button onClick={() => run.mutate()} disabled={run.isPending}>
              {run.isPending ? "Importing…" : `Import ${rows.length}`}
            </Button>
          </>
        )}
      </div>
      {parseError && <p className="mt-3 text-sm text-destructive">{parseError}</p>}
      {results && (
        <div className="mt-3 space-y-1 text-sm">
          <p className="text-muted-foreground">
            Created {results.length - failed.length} of {results.length}.
          </p>
          {failed.map((r, i) => (
            <p key={i} className="text-destructive">
              {r.name}: {r.error}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
