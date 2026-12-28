import Image from "next/image";
import Link from "next/link";
import { ArrowUp } from "lucide-react";
import styles from "./Footer.module.css";

// Add destinations here only after their pages or sections exist.
const groups = [
  { title: "Product", links: [
    { label: "Meetings & whiteboards", href: "/#workspace-preview" },
    { label: "Features", href: "/#features" },
    { label: "Webinars", href: "/#webinars" },
    { label: "Recordings & transcripts", href: "/#recordings-and-recaps" },
  ] },
  { title: "Resources", links: [
    { label: "How it works", href: "/#how" },
    { label: "Frequently asked questions", href: "/#faq" },
    { label: "Access & privacy", href: "/#privacy" },
    { label: "Webinar privacy", href: "/webinar/privacy" },
  ] },
  { title: "Your account", links: [
    { label: "Create an account", href: "/sign-up" },
    { label: "Log in", href: "/sign-in" },
  ] },
];

export default function Footer() {
  return <footer className={styles.footer} aria-label="Meetivox footer">
    <div className={styles.container}>
      <div className={styles.grid}>
        <div className={styles.brand}>
          <Link href="/" aria-label="Meetivox home" className={styles.logoLink}><Image src="/logo.svg" alt="" width={28} height={28} className={styles.logo} /><span>Meetivox</span></Link>
          <p className={styles.description}>Video meetings and shared whiteboards, in one workspace.</p>
        </div>
        <nav className={styles.navigation} aria-label="Footer navigation">
          {groups.map(group => <div key={group.title}><h2>{group.title}</h2><ul>{group.links.map(link => <li key={link.href}><Link className={styles.link} href={link.href}>{link.label}</Link></li>)}</ul></div>)}
        </nav>
      </div>
      <div className={styles.information}>
        <p>{"\u00A9"} {new Date().getFullYear()} Meetivox. All rights reserved.</p>
        <div className={styles.controls}>
          <a href="#page-top" className={styles.link}>Back to top <ArrowUp size={16} aria-hidden="true" /></a>
        </div>
      </div>
      <div className={styles.wordmarkClip} aria-hidden="true" inert><span className={styles.wordmark}>Meetivox</span></div>
    </div>
  </footer>;
}
