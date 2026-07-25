import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Activity,
  Building2,
  CheckSquare,
  ChevronDown,
  FileBarChart,
  LogOut,
  Menu,
  Moon,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Users,
} from "lucide-react";
import { api, tokens } from "./api";
import { Capture } from "./Capture";
import { Live } from "./Live";
import { Login } from "./Login";
import { Logo } from "./Logo";
import { People } from "./People";
import { Policy } from "./Policy";
import { Reports } from "./Reports";
import { Sites } from "./Sites";
import { Staff } from "./Staff";
import { useTheme } from "./theme";
import { Badge, Button, Card, Empty, ErrorBox, Table, Td } from "./ui";
import { Toaster } from "@/components/ui/sonner";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type Tab = { id: string; label: string; icon: typeof Activity };

const TABS: Tab[] = [
  { id: "live", label: "Live", icon: Activity },
  { id: "capture", label: "Take attendance", icon: CheckSquare },
  { id: "people", label: "People", icon: Users },
  { id: "sites", label: "Sites", icon: Building2 },
  { id: "staff", label: "Staff", icon: ShieldCheck },
  { id: "reports", label: "Reports", icon: FileBarChart },
  { id: "policy", label: "Policy", icon: SlidersHorizontal },
];

const SUPER_TABS: Tab[] = [{ id: "tenants", label: "Tenants", icon: Server }];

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

  const signOut = () => {
    tokens.clear();
    qc.clear();
    setAuthed(false);
  };

  return (
    <>
      {!authed ? (
        <Login
          onSuccess={() => {
            setAuthed(true);
            qc.invalidateQueries();
          }}
        />
      ) : me.isLoading ? (
        <Splash>Loading…</Splash>
      ) : me.error || !me.data ? (
        <Splash>
          <ErrorBox error={me.error} />
          <Button variant="ghost" onClick={signOut}>
            Sign out
          </Button>
        </Splash>
      ) : me.data.role === "SUPER_ADMIN" ? (
        <SuperAdmin email={me.data.email} onSignOut={signOut} />
      ) : (
        <TenantAdmin email={me.data.email} userId={me.data.id} onSignOut={signOut} />
      )}
      <Toaster position="bottom-right" />
    </>
  );
}

const Splash = ({ children }: { children: React.ReactNode }) => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-4 text-sm text-muted-foreground">
    {children}
  </div>
);

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <Button
      variant="quiet"
      size="icon"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

function Shell({
  email,
  context,
  tabs,
  active,
  onSignOut,
  children,
}: {
  email: string;
  context: React.ReactNode;
  tabs: Tab[];
  active: string;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);
  const activeLabel = tabs.find((t) => t.id === active)?.label ?? "";

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[15rem_1fr]">
      {/* Sidebar — permanent from lg up, a disclosure panel below it. */}
      <aside className="border-b border-sidebar-border bg-sidebar lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-b-0">
        <div className="flex items-center gap-2 px-4 py-3.5">
          <Logo className="size-7 shrink-0" />
          <span className="text-sm font-semibold tracking-tight">Attendance</span>
          <Button
            variant="quiet"
            size="icon"
            className="ml-auto lg:hidden"
            onClick={() => setNavOpen((o) => !o)}
            aria-expanded={navOpen}
            aria-label="Toggle navigation"
          >
            <Menu />
          </Button>
        </div>
        <div className={cn("px-2 pb-3", navOpen ? "block" : "hidden lg:block")}>
          <nav className="flex flex-col gap-0.5">
            {tabs.map(({ id, label, icon: Icon }) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={() => setNavOpen(false)}
                aria-current={active === id ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active === id
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                {label}
              </a>
            ))}
          </nav>
          <div className="mt-3 px-1">{context}</div>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-background/80 px-4 py-2.5 backdrop-blur">
          <span className="text-sm font-medium lg:hidden">{activeLabel}</span>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-w-52")}
              >
                <span className="truncate">{email}</span>
                <ChevronDown className="size-3.5 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="font-normal text-muted-foreground">
                  {email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onSignOut}>
                  <LogOut />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

function TenantAdmin({
  email,
  userId,
  onSignOut,
}: {
  email: string;
  userId: string;
  onSignOut: () => void;
}) {
  const hash = useHash("live");
  const active = TABS.some((t) => t.id === hash) ? hash : "live";
  const tenant = useQuery({ queryKey: ["tenant"], queryFn: api.myTenant, retry: false });

  return (
    <Shell
      email={email}
      onSignOut={onSignOut}
      tabs={TABS}
      active={active}
      context={
        <div className="rounded-lg border border-sidebar-border bg-background/60 px-3 py-2">
          <div className="truncate text-sm font-medium">{tenant.data?.name ?? "…"}</div>
          <div className="truncate text-xs text-muted-foreground">
            {tenant.data?.timezone ?? ""}
          </div>
        </div>
      }
    >
      {tenant.error && <ErrorBox error={tenant.error} />}
      {tenant.data && (
        <>
          {active === "live" && <Live tenant={tenant.data} />}
          {active === "capture" && <Capture tenant={tenant.data} actorId={userId} />}
          {active === "people" && <People />}
          {active === "sites" && <Sites />}
          {active === "staff" && <Staff />}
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
      tabs={SUPER_TABS}
      active="tenants"
      context={
        <div className="rounded-lg border border-sidebar-border bg-background/60 px-3 py-2 text-sm font-medium">
          Platform operator
        </div>
      }
    >
      <Card
        title="Tenants"
        description="Read-only. Attendance data is tenant-scoped — sign in as a tenant's TENANT_ADMIN to manage it."
      >
        <ErrorBox error={tenants.error} />
        {tenants.data?.length === 0 && <Empty>No tenants yet.</Empty>}
        {!!tenants.data?.length && (
          <Table head={["Name", "Slug", "Timezone", "Plan", "Status"]}>
            {tenants.data.map((t) => (
              <tr key={t.id}>
                <Td className="font-medium">{t.name}</Td>
                <Td className="text-muted-foreground">{t.slug}</Td>
                <Td className="text-muted-foreground">{t.timezone}</Td>
                <Td className="text-muted-foreground">{t.plan}</Td>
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
