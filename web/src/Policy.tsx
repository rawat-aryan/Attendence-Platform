import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type Tenant } from "./api";
import {
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  PageHeader,
  Select,
  Table,
  Td,
  Textarea,
} from "./ui";
import { dateTimeIn } from "./time";

/** Edits the policy blob as JSON rather than as a form.
 *
 * The config is deliberately open-ended (§4) — every new client requirement
 * adds a key. A per-field form would have to be rewritten each time and would
 * silently drop keys it does not know about, which is how a device ends up on
 * a policy missing its geofence. The textarea round-trips the whole blob.
 */
export function Policy({ tenant }: { tenant: Tenant }) {
  const qc = useQueryClient();
  const [siteId, setSiteId] = useState("");
  const [draft, setDraft] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);

  const sites = useQuery({ queryKey: ["sites"], queryFn: api.sites });
  const effective = useQuery({
    queryKey: ["policy", "effective", siteId],
    queryFn: () => api.effectivePolicy(siteId || undefined),
  });
  const versions = useQuery({
    queryKey: ["policy", "versions", siteId],
    queryFn: () => api.policyVersions(siteId || undefined),
  });

  // Seed the editor from whatever is in force, including the built-in default
  // a fresh tenant gets back at version 0 — never show an empty box.
  useEffect(() => {
    if (effective.data) setDraft(JSON.stringify(effective.data.config_json, null, 2));
  }, [effective.data]);

  const save = useMutation({
    mutationFn: (config: Record<string, unknown>) =>
      api.savePolicy(config, siteId || null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["policy"] }),
  });

  function submit() {
    setJsonError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(draft);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON");
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setJsonError("Policy must be a JSON object.");
      return;
    }
    save.mutate(parsed as Record<string, unknown>);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Policy"
        description="Client behaviour is config, not code. Devices cache it and keep working offline."
      />

      <Card
        title="Scope"
        description="A site policy overrides the tenant one. Saving always writes a new version — nothing is edited in place, so devices on an older cached version keep working."
      >
        <div className="max-w-xs">
          <Field label="Applies to">
            <Select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">Whole tenant</option>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <Card
        title={`Editor — in force: v${effective.data?.version ?? "…"}${
          effective.data?.version === 0 ? " (built-in default)" : ""
        }`}
      >
        <Textarea
          rows={22}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          className="text-xs"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save as new version"}
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              effective.data && setDraft(JSON.stringify(effective.data.config_json, null, 2))
            }
          >
            Reset
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              try {
                setDraft(JSON.stringify(JSON.parse(draft), null, 2));
                setJsonError(null);
              } catch (err) {
                setJsonError(err instanceof Error ? err.message : "Invalid JSON");
              }
            }}
          >
            Format
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {jsonError && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {jsonError}
            </p>
          )}
          <ErrorBox error={save.error ?? effective.error} />
        </div>
      </Card>

      <Card title="Version history">
        <ErrorBox error={versions.error} />
        {versions.data?.length === 0 && <Empty>No saved versions — running the built-in default.</Empty>}
        {!!versions.data?.length && (
          <Table head={["Version", "Effective from", ""]}>
            {versions.data.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium">v{p.version}</Td>
                <Td className="text-muted-foreground">
                  {dateTimeIn(p.effective_from, tenant.timezone)}
                </Td>
                <Td>
                  <Button
                    variant="ghost"
                    onClick={() => setDraft(JSON.stringify(p.config_json, null, 2))}
                  >
                    Load into editor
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
