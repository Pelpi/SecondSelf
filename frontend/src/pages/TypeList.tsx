import { useCallback, useState } from "react";
import { Plus } from "lucide-react";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { useApi, useDataChanged } from "../lib/useApi";
import { Button, Card, DocRow, Empty, Input, PageHeader, Spinner } from "../components/ui";

export function TypeListPage({ type, titleKey, subtitle }: { type: string; titleKey: keyof ReturnType<typeof t>["nav"]; subtitle: string }) {
  const { openNew } = useShell();
  const [filter, setFilter] = useState("");
  const { data, reload } = useApi(() => api.list({ type, limit: 2000, sort: "updated" }), [type]);
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const f = filter.toLowerCase();
  const rows = (data ?? []).filter((d) => !f || d.title.toLowerCase().includes(f) || d.tags.some((x) => x.includes(f)));
  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-in">
      <PageHeader title={t().nav[titleKey]} subtitle={subtitle}
        actions={<Button onClick={() => openNew({ type })}><Plus className="size-3.5" /> {t().common.new}</Button>} />
      <Input placeholder="Filtra per titolo o tag…" value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-3 max-w-xs" />
      <Card>
        {!data ? <div className="py-10 flex justify-center"><Spinner /></div> : rows.length ? rows.map((d) => <DocRow key={d.path} doc={d} showSection />) : <Empty />}
      </Card>
    </div>
  );
}
