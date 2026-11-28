import { MAX_PHOTOS, parseGitHubRepo, uploadIdFromRef } from "./upload-rules";
import { z } from "zod";
import type { HackathonConfig } from "./types";

const reqEnum = z.enum(["required", "optional", "disabled"]);

const criterionSchema = z.object({
  id: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(400),
  weight: z.number().min(1).max(100),
  aiPromptGuidance: z.string().trim().max(500),
});

const weightsSumTo100 = (items: { weight: number }[]) =>
  items.reduce((sum, c) => sum + c.weight, 0) === 100;

export const hackathonUpdateSchema = z.object({
  title: z.string().trim().min(2).max(120),
  tagline: z.string().trim().min(2).max(200),
  description: z.string().trim().min(10).max(4000),
  briefUrl: z.string().refine((v) => !v || !!uploadIdFromRef(v)).optional(),
  prizesSummary: z.string().trim().max(1000).default(""),
  rulesSummary: z.string().trim().max(2000).default(""),
  stage: z.enum(["submissions", "ai_interview", "judging", "completed"]),
  demoSessionInstructions: z.string().trim().max(2000).optional(),
  endsAt: z.iso.datetime().nullable().optional(),
  judgingMode: z.enum([
    "ai_only",
    "ai_summary",
    "ai_co_judge",
    "ai_plus_human",
    "ai_prefilter",
    "human_only",
  ]),
  requiredJudgesPerProject: z.number().int().min(0).max(20),
  aiWeightPercent: z.number().min(0).max(100),
  aiFilterBottomPercent: z.number().int().min(0).max(95).default(50),
  globalAiPrompt: z.string().trim().max(2000),
  winnersAnnounced: z.boolean().default(false),
  promoted: z.boolean().default(false),
  requirements: z.object({
    codeRepo: reqEnum,
    demoVideo: reqEnum,
    markdownBlurb: reqEnum,
    presentation: reqEnum,
    photos: reqEnum,
    standardInfo: reqEnum,
  }),
  platformConfig: z.object({
    enabled: z.boolean(),
    required: z.boolean(),
    label: z.string().trim().min(1).max(60),
    options: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  }),
  aiCapabilities: z.object({
    codeScanning: z.boolean(),
    markdownScanning: z.boolean(),
    photoAnalysis: z.boolean(),
    videoAnalysis: z.boolean(),
    presentationAnalysis: z.boolean(),
    qaInterview: z.boolean(),
  }),
  customFields: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(120),
        type: z.enum([
          "short_text",
          "long_text",
          "number",
          "url",
          "select",
          "checkbox",
        ]),
        required: z.boolean(),
        placeholder: z.string().trim().max(120).optional(),
        options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
      })
    )
    .max(25)
    .default([]),
  criteria: z
    .array(criterionSchema)
    .min(1)
    .max(10)
    .refine(weightsSumTo100, {
      message: "Criteria weights must sum to exactly 100%",
    }),
  challenges: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(60),
        name: z.string().trim().min(1, "Every challenge needs a name").max(80),
        description: z.string().trim().max(1000).default(""),
        briefUrl: z.string().refine((v) => !v || !!uploadIdFromRef(v)).optional(),
        prize: z.string().trim().max(200).default(""),
        aiJudgingEnabled: z.boolean().default(true),
        criteria: z
          .array(criterionSchema)
          .max(10)
          .refine((items) => items.length === 0 || weightsSumTo100(items), {
            message: "Each challenge rubric must sum to exactly 100%",
          })
          .default([]),
      })
    )
    .max(10)
    .default([]),
}).superRefine((config, ctx) => {
  const challengeIds = config.challenges.map((c) => c.id);
  const criterionIds = [
    ...config.criteria,
    ...config.challenges.flatMap((c) => c.criteria),
  ].map((c) => c.id);
  for (const ids of [challengeIds, criterionIds]) {
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Challenge and criterion ids must be unique",
      });
    }
  }
});

