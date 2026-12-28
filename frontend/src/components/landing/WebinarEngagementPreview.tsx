"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { MessageSquare, MessageCircleQuestion, BarChart3, ArrowUp, Check } from "lucide-react";
import styles from "./WebinarLanding.module.css";

const tabs = [
  { label: "Chat", icon: MessageSquare },
  { label: "Q&A", icon: MessageCircleQuestion },
  { label: "Polls", icon: BarChart3 },
];
const options = ["Sketch the idea", "Talk through an example", "See a presentation"];

/** A local-only illustration. No service, participant, or vote is created. */
export default function WebinarEngagementPreview() {
  const [tab, setTab] = useState(0);
  const [voted, setVoted] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "Home" ? 0 : event.key === "End" ? 2
      : event.key === "ArrowRight" ? (index + 1) % 3 : event.key === "ArrowLeft" ? (index + 2) % 3 : null;
    if (next === null) return;
    event.preventDefault(); setTab(next); buttons.current[next]?.focus();
  }
  return <div className={styles.conversationDemo}>
    <div className={styles.conversationHeading}><strong>Conversation</strong><span>Example content</span></div>
    <div className={styles.conversationTabs} role="tablist" aria-label="Example audience conversation">{tabs.map(({ label, icon: Icon }, index) =>
      <button key={label} ref={node => { buttons.current[index] = node; }} type="button" role="tab" id={`audience-demo-tab-${index}`} aria-controls="audience-demo-panel" aria-selected={tab === index} tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)} onKeyDown={event => onKey(event, index)}><Icon size={16} aria-hidden="true" />{label}</button>)}</div>
    <div className={styles.conversationContent} role="tabpanel" id="audience-demo-panel" aria-labelledby={`audience-demo-tab-${tab}`} tabIndex={0}>
      {tab === 0 && <div className={styles.demoMessages}><article><span>Alex · Host</span><p>Welcome. Share an idea or ask a question as we go.</p></article><article><span>Sam · Attendee</span><p>Could we work through an example together?</p></article></div>}
      {tab === 1 && <article className={styles.demoQuestion}><span>Sam · Example question</span><h3>How would you turn this sketch into a next step?</h3><div className={styles.demoQuestionActions}><button type="button" aria-pressed={voted} onClick={() => setVoted(value => !value)}><ArrowUp size={16} aria-hidden="true" />{voted ? "Upvoted · 1" : "Upvote · 0"}</button><button type="button" aria-pressed={answered} onClick={() => setAnswered(value => !value)}><Check size={16} aria-hidden="true" />{answered ? "Reopen question" : "Mark answered"}</button></div><p role="status">{answered ? "Marked answered in this demo." : "Try upvoting or marking the question answered as a host."}</p></article>}
      {tab === 2 && <div className={styles.demoPoll}><h3>What should we explore next?</h3><div role="group" aria-label="Example poll choices">{options.map((option, index) => <button key={option} type="button" aria-pressed={choice === index} onClick={() => setChoice(index)}><span>{option}</span>{choice === index && <Check size={16} aria-hidden="true" />}</button>)}</div><p role="status">{choice === null ? "Try a choice. This is an example poll." : `Demo choice: ${options[choice]}. No vote was submitted.`}</p></div>}
    </div>
  </div>;
}
