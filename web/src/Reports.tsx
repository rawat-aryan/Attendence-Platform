import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type Tenant } from "./api";
import { downloadCsv, downloadXlsx } from "./download";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Select, Table, Td } from "./ui";
import { hoursMinutes, timeIn, todayIn } from "./time";

const daysAgo = (tz: string, n: number) => {
  const d = new Date(`${todayIn(tz)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

const HEADER = [
  "Date",
  "Subject",
  "External ref",
  "Site",
  "First in",
  "Last out",
  "Total minutes",
  "Status",
];

export function Reports({ tenant }: { tenant: Tenant }) {
  const tz = tenant.timezone;
  const [from, setFrom] = useState(() => daysAgo(tz, 29));
  const [to, setTo] = useState(() => todayIn(tz));
  const [subjectId, setSubjectId] = useState("");
  const [busy, setBusy] = useState(false);

  const sites = useQuery({ queryKey: ["sites"], queryFn: api.sites });
  const subjects = useQuery({ queryKey: ["subjects", ""], queryFn: () => api.subjects() });
  const sessions = useQuery({
    queryKey: ["sessions", from, to, subjectId],
    queryFn: () =>
      api.sessions({ date_from: from, date_to: to, subject_id: subjectId || undefined }),
  });

  const subjectOf = (id: string) => subjects.data?.find((s) => s.id === id);
  const siteOf = (id: string | null) => sites.data?.find((s) => s.id === id)?.name ?? "";

  const rows: string[][] = [
    HEADER,
    ...(sessions.data ?? []).map((s) => {
      const subject = subjectOf(s.subject_id);
      return [
        s.date,
        subject?.display_name ?? s.subject_id,
        subject?.external_ref ?? "",
        siteOf(s.site_id),
        timeIn(s.first_in, tz),
        timeIn(s.last_out, tz),
        // Minutes, not hours — payroll arithmetic stays in integers (§8).
        String(s.total_minutes),
        s.status,
      ];
    }),
  ];

  const filename = `attendance_${from}_to_${to}`;
  const hasRows = rows.length > 1;

  async function exportXlsx() {
    setBusy(true);
    try {
      await downloadXlsx(rows, `${filename}.xlsx`);
    } finally {
      setBusy(false);
    }
  }

  const totalMinutes = (sessions.data ?? []).reduce((sum, s) => sum + s.total_minutes, 0);

  return (
    <div className="space-y-4">
      <Card title="Date-range report">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Subject">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">All subjects</option>
              {subjects.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.display_name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end gap-2">
            <Button variant="ghost" disabled={!hasRows} onClick={() => downloadCsv(rows, `${filename}.csv`)}>
              CSV
            </Button>
            <Button variant="ghost" disabled={!hasRows || busy} onClick={exportXlsx}>
              {busy ? "…" : "XLSX"}
            </Button>
          </div>
        </div>
      </Card>

      <ErrorBox error={sessions.error} />

      <Card
        title={`${sessions.data?.length ?? 0} session days · ${hoursMinutes(totalMinutes)} total`}
      >
        {sessions.isLoading && <Empty>Loading…</Empty>}
        {sessions.data?.length === 0 && <Empty>No sessions in this range.</Empty>}
        {hasRows && (
          <Table head={HEADER}>
            {rows.slice(1).map((row, i) => (
              <tr key={i}>
                <Td className="tabular-nums">{row[0]}</Td>
                <Td className="font-medium">{row[1]}</Td>
                <Td className="text-slate-500">{row[2] || "—"}</Td>
                <Td className="text-slate-500">{row[3] || "—"}</Td>
                <Td className="tabular-nums">{row[4]}</Td>
                <Td className="tabular-nums">{row[5]}</Td>
                <Td className="tabular-nums">{hoursMinutes(Number(row[6]))}</Td>
                <Td>
                  <Badge value={row[7]} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
