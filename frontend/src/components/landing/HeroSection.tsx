"use client";
import Link from "next/link";
import { ArrowRight, ArrowDown } from "lucide-react";
import styles from "./HeroSection.module.css";

export default function HeroSection() {
  return (
    <section className={styles.hero} aria-labelledby="hero-heading">
      <div className={styles.content} data-hero-reading data-landing-reveal>
        <p className={styles.badge}><strong>Meetivox</strong><span>Meet with clarity</span></p>
        <h1 id="hero-heading" className={styles.heading}><span>Stay in the conversation.</span>{" "}<span>Keep the important moments.</span></h1>
        <p className={styles.description}>A space for video meetings, shared whiteboards, and clearer conversations—built to help you connect and work through ideas together.</p>
        <div className={styles.actions} data-hero-cta><Link data-marketing-action="primary" href="/sign-up" className={styles.primary}>Get started<ArrowRight size={20} aria-hidden="true" /></Link><a data-marketing-action="secondary" className={styles.secondary} href="#workspace-preview">Explore the workspace <ArrowDown size={20} aria-hidden="true" /></a></div>
      </div>
    </section>
  );
}
