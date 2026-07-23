import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Tenant } from "./api";
import { Badge, Button, Card, Empty, ErrorBox, Table, Td } from "./ui";
import { dateTimeIn, hoursMinutes, timeIn, todayIn } from "./time";

const REFRESH_MS = 15_000;

export function Live({ tenant }: { tenant: Tenant }) {
  const qc = useQueryClient();
  const tz = tenant.timezone;
  const today = todayIn(tz);

  const subjects = useQuery({ queryKey: ["subjects", ""], queryFn: () => api.subjects() });
  const sessions = useQuery({
    queryKey: ["sessions", today],
    queryFn: () => api.sessions({ date_from: today, date_to: today }),
    refetchInterval: REFRESH_MS,
  });
  const events = useQuery({
    queryKey: ["events", "recent"],
    queryFn: () => api.events({ limit: 25 }),
    refetchInterval: REFRESH_MS,
  });

  const nameOf = (id: string) =>
    subjects.data?.find((s) => s.id === id)?.display_name ?? id.slice(0, 8);

  const recompute = useMutation({
    mutationFn: () => api.recomputeSessions(today),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const counts = (sessions.data ?? []).reduce<Record<string, number>>((acc, s) => {
    acc[s.status] = (acc[s.status] ?? 0) + 1;
    return acc;
  }, {});
  const marked = sessions.data?.length ?? 0;
  const total = subjects.data?.length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          {today} · {tz} · {marked} of {total} subjects marked
        </p>
        <Button variant="ghost" onClick={() => recompute.mutate()} disabled={recompute.isPending}>
          {recompute.isPending ? "Recomputing…" : "Recompute sessions"}
        </Button>
      </div>
      <ErrorBox error={sessions.error ?? events.error ?? recompute.error} />

      <div className="flex flex-wrap gap-2">
        {["PRESENT", "LATE", "HALF_DAY", "OVERTIME", "ABSENT"].map((status) => (
          <div key={status} className="rounded border border-slate-200 bg-white px-3 py-2">
            <div className="text-xs text-slate-500">{status}</div>
            <div className="text-lg font-semibold tabular-nums">{counts[status] ?? 0}</div>
          </div>
        ))}
      </div>

      <Card title={`Today — ${today}`}>
        {sessions.data?.length === 0 && <Empty>Nobody marked yet today.</Empty>}
        {!!sessions.data?.length && (
          <Table head={["Subject", "First in", "Last out", "Total", "Status"]}>
            {sessions.data.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{nameOf(s.subject_id)}</Td>
                <Td className="tabular-nums">{timeIn(s.first_in, tz)}</Td>
                <Td className="tabular-nums">{timeIn(s.last_out, tz)}</Td>
                <Td className="tabular-nums">{hoursMinutes(s.total_minutes)}</Td>
                <Td>
                  <Badge value={s.status} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Recent events">
        {events.data?.length === 0 && <Empty>No events recorded.</Empty>}
        {!!events.data?.length && (
          <Table head={["Time", "Subject", "Direction", "Method", "Sync", "Override"]}>
            {events.data.map((e) => (
              <tr key={e.id}>
                <Td className="tabular-nums">{dateTimeIn(e.effective_time, tz)}</Td>
                <Td className="font-medium">{nameOf(e.subject_id)}</Td>
                <Td>{e.direction}</Td>
                <Td className="text-slate-500">{e.capture_method}</Td>
                <Td>
                  <Badge value={e.sync_state} />
                </Td>
                <Td className="text-slate-500">
                  {e.is_override ? (e.override_reason ?? "yes") : "—"}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
