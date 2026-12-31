'use client';
import { useState } from 'react';
import { RecentRecaps } from './RecentRecaps';
import { SegmentedFilter } from './SegmentedFilter';
import Link from 'next/link';

export function RecapsPageContent({ view = 'recaps' }: { view?: 'recaps' | 'videos' }) {
  const [filter, setFilter] = useState('All');
  const videos = view === 'videos';
  return <div className="ws-page-stack recaps-page"><div className="page-intro"><h1>{videos ? 'Recordings' : 'AI Recap'}</h1><p>{videos ? 'Watch and download the videos you chose to record.' : 'The key points, decisions, and next steps from your meetings.'}</p></div>
    <p className="recaps-library-link">{videos ? <>Looking for meeting notes? <Link className="ws-text-link" href="/recaps">Open AI Recap</Link></> : <>Looking for a saved video? <Link className="ws-text-link" href="/recordings">Open recordings</Link></>}</p>
    <SegmentedFilter label={videos ? 'Recording ownership' : 'Recap ownership'} options={['All', 'Hosted by me', 'Shared with me']} value={filter} onChange={setFilter} />
    <RecentRecaps key={`${view}-${filter}`} full view={view} scope={filter === 'Hosted by me' ? 'hosted' : filter === 'Shared with me' ? 'shared' : 'all'} />
  </div>;
}
