"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, Circle, ChevronUp, Info, MonitorUp, Smile, VideoOff,
  LayoutGrid, Focus, MousePointer2, Square, Type, Eraser,
  Hand, Headphones, Link2, LockKeyhole, MessageSquare, Mic, MicOff,
  FileText, Film, ListChecks, CalendarCheck, HardDrive, CircleAlert,
  MoreHorizontal, PenLine, Phone, Plus, ShieldCheck, Users, Video,
} from "lucide-react";
import styles from "./LandingSections.module.css";
import LobbyPreview from "./LobbyPreview";
import WebinarSection from "./WebinarLanding";

const previewTabs = ["Conversation", "Whiteboard"] as const;
const examplePeople = [
  { name: "You", initial: "Y", muted: true },
  { name: "Alex", initial: "A", muted: false },
  { name: "Sam", initial: "S", muted: true },
  { name: "Jordan", initial: "J", muted: true },
];

function BoardPreview() {
  return <div className={styles.boardPreview}>
    <div className={styles.boardPage}><span><span className={styles.pageDot} /> Our next big idea</span><span>Page 1 of 1</span></div>
    <svg className={styles.boardDrawing} viewBox="0 0 800 370" role="img" aria-labelledby="board-preview-title">
      <title id="board-preview-title">Example whiteboard: an idea becomes a sketch, a conversation, and a next step.</title>
      <defs><marker id="landing-arrow" markerWidth="10" markerHeight="10" refX="8" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8" fill="none" stroke="#788297" strokeWidth="1.5" /></marker></defs>
      <path d="M155 180 C230 180 215 110 290 110 M155 180 C230 180 215 255 290 255 M480 110 C550 110 530 180 602 180 M480 255 C550 255 530 180 602 180" fill="none" stroke="#788297" strokeWidth="2" markerEnd="url(#landing-arrow)" />
      <rect x="30" y="138" width="130" height="84" rx="16" fill="#eef0ff" stroke="#c7cdf4" />
      <text x="95" y="186" textAnchor="middle" fill="#373b76" fontSize="21" fontWeight="600">An idea</text>
      <rect x="300" y="67" width="180" height="84" rx="12" fill="#fff7de" stroke="#e5d8aa" transform="rotate(-2 390 109)" />
      <text x="390" y="117" textAnchor="middle" fill="#665329" fontSize="20">Sketch it out</text>
      <rect x="300" y="213" width="180" height="84" rx="12" fill="#eaf2ed" stroke="#b8d4c3" transform="rotate(2 390 255)" />
      <text x="390" y="262" textAnchor="middle" fill="#365e47" fontSize="20">Talk it through</text>
      <rect x="615" y="138" width="155" height="84" rx="16" fill="#eef0ff" stroke="#c7cdf4" />
      <text x="692" y="186" textAnchor="middle" fill="#373b76" fontSize="20" fontWeight="600">A next step</text>
      <path d="M330 324 Q390 341 450 324" stroke="#818cf8" strokeWidth="3" fill="none" strokeLinecap="round" />
      <text x="390" y="354" textAnchor="middle" fill="#737b8c" fontSize="15">Better, together.</text>
    </svg>
    <div className={styles.boardTools} aria-hidden="true"><MousePointer2 /><span /><Square /><Circle /><PenLine /><Type /><Eraser /><span /><Hand /></div>
  </div>;
}

