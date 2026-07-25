/** The handful of styled elements every page repeats, now backed by shadcn/ui.
 *
 *  The exported API is deliberately the same shape the pages already used
 *  (`<Card title>`, `<Table head={[...]}>`, `<Td>`), so the redesign lands in
 *  this file rather than in six page rewrites.
 */

import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { ApiError } from "./api";
import { cn } from "@/lib/utils";
import { Button as ShadButton } from "@/components/ui/button";
import {
  Card as ShadCard,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input as ShadInput } from "@/components/ui/input";
import { Textarea as ShadTextarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table as ShadTable,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export { Skeleton };

/** Maps the app's long-standing variant names onto shadcn's. Kept so call
 *  sites don't churn; `danger` is the destructive action styling. */
const VARIANTS = {
  primary: "default",
  ghost: "outline",
  danger: "destructive",
  quiet: "ghost",
  link: "link",
} as const;

export function Button({
  variant = "primary",
  ...props
}: Omit<ComponentProps<typeof ShadButton>, "variant"> & {
  variant?: keyof typeof VARIANTS;
}) {
  return <ShadButton variant={VARIANTS[variant]} {...props} />;
}

export const Input = ShadInput;

export const Textarea = ({ className, ...props }: ComponentProps<typeof ShadTextarea>) => (
  <ShadTextarea {...props} className={cn("font-mono text-xs", className)} />
);

/** A native <select>, styled to match. Native is the right call here: these are
 *  single-value filters, and the OS picker beats any JS listbox on a phone. */
export const Select = ({ className, children, ...props }: ComponentProps<"select">) => (
  <div className="relative">
    <select
      {...props}
      className={cn(
        "h-9 w-full appearance-none rounded-lg border border-input bg-transparent px-3 py-1 pr-8 text-sm shadow-xs transition-[color,box-shadow] outline-none",
        "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30",
        className,
      )}
    >
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
  </div>
);

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <label className="block space-y-1.5">
    <span className="text-xs font-medium text-muted-foreground">{label}</span>
    {children}
    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

export const Card = ({
  title,
  description,
  action,
  className,
  children,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <ShadCard className={className}>
    {(title || action) && (
      <CardHeader>
        {title && <CardTitle className="text-sm font-semibold">{title}</CardTitle>}
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
    )}
    <CardContent>{children}</CardContent>
  </ShadCard>
);

/** Tables can exceed the viewport on a phone; the wrapper scrolls, the page
 *  never does. */
export const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto">
    <ShadTable>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {head.map((h, i) => (
            <TableHead key={h || i} className="text-xs font-medium">
              {h}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody className="[&_tr]:border-b [&_tr]:transition-colors [&_tr:last-child]:border-0 [&_tr:hover]:bg-muted/50">
        {children}
      </TableBody>
    </ShadTable>
  </div>
);

export const Td = ({ className, ...props }: ComponentProps<"td">) => (
  <td {...props} className={cn("px-3 py-2.5 align-middle", className)} />
);

/** Status colours carry meaning here — PRESENT green, CONFLICT red — so they
 *  are deliberately not the theme's primary. Tuned for both themes. */
const badgeColors: Record<string, string> = {
  PRESENT: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  ACTIVE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  SYNCED: "bg-muted text-muted-foreground",
  OVERTIME: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  LATE: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
  PENDING: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
  HALF_DAY: "bg-orange-100 text-orange-900 dark:bg-orange-500/15 dark:text-orange-300",
  ABSENT: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  CONFLICT: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  INACTIVE: "bg-muted text-muted-foreground",
};

export const Badge = ({ value, className }: { value: string; className?: string }) => (
  <span
    className={cn(
      "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
      badgeColors[value] ?? "bg-muted text-muted-foreground",
      className,
    )}
  >
    {value.replace("_", " ")}
  </span>
);

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-3 py-10 text-center">
    <p className="text-sm text-muted-foreground">{children}</p>
    {action}
  </div>
);

/** Placeholder rows while a table loads. Sized to the real row height so the
 *  layout doesn't jump when data lands. */
export const TableSkeleton = ({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) => (
  <div className="space-y-2 py-2">
    {Array.from({ length: rows }).map((_, r) => (
      <div key={r} className="flex gap-3">
        {Array.from({ length: cols }).map((_, c) => (
          <Skeleton key={c} className={cn("h-6 flex-1", c === 0 && "max-w-48")} />
        ))}
      </div>
    ))}
  </div>
);

/** Renders whatever the query threw. A 403 here means the logged-in role
 *  can't see this page's data — say so instead of showing an empty table. */
export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const message =
    error instanceof ApiError && error.status === 403
      ? `Your role cannot access this (${error.message})`
      : error instanceof Error
        ? error.message
        : String(error);
  return (
    <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/** Page title row. Every page opens with one, so the spacing is decided once. */
export const PageHeader = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
    </div>
    {children && <div className="flex items-center gap-2">{children}</div>}
  </div>
);
