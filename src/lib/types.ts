export type FieldRequirement = "required" | "optional" | "disabled";

export type HackathonStage =
  | "submissions"
  | "ai_interview"
  | "judging"
  | "completed";

export type JudgingMode =
  | "ai_only"
  | "ai_summary"
  | "ai_co_judge"
  | "ai_plus_human"
  | "ai_prefilter"
  | "human_only";

export type CustomFieldType =
  | "short_text"
  | "long_text"
  | "number"
  | "url"
  | "select"
  | "checkbox";

export interface CustomFormField {
  id: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface JudgingCriterion {
  id: string;
  name: string;
  description: string;
  weight: number; // 0-100, sum across criteria must equal 100
  aiPromptGuidance: string;
}

export interface PlatformConfig {
  enabled: boolean;
  required: boolean;
  label: string;
  options: string[];
}

export interface SubmissionRequirements {
  codeRepo: FieldRequirement;
  demoVideo: FieldRequirement;
  markdownBlurb: FieldRequirement;
  presentation: FieldRequirement;
  photos: FieldRequirement;
  standardInfo: FieldRequirement;
}

export interface AiCapabilitiesConfig {
  codeScanning: boolean;
  markdownScanning: boolean;
  photoAnalysis: boolean;
  videoAnalysis: boolean;
  presentationAnalysis: boolean;
  qaInterview: boolean;
}

export interface OrganizerInvite {
  code: string;
  email: string;
  invitedBy: string;
  status: "pending" | "accepted";
  createdAt: string;
}

/** An opt-in track within a hackathon, e.g. a sponsor challenge. */
export interface Challenge {
  id: string;
  name: string;
  description: string;
  prize: string;
  briefUrl?: string;
  aiJudgingEnabled?: boolean; // default true; false = human-only judging for this challenge
  criteria: JudgingCriterion[]; // empty = ranked by overall score; otherwise weights sum to 100
}

export interface HackathonConfig {
  id: string;
  title: string;
  tagline: string;
  description: string;
  prizesSummary: string;
  briefUrl?: string;
  rulesSummary: string;
  stage: HackathonStage;
  completedAt?: string | null;
  demoSessionInstructions?: string;
  endsAt?: string | null;
  judgingMode: JudgingMode;
  requiredJudgesPerProject: number;
  aiWeightPercent: number; // 0-100 (used when judgingMode === "ai_plus_human")
  shortlist?: { filteredIds: string[]; cutoff: number | null; percent: number };
  aiFilterBottomPercent?: number; // 0-95 (used when judgingMode === "ai_prefilter")
  globalAiPrompt: string;
  winnersAnnounced: boolean;
  promoted?: boolean;
  organizerEmails?: string[];
  organizerIds?: string[];
  invites?: OrganizerInvite[];
  /** Per-event judge access code. Only organizers of the event may see it. */
  judgeCode?: string;
  requirements: SubmissionRequirements;
  platformConfig: PlatformConfig;
  aiCapabilities: AiCapabilitiesConfig;
  customFields?: CustomFormField[];
  criteria: JudgingCriterion[];
  challenges?: Challenge[];
  updatedAt: string;
}

export interface InterviewQuestion {
  id: string;
  question: string;
  criterionFocus: string;
  answer: string;
  answeredAt: string | null;
}

export interface CriterionEvaluation {
  criterionId: string;
  criterionName: string;
  score: number; // 0-10
  weight: number;
  weightedScore: number;
  rationale: string;
}

export interface AiEvaluation {
  overallScore: number | null; // null for a summary-only review
  summary: string;
  codeSummary?: string;
  strengths?: string[];
  concerns?: string[];
  scannedArtifacts: string[];
  criterionScores: CriterionEvaluation[];
  evaluatedAt: string;
  provider: "gemini" | "openai" | "heuristic";
  modelUsed?: string;
}

export interface JudgeCriterionScore {
  criterionId: string;
  score: number; // 0-10
}

export interface JudgeScore {
  id: string;
  judgeName: string;
  organizerJudgeId?: string;
  criterionScores: JudgeCriterionScore[];
  overallScore: number; // 0-100 weighted
  comments: string;
  submittedAt: string;
}

export interface TeamMemberInfo {
  name: string;
  email?: string; // Redacted in public DTOs
}

export interface DemoRecording {
  id: string;
  recordedBy: string;
  consentAt: string;
  transcript: string | null;
}

export interface Submission {
  demoRecordings?: DemoRecording[];
  id: string;
  ownerId?: string;
  publicDisplay?: boolean;
  retainAfterEvent?: boolean;
  hackathonId: string;
  projectTitle: string;
  tagline: string;
  teamName: string;
  teamMembers: string[];
  teamRoster?: TeamMemberInfo[];
  builtWith: string[];
  contactEmail: string; // Redacted in public DTOs
  platformSelected: string | null;
  codeRepoUrl: string | null;
  demoVideoUrl: string | null;
  presentationUrl: string | null;
  photoUrls: string[];
  markdownBlurb: string | null;
  customFieldResponses?: Record<string, string | boolean>;
  challengeIds?: string[];
  challengeAwards?: Record<string, string>; // keyed by challenge id
  dataConsentAccepted: boolean;
  consentTimestamp: string;
  interview: {
    reviewFailedAt?: string;
    status: "pending" | "questions_ready" | "completed";
    questions: InterviewQuestion[];
    aiEvaluation: AiEvaluation | null;
  };
  humanScores: JudgeScore[];
  recusedIds?: string[];
  panelDecision?: { note: string; ballotIds: string[] };
  organizerJudgeIds?: string[];
  finalBlendedScore: number | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicSubmission = Omit<Submission, "contactEmail" | "teamRoster" | "ownerId"> & {
  contactEmailMasked?: string;
  teamRosterPublic?: { name: string; emailMasked?: string }[];
};

export type UserRole = "organizer" | "participant" | "judge" | "public";

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: "organizer" | "participant" | "judge";
  passwordHash: string;
  createdAt: string;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** Judge sessions from an event access code are scoped to that event. */
  eventId?: string;
  /** Fingerprint of the access code used; rotating the code revokes the session. */
  judgeKey?: string;
}
