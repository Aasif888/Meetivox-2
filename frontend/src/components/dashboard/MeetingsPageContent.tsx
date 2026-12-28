'use client';
import { useState } from 'react';
import { MeetingActions } from './MeetingActions';
import { UpcomingMeetings } from './UpcomingMeetings';
import { SegmentedFilter } from './SegmentedFilter';

export function MeetingsPageContent() {
  const [filter, setFilter] = useState('Upcoming');
  return <div className="ws-page-stack"><div className="welcome-section"><div className="page-intro"><h1>Meetings.</h1><p>Start a conversation, plan ahead, or revisit a past meeting.</p></div><MeetingActions variant="create" /></div>
    <div className="list-toolbar"><SegmentedFilter label="Meeting status" options={['Upcoming', 'Live', 'Past']} value={filter} onChange={setFilter} /></div>
    <UpcomingMeetings full filter={filter} />
  </div>;
}
