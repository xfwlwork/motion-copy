import { readTemplateDb } from "@/lib/store";
import { CatalogClient } from "@/components/CatalogClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const db = await readTemplateDb();
  return <CatalogClient initialTemplates={db.items} updatedAt={db.updatedAt} />;
}
