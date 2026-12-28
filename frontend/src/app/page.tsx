import type { Metadata } from "next";
import HeroSection from "@/components/landing/HeroSection";
import LandingCanvas from "@/components/landing/LandingCanvas";
import LandingSections from "@/components/landing/LandingSections";
import LandingMotion from "@/components/landing/LandingMotion";

export const metadata: Metadata = {
  title: "Meetivox | Make room for a conversation",
  description: "Meet in your browser, check your devices before joining, and work through ideas on a shared whiteboard. A little space to connect and think together.",
};

export default function HomePage() {
  return <div className="landing-page">
    <LandingCanvas />
    <LandingMotion />
    <div className="landing-content">
    <HeroSection />
    <LandingSections />
    </div>
  </div>;
}
