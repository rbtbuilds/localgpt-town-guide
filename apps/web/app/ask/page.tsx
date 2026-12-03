import type { Metadata } from "next";
import { AskClient } from "./ask-client";

export const metadata: Metadata = {
  title: "Ask LocalGPT -- Weymouth",
  description:
    "Ask about Weymouth's beaches, landmarks, tides and weather. Answers cite their sources.",
};

export default function AskPage() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-12 pt-12 sm:px-6">
      <div className="mb-8 max-w-2xl">
        <p className="text-xs uppercase tracking-[0.22em] text-slate">
          LocalGPT
        </p>
        <h1 className="mt-2 text-balance font-display text-[2rem] leading-tight text-harbour-navy sm:text-5xl">
          Ask Weymouth anything.
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate">
          Beaches, landmarks, getting around, tides and weather — answered
          from a small guide corpus and live data tools, with sources. It only
          knows the town.
        </p>
      </div>
      <AskClient />
    </section>
  );
}
