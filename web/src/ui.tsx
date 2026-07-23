/** The handful of styled elements every page repeats. Not a component
 *  library — just the class strings, named once. */

import type { ComponentProps, ReactNode } from "react";
import { ApiError } from "./api";

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    ghost: "border border-slate-300 text-slate-700 hover:bg-slate-100",
    danger: "bg-red-600 text-white hover:bg-red-700",
  }[variant];
  return (
    <button
      {...props}
      className={cx(
        "rounded px-3 py-1.5 text-sm font-medium transition disabled:opacity-50",
        styles,
        className,
      )}
    />
  );
}

const fieldStyles =
  "w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-100";

export const Input = ({ className, ...props }: ComponentProps<"input">) => (
  <input {...props} className={cx(fieldStyles, className)} />
);

export const Select = ({ className, ...props }: ComponentProps<"select">) => (
  <select {...props} className={cx(fieldStyles, className)} />
);

export const Textarea = ({ className, ...props }: ComponentProps<"textarea">) => (
  <textarea {...props} className={cx(fieldStyles, "font-mono", className)} />
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block space-y-1">
    <span className="text-xs font-medium text-slate-600">{label}</span>
    {children}
  </label>
);

export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
    {title && <h2 className="mb-3 text-sm font-semibold text-slate-900">{title}</h2>}
    {children}
  </section>
);

/** Tables can exceed the viewport on a phone; the wrapper scrolls, the page
 *  never does. */
export const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto">
    <table className="w-full min-w-max text-left text-sm">
      <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
        <tr>
          {head.map((h) => (
            <th key={h} className="px-2 py-2 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">{children}</tbody>
    </table>
  </div>
);

export const Td = ({ className, ...props }: ComponentProps<"td">) => (
  <td {...props} className={cx("px-2 py-2", className)} />
);

const badgeColors: Record<string, string> = {
  PRESENT: "bg-green-100 text-green-800",
  OVERTIME: "bg-blue-100 text-blue-800",
  LATE: "bg-amber-100 text-amber-800",
  HALF_DAY: "bg-orange-100 text-orange-800",
  ABSENT: "bg-red-100 text-red-800",
  CONFLICT: "bg-red-100 text-red-800",
  SYNCED: "bg-slate-100 text-slate-700",
  PENDING: "bg-amber-100 text-amber-800",
};

export const Badge = ({ value }: { value: string }) => (
  <span
    className={cx(
      "rounded px-1.5 py-0.5 text-xs font-medium",
      badgeColors[value] ?? "bg-slate-100 text-slate-700",
    )}
  >
    {value}
  </span>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="py-6 text-center text-sm text-slate-500">{children}</p>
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
    <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      {message}
    </p>
  );
}
