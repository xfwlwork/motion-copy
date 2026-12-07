import { PlazaClient } from "@/components/PlazaClient";
import { fetchBackendPublicJson } from "@/lib/server-backend";
import type { TemplateRecord } from "@/types/template";

export const revalidate = 60;

export default async function PlazaPage() {
  const res = await fetchBackendPublicJson<{
    total: number;
    items: TemplateRecord[];
  }>("/templates", 60);

  return <PlazaClient initialTemplates={res?.items ?? []} />;
}