export function buildSubmissionSchema(config: HackathonConfig) {
  // Files arrive as references to finished uploads; ownership is checked on submit.
  const uploadedFile = (label: string) =>
    z
      .string({ error: `${label} upload is required` })
      .refine((value) => uploadIdFromRef(value) !== null, `${label} upload is required`);
  const optionalUpload = (label: string) =>
    z
      .union([uploadedFile(label), z.literal(""), z.null()])
      .optional()
      .transform((value) => value || null);

  const codeSource = z
    .string({ error: "A code .zip or GitHub link is required" })
    .trim()
    .max(500)
    .refine(
      (value) => uploadIdFromRef(value) !== null || parseGitHubRepo(value) !== null,
      "Upload a .zip file or use a link like https://github.com/owner/repo"
    );

  const codeRepoSchema =
    config.requirements.codeRepo === "required"
      ? codeSource
      : z
          .union([z.literal(""), z.null(), codeSource])
          .optional()
          .transform((value) => value || null);

  const demoVideoSchema =
    config.requirements.demoVideo === "required"
      ? uploadedFile("Demo video")
      : optionalUpload("Demo video");

  const presentationSchema =
    config.requirements.presentation === "required"
      ? uploadedFile("Presentation")
      : optionalUpload("Presentation");

  const photoList = z.array(uploadedFile("Photo")).max(MAX_PHOTOS);
  const photosSchema =
    config.requirements.photos === "required"
      ? photoList.min(1, "At least 1 project photo is required")
      : photoList.default([]);

  const markdownSchema =
    config.requirements.markdownBlurb === "required"
      ? z
          .string()
          .trim()
          .min(40, "Markdown blurb must be at least 40 characters")
          .max(12000, "Markdown blurb is too long")
      : z
          .union([z.string().trim().max(12000), z.literal(""), z.null(), z.undefined()])
          .transform((v) => (v && v.length > 0 ? v : null));

  const platformSchema = !config.platformConfig.enabled
    ? z.any().transform(() => null)
    : config.platformConfig.required
      ? z
          .string()
          .trim()
          .refine((val) => config.platformConfig.options.includes(val), {
            message: `Please select a valid ${config.platformConfig.label}`,
          })
      : z
          .union([z.string().trim(), z.null()])
          .optional()
          .transform((v) => (v && v.length > 0 ? v : null))
          .refine(
            (val) =>
              val === null || config.platformConfig.options.includes(val),
            {
              message: `Invalid ${config.platformConfig.label} option`,
            }
          );

  const stdRequired = config.requirements.standardInfo === "required";

  return z.object({
    publicDisplay: z.boolean().default(false),
    retainAfterEvent: z.boolean().default(false),
    projectTitle: z.string().trim().min(2, "Project title is required").max(120),
    tagline: stdRequired
      ? z.string().trim().min(5, "Tagline is required").max(200)
      : z.string().trim().max(200).default(""),
    teamName: stdRequired
      ? z.string().trim().min(2, "Team name is required").max(80)
      : z.string().trim().max(80).default("Solo"),
    teamMembers: stdRequired
      ? z
          .array(z.string().trim().min(1).max(80))
          .min(1, "At least one team member is required")
          .max(10)
      : z.array(z.string().trim().min(1).max(80)).max(10).default([]),
    teamRoster: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          email: z.union([z.string().trim().email(), z.literal("")]).optional(),
        })
      )
      .max(10)
      .optional(),
    builtWith: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    contactEmail: z.string().trim().email("Valid contact email is required").max(150),
    platformSelected: platformSchema,
    codeRepoUrl:
      config.requirements.codeRepo === "disabled"
        ? z.any().transform(() => null)
        : codeRepoSchema,
    demoVideoUrl:
      config.requirements.demoVideo === "disabled"
        ? z.any().transform(() => null)
        : demoVideoSchema,
    presentationUrl:
      config.requirements.presentation === "disabled"
        ? z.any().transform(() => null)
        : presentationSchema,
    photoUrls:
      config.requirements.photos === "disabled"
        ? z.any().transform(() => [] as string[])
        : photosSchema,
    markdownBlurb:
      config.requirements.markdownBlurb === "disabled"
        ? z.any().transform(() => null)
        : markdownSchema,
    customFieldResponses: z
      .record(z.string(), z.union([z.string().max(4000), z.boolean()]))
      .default({})
      .superRefine((responses, ctx) => {
        for (const field of config.customFields ?? []) {
          const val = responses[field.id];
          if (field.required) {
            if (field.type === "checkbox") {
              if (val !== true) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  message: `"${field.label}" must be checked`,
                });
              }
            } else if (
              val === undefined ||
              val === null ||
              String(val).trim().length === 0
            ) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `"${field.label}" is required`,
              });
            }
          }
          if (field.type === "url" && val && String(val).trim().length > 0) {
            try {
              const u = new URL(String(val).trim());
              if (u.protocol !== "http:" && u.protocol !== "https:") {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  message: `"${field.label}" must be http:// or https://`,
                });
              }
            } catch {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `"${field.label}" must be a valid URL`,
              });
            }
          }
        }
      }),
    challengeIds: z
      .array(
        z
          .string()
          .refine((id) => (config.challenges ?? []).some((c) => c.id === id), {
            message: "Unknown challenge selected",
          })
      )
      .max(10)
      .default([])
      .transform((ids) => Array.from(new Set(ids))),
    dataConsentAccepted: z.literal(true, {
      message: "You must accept the data protection notice to submit",
    }),
  });
}

export const interviewAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        id: z.string().min(1),
        answer: z
          .string()
          .trim()
          .min(5, "Please provide a meaningful answer (at least 5 characters)")
          .max(4000),
      })
    )
    .min(3).max(5),
});

export const judgeScoreSchema = z.object({
  judgeName: z.string().trim().min(2).max(80),
  comments: z.string().trim().max(2000).default(""),
  criterionScores: z
    .array(
      z.object({
        criterionId: z.string().min(1),
        score: z.number().min(0).max(10),
      })
    )
    .min(1),
});

export const winnerAssignSchema = z.object({
  winnerAward: z.string().trim().max(80).nullable(),
  challengeId: z.string().min(1),
});
