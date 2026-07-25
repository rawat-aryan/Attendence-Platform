import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { api, type Direction, type Subject, type Tenant } from "./api";
import { countsAsPresent, isCorrection, latestBySubject, shouldRecord } from "./marks";
import { dayIn, todayIn } from "./time";
import {
  Button,
  Card,
  Empty,
  ErrorBox,
  Input,
  PageHeader,
  TableSkeleton,
} from "./ui";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** Enough to cover a day for a class-sized tenant. ponytail: GET /events takes
 *  no date filter, so today's marks are found by fetching the tail of the feed
 *  and filtering client-side. Add a `date` param server-side if a tenant ever
 *  posts more than this many events in a day. */
const FEED_LIMIT = 1000;

/**
 * Take attendance from the browser.
 *
 * Deliberately the same shape as the Android Mark screen, and it obeys the same
 * append-only rule (`marks.ts` mirrors `RosterMarkRules`): every tap POSTs a new
 * event, and changing somebody's mark writes a correction rather than editing
 * the first one. Unlike the app this needs a connection — offline capture is
 * what the phone is for.
 */
export function Capture({ tenant, actorId }: { tenant: Tenant; actorId: string }) {
  const qc = useQueryClient();
  const tz = tenant.timezone;
  const today = todayIn(tz);
  const [search, setSearch] = useState("");
  // Applied immediately on a successful post so the row responds to the tap
  // without waiting for a refetch of the whole feed.
  const [local, setLocal] = useState<Record<string, Direction>>({});

  const subjects = useQuery({ queryKey: ["subjects", ""], queryFn: () => api.subjects() });
  const events = useQuery({
    queryKey: ["events", "day", today],
    queryFn: () => api.events({ limit: FEED_LIMIT }),
  });

  const marks = useMemo(() => {
    const todays = (events.data ?? []).filter((e) => dayIn(e.effective_time, tz) === today);
    return { ...Object.fromEntries(latestBySubject(todays)), ...local };
  }, [events.data, local, tz, today]);

  const roster = (subjects.data ?? []).filter((s) => s.is_active);
  const needle = search.trim().toLowerCase();
  const shown = roster.filter(
    (s) =>
      !needle ||
      s.display_name.toLowerCase().includes(needle) ||
      (s.external_ref ?? "").toLowerCase().includes(needle),
  );

  const mark = useMutation({
    mutationFn: async ({ subject, next }: { subject: Subject; next: Direction }) => {
      const prior = marks[subject.id];
      if (!shouldRecord(prior, next)) return null;
      const correction = isCorrection(prior, next);
      await api.createEvent({
        // Client-generated id is the idempotency key (§4) — a retried post is
        // safe by construction.
        id: crypto.randomUUID(),
        subject_id: subject.id,
        direction: next,
        device_time: new Date().toISOString(),
        capture_method: "MANUAL",
        site_id: subject.site_id,
        actor_id: actorId,
        is_override: correction,
        override_reason: correction ? "roster re-mark" : null,
      });
      return next;
    },
    onSuccess: (next, { subject }) => {
      if (!next) return;
      setLocal((m) => ({ ...m, [subject.id]: next }));
      // The server recomputes the session on ingest, so Live and Reports are
      // stale the moment we mark.
      qc.invalidateQueries({ queryKey: ["sessions"] });
      qc.invalidateQueries({ queryKey: ["events"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save that mark"),
  });

  const present = roster.filter((s) => countsAsPresent(marks[s.id])).length;
  const absent = roster.filter((s) => marks[s.id] === "ABSENT").length;
  const marked = roster.filter((s) => marks[s.id] !== undefined).length;
  const pct = roster.length ? Math.round((marked / roster.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Take attendance" description={`${today} · ${tz}`}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            className="w-48 pl-8"
            type="search"
          />
        </div>
      </PageHeader>

      <ErrorBox error={subjects.error ?? events.error} />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-2xl font-semibold">
              {marked}
              <span className="text-base font-normal text-muted-foreground">
                {" "}
                of {roster.length} marked
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              {present} present · {absent} absent · {roster.length - marked} to go
            </p>
          </div>
          <span className="text-sm font-medium text-muted-foreground">{pct}%</span>
        </div>
        <Progress value={pct} className="mt-3" />
      </Card>

      <Card>
        {subjects.isLoading && <TableSkeleton cols={3} rows={5} />}
        {!subjects.isLoading && roster.length === 0 && (
          <Empty>
            Nobody active to mark. Add people under People, or reactivate somebody.
          </Empty>
        )}
        {roster.length > 0 && shown.length === 0 && <Empty>No match for “{search}”.</Empty>}
        {shown.length > 0 && (
          <ul className="divide-y">
            {shown.map((s) => (
              <RosterRow
                key={s.id}
                subject={s}
                mark={marks[s.id]}
                busy={mark.isPending && mark.variables?.subject.id === s.id}
                onMark={(next) => mark.mutate({ subject: s, next })}
              />
            ))}
          </ul>
        )}
      </Card>

      <p className="text-xs text-muted-foreground">
        Every tap writes a new event. Changing somebody’s mark records a correction —
        nothing is ever edited or deleted. Marking offline is what the mobile app is for.
      </p>
    </div>
  );
}

function RosterRow({
  subject,
  mark,
  busy,
  onMark,
}: {
  subject: Subject;
  mark: Direction | undefined;
  busy: boolean;
  onMark: (next: Direction) => void;
}) {
  // Tint the whole row, not just the button, so a half-marked class reads at a
  // glance — same idea as the Android screen.
  return (
    <li
      className={cn(
        "-mx-2 flex flex-wrap items-center gap-3 rounded-lg px-2 py-2.5 transition-colors",
        countsAsPresent(mark) && "bg-emerald-500/10",
        mark === "ABSENT" && "bg-red-500/10",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{subject.display_name}</div>
        {subject.external_ref && (
          <div className="truncate text-xs text-muted-foreground">{subject.external_ref}</div>
        )}
      </div>
      {mark === "IN" && (
        <span className="text-xs text-muted-foreground">checked in via PIN</span>
      )}
      <div className="flex gap-2">
        <Button
          variant={mark === "PRESENT" ? "primary" : "ghost"}
          disabled={busy}
          onClick={() => onMark("PRESENT")}
          className={cn(
            mark === "PRESENT" && "bg-emerald-600 text-white hover:bg-emerald-600/90",
          )}
        >
          Present
        </Button>
        <Button
          variant={mark === "ABSENT" ? "primary" : "ghost"}
          disabled={busy}
          onClick={() => onMark("ABSENT")}
          className={cn(mark === "ABSENT" && "bg-red-600 text-white hover:bg-red-600/90")}
        >
          Absent
        </Button>
      </div>
    </li>
  );
}
