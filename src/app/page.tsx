import { HomeClient, type HomeStatsResponse } from "@/components/HomeClient";
import { fetchBackendPublicJson } from "@/lib/server-backend";
import type { WorkbenchTemplatePreset } from "@/types/template";

export const revalidate = 60;

export default async function HomePage() {
  const [stats, presetsRes] = await Promise.all([
    fetchBackendPublicJson<HomeStatsResponse>("/templates/stats", 60),
    fetchBackendPublicJson<{ templates: WorkbenchTemplatePreset[] }>(
      "/workbench/presets",
      300
    ),
  ]);

  return (
    <HomeClient
      initialStats={stats}
      initialPresets={presetsRes?.templates ?? []}
    />
  );
}
