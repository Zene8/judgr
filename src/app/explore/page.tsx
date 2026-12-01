import type { Metadata } from "next";
import { HackathonIndex } from "@/components/HackathonCards";

export const metadata: Metadata = { title: "Explore hackathons" };

export default function ExplorePage() {
  return <HackathonIndex mode="hub" />;
}
