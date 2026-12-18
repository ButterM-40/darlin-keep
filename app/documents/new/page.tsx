import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentCampaign } from "@/lib/campaigns";
import { SessionLocked } from "@/components/SessionLock";
import { NewDocumentForm } from "@/components/NewDocumentForm";

export const dynamic = "force-dynamic";

export default async function NewDocumentPage() {
  const [owners, campaign] = await Promise.all([
    prisma.owner.findMany({ orderBy: { name: "asc" } }),
    getCurrentCampaign(),
  ]);
  if (campaign.locked) return <SessionLocked sessionId={campaign.id} name={campaign.name} />;

  return (
    <div className="mx-auto max-w-lg">
      <Link href="/documents" className="text-sm text-parchment-dim hover:text-parchment">
        ← Documents
      </Link>
      <h1 className="mb-6 mt-3 font-[family-name:var(--font-display)] text-2xl text-parchment">
        Add document
      </h1>

      <NewDocumentForm owners={owners} campaignName={campaign.name} />
    </div>
  );
}
