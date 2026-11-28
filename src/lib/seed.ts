import type { HackathonConfig, Submission } from "./types";

/**
 * Clean template used only when an organizer creates a new hackathon.
 * No fake hackathons or submissions are pre-seeded on startup.
 */
export const HACKATHON_TEMPLATE: Omit<
  HackathonConfig,
  "id" | "title" | "tagline" | "updatedAt"
> = {
  description: "",
  prizesSummary: "",
  rulesSummary: "",
  stage: "submissions",
  judgingMode: "ai_plus_human",
  requiredJudgesPerProject: 1,
  aiWeightPercent: 40,
  aiFilterBottomPercent: 50,
  globalAiPrompt:
    "Evaluate submissions fairly against the weighted rubric. Probe for real implementation depth and user impact.",
  winnersAnnounced: false,
  promoted: false,
  organizerEmails: [],
  invites: [],
  requirements: {
    codeRepo: "required",
    demoVideo: "optional",
    markdownBlurb: "required",
    presentation: "optional",
    photos: "optional",
    standardInfo: "required",
  },
  platformConfig: {
    enabled: true,
    required: false,
    label: "Platform",
    options: ["Web", "Mobile", "AI / Agents", "CLI / DevTools", "Hardware"],
  },
  aiCapabilities: {
    codeScanning: true,
    markdownScanning: true,
    photoAnalysis: true,
    videoAnalysis: true,
    presentationAnalysis: true,
    qaInterview: true,
  },
  customFields: [],
  criteria: [
    {
      id: "innovation",
      name: "Innovation",
      description: "Originality of the idea and problem framing.",
      weight: 30,
      aiPromptGuidance: "",
    },
    {
      id: "technical",
      name: "Technical Execution",
      description: "Engineering quality, architecture, and reliability.",
      weight: 30,
      aiPromptGuidance: "",
    },
    {
      id: "impact",
      name: "Impact",
      description: "Real-world usefulness and clarity of user need.",
      weight: 25,
      aiPromptGuidance: "",
    },
    {
      id: "design",
      name: "Design & Polish",
      description: "Usability, clarity, and demo quality.",
      weight: 15,
      aiPromptGuidance: "",
    },
  ],
};

export const DEFAULT_SUBMISSIONS: Submission[] = [];
