'use client';
import { useState } from 'react';
import { RecentRecaps } from './RecentRecaps';
import { SegmentedFilter } from './SegmentedFilter';

export function RecapsPageContent() {
  const [filter, setFilter] = useState('All');
  return <div className="ws-page-stack"><div className="page-intro"><h1>AI Recap.</h1><p>Recordings, summaries, and next steps from your meetings.</p></div>
    <SegmentedFilter label="Recap ownership" options={['All', 'Hosted by me', 'Shared with me']} value={filter} onChange={setFilter} />
    <p className="filter-note">{filter} recordings · Expand AI recap to view processing status, summaries and source passages.</p><RecentRecaps key={filter} full scope={filter === 'Hosted by me' ? 'hosted' : filter === 'Shared with me' ? 'shared' : 'all'} />
  </div>;
}
