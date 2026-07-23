import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, type Site, type Subject, type SubjectIn } from "./api";
import { parseCsv, toRecords } from "./csv";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Select, Table, Td } from "./ui";

const blank: SubjectIn = { display_name: "", site_id: "", external_ref: "", phone: "" };

/** Blank strings are what an untouched form field holds; the API wants null
 *  (and would reject "" for a uuid). */
const clean = (form: SubjectIn): SubjectIn =>
  Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, v === "" ? null : v]),
  ) as unknown as SubjectIn;

export function Subjects() {
  const qc = useQueryClient();
  const [siteFilter, setSiteFilter] = useState("");
  const [form, setForm] = useState<SubjectIn>(blank);
  const [editing, setEditing] = useState<Subject | null>(null);

  const sites = useQuery({ queryKey: ["sites"], queryFn: api.sites });
  const subjects = useQuery({
    queryKey: ["subjects", siteFilter],
    queryFn: () => api.subjects(siteFilter || undefined),
  });

  const save = useMutation({
    mutationFn: (body: SubjectIn) =>
      editing ? api.updateSubject(editing.id, clean(body)) : api.createSubject(clean(body)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subjects"] });
      setForm(blank);
      setEditing(null);
    },
  });

  const siteName = (id: string | null) =>
    sites.data?.find((s) => s.id === id)?.name ?? (id ? "—" : "All sites");

  return (
    <div className="space-y-4">
      <Card title={editing ? `Edit ${editing.display_name}` : "Add subject"}>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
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
            />
          </Field>
          <Field label="Site">
            <Select
              value={form.site_id ?? ""}
              onChange={(e) => setForm({ ...form, site_id: e.target.value })}
            >
              <option value="">— none —</option>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="External ref">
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
          <Field label="Valid from">
            <Input
              type="date"
              value={form.valid_from ?? ""}
              onChange={(e) => setForm({ ...form, valid_from: e.target.value })}
            />
          </Field>
          <Field label="Valid until">
            <Input
              type="date"
              value={form.valid_until ?? ""}
              onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
            />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" disabled={save.isPending}>
              {editing ? "Save" : "Add"}
            </Button>
            {editing && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setForm(blank);
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
        <div className="mt-3">
          <ErrorBox error={save.error} />
        </div>
      </Card>

      <BulkImport sites={sites.data ?? []} />

      <Card title="Subjects">
        <div className="mb-3 max-w-xs">
          <Field label="Filter by site">
            <Select value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)}>
              <option value="">All sites</option>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ErrorBox error={subjects.error} />
        {subjects.data?.length === 0 && <Empty>No subjects yet.</Empty>}
        {!!subjects.data?.length && (
          <Table head={["Name", "Site", "Ref", "Phone", "Valid until", "Status", ""]}>
            {subjects.data.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{s.display_name}</Td>
                <Td className="text-slate-500">{siteName(s.site_id)}</Td>
                <Td className="text-slate-500">{s.external_ref ?? "—"}</Td>
                <Td className="text-slate-500">{s.phone ?? "—"}</Td>
                <Td className="text-slate-500">{s.valid_until ?? "—"}</Td>
                <Td>
                  <Badge value={s.is_active ? "ACTIVE" : "INACTIVE"} />
                </Td>
                <Td>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(s);
                      setForm({
                        display_name: s.display_name,
                        site_id: s.site_id ?? "",
                        external_ref: s.external_ref ?? "",
                        phone: s.phone ?? "",
                        valid_from: s.valid_from ?? "",
                        valid_until: s.valid_until ?? "",
                      });
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    Edit
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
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
      qc.invalidateQueries({ queryKey: ["subjects"] });
    },
  });

  const failed = results?.filter((r) => r.error) ?? [];

  return (
    <Card title="Bulk import (CSV)">
      <p className="mb-2 text-xs text-slate-500">
        Columns: <code>display_name</code>, and optionally <code>site</code> (by name),{" "}
        <code>external_ref</code>, <code>phone</code>, <code>valid_from</code>,{" "}
        <code>valid_until</code>. Extra columns are ignored.
      </p>
      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
        className="text-sm"
      />
      {parseError && (
        <p className="mt-2 text-sm text-red-700">{parseError}</p>
      )}
      {!!rows.length && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-slate-600">
            {rows.length} row{rows.length === 1 ? "" : "s"} ready. First:{" "}
            <span className="font-medium">{rows[0].display_name || rows[0].name}</span>
          </p>
          <Button onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending ? "Importing…" : `Import ${rows.length}`}
          </Button>
        </div>
      )}
      {results && (
        <div className="mt-3 space-y-1 text-sm">
          <p className="text-slate-700">
            Created {results.length - failed.length} of {results.length}.
          </p>
          {failed.map((r, i) => (
            <p key={i} className="text-red-700">
              {r.name}: {r.error}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
