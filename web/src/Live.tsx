import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  CircleSlash,
  Contrast,
  RefreshCw,
  Timer,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { api, type Tenant } from "./api";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  PageHeader,
  Table,
  TableSkeleton,
  Td,
} from "./ui";
import { Progress } from "@/components/ui/progress";
import { agoFrom, dateTimeIn, hoursMinutes, timeIn, todayIn } from "./time";
import { cn } from "@/lib/utils";

const REFRESH_MS = 15_000;

/** The five session statuses, in the order a reader scans them: good news
 *  first, exceptions after. Colour comes from the same map as the badges. */
const STATS = [
  { key: "PRESENT", label: "Present", icon: UserCheck, tint: "text-emerald-600 dark:text-emerald-400" },
  { key: "LATE", label: "Late", icon: AlarmClock, tint: "text-amber-600 dark:text-amber-400" },
  { key: "HALF_DAY", label: "Half day", icon: Contrast, tint: "text-orange-600 dark:text-orange-400" },
  { key: "OVERTIME", label: "Overtime", icon: Timer, tint: "text-sky-600 dark:text-sky-400" },
  { key: "ABSENT", label: "Absent", icon: CircleSlash, tint: "text-red-600 dark:text-red-400" },
] as const;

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
    onSuccess: (rows) => {
      toast.success(`Recomputed ${rows.length} session${rows.length === 1 ? "" : "s"}`);
      qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });

  const counts = (sessions.data ?? []).reduce<Record<string, number>>((acc, s) => {
    acc[s.status] = (acc[s.status] ?? 0) + 1;
    return acc;
  }, {});
  const marked = sessions.data?.length ?? 0;
  const total = subjects.data?.length ?? 0;
  const pct = total ? Math.round((marked / total) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Live" description={`${today} · ${tz}`}>
        <Button
          variant="ghost"
          onClick={() => recompute.mutate()}
          disabled={recompute.isPending}
        >
          <RefreshCw className={cn(recompute.isPending && "animate-spin")} />
          {recompute.isPending ? "Recomputing…" : "Recompute sessions"}
        </Button>
      </PageHeader>

      <ErrorBox error={sessions.error ?? events.error ?? recompute.error} />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-2xl font-semibold">
              {marked}
              <span className="text-base font-normal text-muted-foreground"> of {total}</span>
            </div>
            <p className="text-sm text-muted-foreground">marked today</p>
          </div>
          <span className="text-sm font-medium text-muted-foreground">{pct}%</span>
        </div>
        <Progress value={pct} className="mt-3" />
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {STATS.map(({ key, label, icon: Icon, tint }) => (
          <div key={key} className="rounded-xl border bg-card p-3.5 shadow-xs">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className={cn("size-3.5", tint)} />
              {label}
            </div>
            <div className="mt-1 text-2xl font-semibold">{counts[key] ?? 0}</div>
          </div>
        ))}
      </div>

      <Card title={`Today — ${today}`}>
        {sessions.isLoading && <TableSkeleton cols={5} />}
        {sessions.data?.length === 0 && (
          <Empty>Nobody marked yet today. Marks arrive from the mobile app.</Empty>
        )}
        {!!sessions.data?.length && (
          <Table head={["Person", "First in", "Last out", "Total", "Status"]}>
            {sessions.data.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{nameOf(s.subject_id)}</Td>
                <Td>{timeIn(s.first_in, tz)}</Td>
                <Td>{timeIn(s.last_out, tz)}</Td>
                <Td>{hoursMinutes(s.total_minutes)}</Td>
                <Td>
                  <Badge value={s.status} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Recent events" description="Newest first, refreshed every 15 seconds.">
        {events.isLoading && <TableSkeleton cols={6} />}
        {events.data?.length === 0 && <Empty>No events recorded.</Empty>}
        {!!events.data?.length && (
          <Table head={["Time", "Person", "Direction", "Method", "Sync", "Override"]}>
            {events.data.map((e) => (
              <tr key={e.id}>
                <Td>
                  <div>{dateTimeIn(e.effective_time, tz)}</div>
                  <div className="text-xs text-muted-foreground">
                    {agoFrom(e.effective_time)}
                  </div>
                </Td>
                <Td className="font-medium">{nameOf(e.subject_id)}</Td>
                <Td>{e.direction}</Td>
                <Td className="text-muted-foreground">{e.capture_method}</Td>
                <Td>
                  <Badge value={e.sync_state} />
                </Td>
                <Td className="text-muted-foreground">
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
