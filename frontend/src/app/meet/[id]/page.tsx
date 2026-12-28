import { redirect } from 'next/navigation';
export default async function MeetingAlias({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/meeting/${encodeURIComponent(id)}`);
}