function ProductPreview() {
  const [tab, setTab] = useState(0);
  const [layout, setLayout] = useState("grid");
  const [spotlight, setSpotlight] = useState(false);
  const shownLayout = spotlight && layout === "grid" ? "speaker" : layout;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = event.key === "Home" ? 0 : event.key === "End" ? 1
      : event.key === "ArrowRight" || event.key === "ArrowLeft" ? 1 - tab : null;
    if (next === null) return;
    event.preventDefault();
    setTab(next);
    buttons.current[next]?.focus();
  };
  return <section className={styles.showcase} id="workspace-preview" data-landing-reveal aria-label="Explore the Meetivox workspace">
    <div className={styles.previewIntro}>
      <span className={styles.previewCaption}><span className={styles.smallDot} /> A little closer, wherever you are.</span>
      <div className={styles.tabs} role="tablist" aria-label="Product preview">
        {previewTabs.map((label, index) => <button key={label} ref={(node) => { buttons.current[index] = node; }} type="button" role="tab" id={`preview-tab-${index}`} aria-selected={tab === index} aria-controls="product-preview" tabIndex={tab === index ? 0 : -1} onKeyDown={onTabKey} onClick={() => setTab(index)}>{index === 0 ? <Video size={16} /> : <PenLine size={16} />}{label}</button>)}
      </div>
    </div>
    <div className={styles.room} role="tabpanel" id="product-preview" aria-labelledby={`preview-tab-${tab}`} tabIndex={0}>
      <div className={styles.roomHeader}>
        <div className={styles.roomMark}><span className={styles.previewTime}>10:24 AM</span><span className={styles.headerDivider} /><strong>Creative catch-up</strong><Info size={16} aria-hidden="true" /></div>
        <span className={styles.previewPeople} aria-label="4 example participants"><span>Y</span><Users size={15} aria-hidden="true" />4</span>
      </div>
      <div className={styles.demoLayoutControls}>
        <label htmlFor="demo-room-layout"><LayoutGrid size={15} aria-hidden="true" /><span>Your layout</span></label>
        <select id="demo-room-layout" value={layout} disabled={tab !== 0} onChange={event => setLayout(event.target.value)} aria-describedby="demo-layout-status"><option value="grid">Grid</option><option value="speaker">Speaker</option><option value="sidebar">Sidebar</option></select>
        <span id="demo-layout-status" role="status">{tab === 1 ? "Shared board preview" : spotlight ? "Host spotlight: Alex" : "Try a room layout"}</span>
        <button type="button" disabled={tab !== 0} aria-pressed={spotlight} onClick={() => setSpotlight(value => !value)}><Focus size={15} aria-hidden="true" />{spotlight ? "Clear spotlight" : "Spotlight Alex"}</button>
      </div>
      <div className={styles.roomStage} key={tab}>
        {tab === 0 ? <div className={styles.previewGrid} data-layout={shownLayout}>
          {examplePeople.map((person, index) =>
            <div key={person.name} className={styles.personTile} data-person={index} data-featured={index === 1 && shownLayout !== "grid"}>
              <span className={styles.avatar}>{person.initial}</span>{index === 1 && spotlight && <span className={styles.spotlightBadge}><Focus size={12} aria-hidden="true" /> Host spotlight</span>}
              <span className={styles.tileName}>{person.name}{index === 0 && <small>Host</small>}</span>
              <span className={styles.tileMic} aria-label={person.muted ? "Microphone off" : "Microphone on"}>{person.muted ? <MicOff size={14} /> : <Mic size={14} />}</span>
            </div>)}
        </div> : <BoardPreview />}
      </div>
      <div className={styles.previewToolbar} aria-hidden="true">
        <div className={styles.previewDock}>
          <span className={styles.previewMuted}><MicOff /><ChevronUp /></span>
          <span className={styles.previewMuted}><VideoOff /><ChevronUp /></span>
          <i />
          <span><MonitorUp /></span>
          <span className={`${styles.optionalControl} ${tab === 1 ? styles.previewActive : ""}`}><PenLine /></span>
          <span className={styles.optionalControl}><Hand /></span>
          <span className={styles.optionalControl}><Smile /></span>
          <span><MoreHorizontal /></span>
          <span className={styles.previewLeave}><Phone /></span>
        </div>
        <div className={styles.previewPanels}><Info /><Users /><MessageSquare /></div>
      </div>
    </div>
    <div className={styles.showcaseFoot}><span>Interactive layout demo · Example participants, no live call.</span><a href="#features">Take a closer look <ArrowDown size={16} /></a></div>
  </section>;
}

const questions = [
  { question: "Can I host a webinar as well as a meeting?", answer: "The webinar workspace includes event pages, calendar downloads, attendance exports, chat, Q&A, and polls. Availability depends on webinar access being enabled; email registration also needs a configured email service. The homepage demo uses example content. Cloud recording is currently unavailable." },
  { question: "Do I need to install anything?", answer: "Meetivox runs in your browser. Open a meeting link, check your camera and microphone on Pre-Join, and enter when you’re ready. Camera, microphone, and screen-sharing availability depend on your browser and device permissions." },
  { question: "Can someone join without a Meetivox account?", answer: "Guests can join when the host’s meeting settings allow it. Other meetings require sign-in or host approval. The meeting link takes each person through the appropriate access checks before they enter." },
  { question: "Can we draw together on the whiteboard?", answer: "Yes. The host can present a board, add pages, and give participants permission to draw. Viewers can follow the presenter’s page or explore independently. Boards support text, shapes, images, equations, multiple pages, and image or PDF export." },
  { question: "Are recording and AI summaries available?", answer: "Cloud recording depends on configured recording and storage services. With host consent, a ready cloud recording can be transcribed and summarized automatically using the configured AI providers. Local recording is a separate option on supported browsers; optional offline transcription requires additional setup." },
  { question: "Can I change the layout or spotlight a speaker?", answer: "Choose grid, speaker, or sidebar for your own view. Pin a participant for yourself, or, as host, spotlight a participant for everyone. The meeting preview above lets you try these layouts with example participants." },
  { question: "What happens when I open an invitation?", answer: "You’ll see Pre-Join first. Check the meeting details, choose your devices, and decide whether to enable your camera and microphone. Opening the link does not put you in the call or start a recording." },
];

