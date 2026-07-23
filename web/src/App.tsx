import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, tokens } from "./api";
import { Live } from "./Live";
import { Login } from "./Login";
import { Policy } from "./Policy";
import { Reports } from "./Reports";
import { Subjects } from "./Subjects";
import { Badge, Button, Card, Empty, ErrorBox, Table, Td } from "./ui";

const TABS = [
  ["live", "Live"],
  ["subjects", "Subjects"],
  ["reports", "Reports"],
  ["policy", "Policy"],
] as const;

/** Hash routing: bookmarkable URLs with no router dependency and no SPA
 *  rewrite rule needed on whatever serves the build. */
function useHash(fallback: string) {
  const [hash, setHash] = useState(() => location.hash.slice(1) || fallback);
  useEffect(() => {
    const onChange = () => setHash(location.hash.slice(1) || fallback);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, [fallback]);
  return hash;
}

export function App() {
  const qc = useQueryClient();
  const [authed, setAuthed] = useState(() => !!tokens.access);

  // api.ts fires this when a refresh fails — drop cached tenant data on the
  // way out so the next login never renders the previous user's rows.
  useEffect(() => {
    const onLogout = () => {
      qc.clear();
      setAuthed(false);
    };
    window.addEventListener("att:logout", onLogout);
    return () => window.removeEventListener("att:logout", onLogout);
  }, [qc]);

  const me = useQuery({ queryKey: ["me"], queryFn: api.me, enabled: authed, retry: false });

  if (!authed) {
    return (
      <Login
        onSuccess={() => {
          setAuthed(true);
          qc.invalidateQueries();
        }}
      />
    );
  }

  const signOut = () => {
    tokens.clear();
    qc.clear();
    setAuthed(false);
  };

  if (me.isLoading) return <Splash>Loading…</Splash>;
  if (me.error || !me.data) {
    return (
      <Splash>
        <ErrorBox error={me.error} />
        <Button variant="ghost" onClick={signOut}>
          Sign out
        </Button>
      </Splash>
    );
  }

  return me.data.role === "SUPER_ADMIN" ? (
    <SuperAdmin email={me.data.email} onSignOut={signOut} />
  ) : (
    <TenantAdmin email={me.data.email} onSignOut={signOut} />
  );
}

const Splash = ({ children }: { children: React.ReactNode }) => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-4 text-sm text-slate-600">
    {children}
  </div>
);

function Shell({
  email,
  right,
  tabs,
  active,
  onSignOut,
  children,
}: {
  email: string;
  right: React.ReactNode;
  tabs: readonly (readonly [string, string])[];
  active: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <span className="font-semibold text-slate-900">Attendance</span>
          {right}
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-500">
            <span>{email}</span>
            <Button variant="ghost" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        </div>
        {tabs.length > 1 && (
          <nav className="mx-auto flex max-w-7xl gap-1 px-4">
            {tabs.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className={
                  "-mb-px border-b-2 px-3 py-2 text-sm font-medium " +
                  (active === id
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800")
                }
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-7xl p-4">{children}</main>
    </div>
  );
}

function TenantAdmin({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const hash = useHash("live");
  const active = TABS.some(([id]) => id === hash) ? hash : "live";
  const tenant = useQuery({ queryKey: ["tenant"], queryFn: api.myTenant, retry: false });

  return (
    <Shell
      email={email}
      onSignOut={onSignOut}
      tabs={TABS}
      active={active}
      right={
        <span className="rounded bg-slate-100 px-2 py-1 text-sm text-slate-700">
          {tenant.data ? `${tenant.data.name} · ${tenant.data.timezone}` : "…"}
        </span>
      }
    >
      {tenant.error && <ErrorBox error={tenant.error} />}
      {tenant.data && (
        <>
          {active === "live" && <Live tenant={tenant.data} />}
          {active === "subjects" && <Subjects />}
          {active === "reports" && <Reports tenant={tenant.data} />}
          {active === "policy" && <Policy tenant={tenant.data} />}
        </>
      )}
    </Shell>
  );
}

/** SUPER_ADMIN has no tenant_id, and `require()` has no bypass for it
 *  (backend auth.py) — so every tenant-scoped page would 403. It gets the
 *  platform view only. To administer a tenant, log in as its TENANT_ADMIN. */
function SuperAdmin({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const tenants = useQuery({ queryKey: ["tenants"], queryFn: api.tenants });

  return (
    <Shell
      email={email}
      onSignOut={onSignOut}
      tabs={[["tenants", "Tenants"]]}
      active="tenants"
      right={<span className="rounded bg-slate-100 px-2 py-1 text-sm text-slate-700">Platform</span>}
    >
      <Card title="Tenants">
        <p className="mb-3 text-xs text-slate-500">
          Read-only. Attendance data is tenant-scoped — sign in as a tenant's
          TENANT_ADMIN to manage it.
        </p>
        <ErrorBox error={tenants.error} />
        {tenants.data?.length === 0 && <Empty>No tenants yet.</Empty>}
        {!!tenants.data?.length && (
          <Table head={["Name", "Slug", "Timezone", "Plan", "Status"]}>
            {tenants.data.map((t) => (
              <tr key={t.id}>
                <Td className="font-medium">{t.name}</Td>
                <Td className="text-slate-500">{t.slug}</Td>
                <Td className="text-slate-500">{t.timezone}</Td>
                <Td className="text-slate-500">{t.plan}</Td>
                <Td>
                  <Badge value={t.is_active ? "ACTIVE" : "INACTIVE"} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </Shell>
  );
}
