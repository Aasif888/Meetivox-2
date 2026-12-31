"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, CalendarDays, MicOff, VideoOff, PhoneOff, Settings2, LockKeyhole, Mail, MonitorUp, Radio, Users, Video, MessageSquare, Download } from "lucide-react";
import styles from "./WebinarLanding.module.css";
import WebinarEngagementPreview from "./WebinarEngagementPreview";

const views = [
  { label: "Presentation", icon: MonitorUp, description: "Give your ideas the whole stage. Share slides, a browser window, or your screen." },
  { label: "Speaker", icon: Video, description: "Make it personal. The host takes the stage. With the camera off, attendees see the host’s name and avatar." },
  { label: "Invitation", icon: Mail, description: "Start with a clear invitation. When email registration is enabled, attendees register and receive their own private access link." },
  { label: "Conversation", icon: MessageSquare, description: "Bring the audience into the conversation with chat, questions, and polls. This demo uses example content; your actions stay here." },
];

function Presentation() {
  return <div className={styles.presentation}>
    <div className={styles.slideHeading}><span>THE CREATIVE SESSION</span><span>01 / 03</span></div>
    <div className={styles.slideContent}><p>A small idea.<br /><em>A bigger possibility.</em></p><div className={styles.slideGraphic} aria-hidden="true"><div className={styles.ideaSeed}><span /></div><span className={styles.connector} /><div className={styles.ideaBranches}><i /><i /><i /></div><span className={styles.connector} /><div className={styles.ideaResult}><span /><span /><span /></div></div></div>
    <div className={styles.slideFooter}><span>Explore. Connect. Create.</span><span>Meetivox</span></div>
  </div>;
}

function Speaker() {
  return <div className={styles.speaker}>
    <div className={styles.hostPlaceholder}><span className={styles.speakerAvatar}>H</span><strong>Your host</strong><p>Waiting for the host’s video or presentation.</p></div>
    <span className={styles.speakerCaption}><VideoOff size={14} /> Camera off · example</span>
  </div>;
}

function Invitation() {
  return <div className={styles.invitation}>
    <div className={styles.invitationArt}><div className={styles.invitationBrand}><span className={styles.paperMark}><Radio size={20} aria-hidden="true" /></span><span>Meetivox Webinars</span></div><h3>The creative session</h3><p>A conversation about turning a first thought into a next step.</p><div className={styles.eventDate}><CalendarDays size={18} aria-hidden="true" /><span>Date and time<br /><strong>Set by the host</strong></span></div></div>
    <div className={styles.invitationFlow}><span className={styles.exampleLabel}>Example registration flow</span><h3>Your place.<br />Your private link.</h3><ol><li><span>1</span> Open the event invitation</li><li><span>2</span> Register with your email</li><li><span>3</span> Join using your access link</li></ol><p><LockKeyhole size={15} /> Keep your access link private.</p></div>
  </div>;
}

function StudioPreview() {
  const [view, setView] = useState(0);
  const controls = useRef<(HTMLButtonElement | null)[]>([]);
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % views.length : event.key === "ArrowLeft" ? (index + views.length - 1) % views.length : event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 : null;
    if (next === null) return;
    event.preventDefault(); setView(next); controls.current[next]?.focus();
  }
  return <section className={styles.previewSection} id="webinar-preview" aria-label="Interactive webinar product preview" data-landing-reveal>
    <div className={styles.previewFrame}>
      <div className={styles.studio}>
        <div className={styles.studioTop}><div><strong>The creative session</strong><span className={styles.previewStatus}>Illustrative host view</span></div><span className={styles.hostView}><Users size={16} /> Attendees</span></div>
        <div className={styles.studioBody}>
          <div className={styles.stage} data-view={views[view].label.toLowerCase()} id="webinar-preview-panel" role="tabpanel" aria-labelledby={`webinar-preview-tab-${view}`} tabIndex={0}><div className={styles.scene} key={view}>{view === 0 ? <Presentation /> : view === 1 ? <Speaker /> : view === 2 ? <Invitation /> : <WebinarEngagementPreview />}</div></div>

        </div>
        <div className={styles.broadcastControls} aria-hidden="true">
          <span className={styles.mutedControl}><MicOff /></span><span className={styles.mutedControl}><VideoOff /></span>
          <span className={view === 0 ? styles.sharingControl : ""}><MonitorUp /></span>
          <span className={styles.deviceControl}><Settings2 /><span>Devices</span></span>
          <span className={styles.leaveControl}><PhoneOff /><span>Leave</span></span>
        </div>
      </div>
      <div className={styles.previewControls}><div><span className={styles.controlLabel}>Explore the experience</span><div className={styles.viewTabs} role="tablist" aria-label="Webinar preview views">{views.map(({ label, icon: Icon }, index) => <button key={label} ref={node => { controls.current[index] = node; }} type="button" id={`webinar-preview-tab-${index}`} role="tab" aria-selected={view === index} aria-controls="webinar-preview-panel" tabIndex={view === index ? 0 : -1} onKeyDown={event => keyboard(event, index)} onClick={() => setView(index)}><Icon size={18} /><span>{label}</span></button>)}</div></div><p aria-live="polite">{views[view].description}</p></div>
    </div>
    <p className={styles.previewDisclaimer}>An interactive illustration of the webinar journey. No camera, microphone, or account required to explore.</p>
  </section>;
}

export default function WebinarSection() {
  return <section className={styles.page} id="webinars" aria-labelledby="webinars-heading">
    <div className={styles.homeIntro} data-landing-reveal>
      <div><p className={styles.eyebrow}><Radio size={16} /> Webinars, too.</p><h2 id="webinars-heading">A conversation for a few.<br />An idea for an audience.</h2></div>
      <div><p>Go from working together to presenting something worth sharing. Explore event pages, audience conversations, and a stage for your ideas. Webinar access and email registration must be enabled to host.</p><Link className={styles.primary} data-marketing-action="primary" href="/webinars">Explore webinar workspace <ArrowUpRight size={19} /></Link></div>
    </div>
    <StudioPreview />
    <div className={styles.homeDetails}>
      <article><CalendarDays size={22} /><div><h3>Make it an event.</h3><p>Share an event page with speaker details and a downloadable calendar invitation.</p></div></article>
      <article><MessageSquare size={22} /><div><h3>Bring everyone in.</h3><p>Chat, ask and upvote questions, or vote in a poll. Hosts can moderate and share results.</p></div></article>
      <article><Download size={22} /><div><h3>Follow up with context.</h3><p>Export registrations and attendance as CSV, including recorded join times. Attendance does not measure watch duration.</p></div></article>
    </div>
  </section>;
}