export default function LandingSections() {
  return <div className={styles.landingSections}>
    <ProductPreview />

    <section className={`${styles.section} ${styles.features}`} id="features" aria-labelledby="features-heading">
      <div className={styles.sectionHeading} data-landing-reveal><p className={styles.eyebrow}>Less friction. More conversation.</p><h2 id="features-heading">Good meetings start<br />with a little space.</h2><p>Space to settle in. To share a thought. To work something out together.</p></div>
      <div className={styles.featureGrid}>
        <article className={`${styles.featureCard} ${styles.lobbyFeature}`} data-landing-reveal>
          <LobbyPreview />
          <div className={styles.featureCopy}><span className={styles.featureNumber}>01 / Before you join</span><h3>Arrive as you are.</h3><p>Check your camera, choose your microphone, and take a breath. You decide when to enter the conversation.</p><Link data-marketing-action="text" href="/meetings">Find your next meeting <ArrowUpRight size={17} /></Link></div>
        </article>
        <article className={`${styles.featureCard} ${styles.collaborationFeature}`} data-landing-reveal>
          <div className={`${styles.featureArt} ${styles.collaborationArt}`} aria-label="Illustration of sharing an idea"><div className={styles.ideaNote}><span>A thought worth sharing</span><strong>What if<br />we tried this?</strong><svg viewBox="0 0 200 24" aria-hidden="true"><path d="M8 13 Q85 0 191 12 M21 20 Q101 9 172 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></div><span className={styles.penBadge}><PenLine size={22} /></span><span className={styles.artAnnotation}>Give your ideas a place to land.</span></div>
          <div className={styles.featureCopy}><span className={styles.featureNumber}>02 / In the moment</span><h3>Show what you mean.</h3><p>Talk face to face, share your screen, or open a whiteboard. Switch between grid, speaker, and sidebar layouts; hosts can spotlight someone for everyone.</p><button data-marketing-action="text" type="button" onClick={() => { document.getElementById("preview-tab-1")?.click(); document.getElementById("preview-tab-1")?.focus(); document.getElementById("product-preview")?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); }}>Explore the board preview <ArrowUpRight size={17} /></button><p className={styles.featureDetail}>On the board: pages, text, images, equations, and export—with drawing permissions managed by the host.</p></div>
        </article>
      </div>
      <div className={styles.workspaceRow} data-landing-reveal><div className={styles.workspaceIcon}><Link2 size={24} /></div><div><span className={styles.featureNumber}>03 / Between conversations</span><h3>A home for what’s next.</h3><p>Find your meetings, share an invitation, and return to your workspace without hunting through tabs.</p></div><Link data-marketing-action="secondary" className={styles.outlineLink} href="/sign-in">Sign in to your workspace <ArrowRight size={17} /></Link></div>
    </section>

    <WebinarSection />

    <section className={`${styles.section} ${styles.recapSection}`} id="recordings-and-recaps" aria-labelledby="recap-heading">
      <div className={styles.sectionHeading} data-landing-reveal><p className={styles.eyebrow}>After the conversation</p><h2 id="recap-heading">Keep the context.<br />Come back to what matters.</h2><p>A place for shared recordings, and a clear look at what’s next for AI meeting notes.</p></div>
      <div className={styles.recapGrid}>
        <article className={styles.recapCard} data-landing-reveal>
          <div className={styles.recordingArt} role="img" aria-label="Illustration of a private recording library, not a playable recording"><div className={styles.recordingArtHeader}><span><Film size={18} /> Recording library</span><span className={styles.previewTag}>Preview</span></div><div className={styles.recordingFrame}><Film size={48} strokeWidth={1.2} /><span>Meeting recording</span><small>Camera, audio, and shared content</small></div><div className={styles.recordingArtFooter}><span><LockKeyhole size={14} /> Private access</span><span>MP4</span></div></div>
          <div className={styles.recapCopy}><span className={styles.featureNumber}>Cloud & local recording</span><h3>A recording with a place to live.</h3><p>Find shared cloud recordings in AI Recap, or use the local recording option on supported browsers. Local files stay on the device where you recorded them.</p><ul className={styles.recapPoints}><li><HardDrive size={18} /> Local recording and device downloads</li><li><LockKeyhole size={18} /> Host-controlled cloud recording access</li></ul><div className={styles.recapNotice}><CircleAlert size={18} /><p>Cloud recording is temporarily unavailable. Local recording is separate and depends on browser support; it does not upload or back up your files.</p></div><Link href="/recordings" data-marketing-action="secondary">Sign in to your recordings <ArrowUpRight size={18} /></Link></div>
        </article>
        <article className={styles.recapCard} data-landing-reveal>
          <div className={styles.summaryArt} role="img" aria-label="Illustrative AI summary format: key points, decisions, and action items. No real meeting content."><div className={styles.summaryPaper}><div className={styles.summaryPaperHeader}><FileText size={22} /><span>Meeting notes</span><span className={styles.previewTag}>Format preview</span></div><div className={styles.summaryOutline}><div><FileText size={17} /><span>Key points</span><i /></div><div><CalendarCheck size={17} /><span>Decisions</span><i /></div><div><ListChecks size={17} /><span>Action items</span><i /></div></div><p>A little clarity for what comes next.</p></div></div>
          <div className={styles.recapCopy}><span className={styles.featureNumber}>AI summaries · Host controlled</span><h3>The next step for meeting notes.</h3><p>Enable a recap for your meeting or webinar. Once the cloud recording is ready, AI can transcribe the conversation and organize key points, decisions, and follow-up actions with source passages to review.</p><ul className={styles.recapPoints}><li><FileText size={18} /> Key points and decisions in one place</li><li><ListChecks size={18} /> A clear view of follow-up actions</li></ul><div className={styles.summaryNotice}><FileText size={18} /><p>Illustrative format. Processing requires host consent, a ready cloud recording, and configured AI providers. Local recording and offline transcription are separate.</p></div><a href="#faq" data-marketing-action="text">See what’s available <ArrowDown size={18} /></a></div>
        </article>
      </div>
    </section>

    <section className={styles.howSection} id="how" aria-labelledby="how-heading"><div className={styles.section}>
      <div className={styles.howHeading} data-landing-reveal><div><p className={styles.eyebrow}>From a link to a conversation</p><h2 id="how-heading">A few steps.<br />You’re together.</h2></div><Link data-marketing-action="text" className={styles.textLink} href="/sign-up">Make room for your next meeting <ArrowUpRight size={18} /></Link></div>
      <ol className={styles.steps}>
        <li data-landing-reveal><span className={styles.stepNumber}>01</span><Link2 size={24} /><h3>Make it a meeting.</h3><p>Start with an instant meeting or put one on the calendar. Send your invitation link.</p></li>
        <li data-landing-reveal><span className={styles.stepNumber}>02</span><Headphones size={24} /><h3>Get comfortable.</h3><p>Check your devices in Pre-Join. Choose how you want to be seen and heard.</p></li>
        <li data-landing-reveal><span className={styles.stepNumber}>03</span><Users size={24} /><h3>Take it from here.</h3><p>Join the call, exchange ideas, and open the board when words need a little help.</p></li>
      </ol>
    </div></section>

    <section className={`${styles.section} ${styles.privacy}`} id="privacy" data-landing-reveal aria-labelledby="privacy-heading"><div className={styles.privacyVisual} aria-hidden="true"><div className={styles.lockOrbit}><LockKeyhole size={38} strokeWidth={1.5} /></div><span><ShieldCheck size={16} /> Your meeting. Your invitation.</span></div><div><p className={styles.eyebrow}>Thoughtful about access</p><h2 id="privacy-heading">An open conversation.<br />A considered guest list.</h2><p className={styles.privacyDescription}>You choose who gets a seat at the table. Meeting access and whiteboard editing follow the host’s settings.</p><ul><li><Check size={17} /> Sign-in and guest access checks before joining</li><li><Check size={17} /> Host approval when a waiting room is enabled</li><li><Check size={17} /> Permission to view, permission to draw</li></ul></div></section>

    <section className={`${styles.section} ${styles.faq}`} id="faq" data-landing-reveal aria-labelledby="faq-heading"><div><p className={styles.eyebrow}>A few things to know</p><h2 id="faq-heading">Before you<br />say hello.</h2><p>Clear answers, so you can<br />get on with your meeting.</p></div><div className={styles.questions}>{questions.map(({ question, answer }) => <details key={question}><summary>{question}<Plus size={20} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div></section>

    <section className={`${styles.section} ${styles.finalCta}`} data-landing-reveal aria-labelledby="get-started-heading"><div className={styles.ctaSymbol} aria-hidden="true"><Video size={28} /></div><p className={styles.eyebrow}>See you in Meetivox</p><h2 id="get-started-heading">Good things begin<br />with a conversation.</h2><p>Bring your people. Make a little room.</p><div className={styles.ctaActions}><Link data-marketing-action="light" href="/sign-up">Get started <ArrowRight size={18} /></Link><Link data-marketing-action="on-dark" href="/sign-in">Log in <ArrowUpRight size={18} /></Link></div></section>
  </div>;
}
