import { PageHeading } from "@/components/common/page-heading";
import { SummaryShell } from "@/components/summary/summary-shell";

export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <><PageHeading title="Shared meeting summary" description="One report for everyone invited to the meeting. Summary generation is unfinished." /><SummaryShell meetingId={id} /></>;
}
