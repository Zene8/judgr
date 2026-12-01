import { connection } from "next/server";
import { PrivacyAccountForm } from "@/components/PrivacyAccountForm";

export const instant = false;

export default async function PrivacyPage() {
  await connection();
  const operator = process.env.PRIVACY_OPERATOR;
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  const retention = process.env.PRIVACY_RETENTION;
  const providers = process.env.PRIVACY_PROVIDERS;
  const missing = "Not yet configured — contact the event organizer before submitting data.";

  return (
    <article className="mx-auto max-w-3xl space-y-5 text-sm leading-6 text-neutral-700">
      <h1 className="text-4xl font-display font-normal tracking-tight text-ink">Privacy notice</h1>
      <p>Operator: {operator || missing}</p>
      <p>Privacy contact: {contact ? <a className="underline" href={`mailto:${contact}`}>{contact}</a> : missing}</p>
      <h2 className="text-lg font-bold text-neutral-950">Information and purposes</h2>
      <p>Lawful bases for processing: {process.env.PRIVACY_LAWFUL_BASES || missing}</p>
      <p>Judgr collects account information, project submissions, uploaded files (code archives, demo videos, presentations and photos), team names and contact details, judging scores, comments and, where used, interview responses. The event organizer uses these to operate the event, assess projects, communicate with participants and publish results. A session cookie keeps you signed in.</p>
      <p>Project details, team names, submissions, uploaded files and judging information are visible to visitors when the submitter opts in to public display. Do not include confidential or sensitive personal information in project content. Contact email addresses are removed from public submission responses, but other fields may identify people.</p>
      <h2 className="text-lg font-bold text-neutral-950">AI and service providers</h2>
      <p>Depending on the event settings, submission content may be sent to AI providers for interviews or scoring, and text may be sent to a voice provider. External project links may also be accessed. AI scores may influence rankings; ask the organizer about human review and how to challenge a result.</p>
      <p>Hosting, storage and other providers and their locations: {providers || missing}</p>
      <h2 className="text-lg font-bold text-neutral-950">Retention and your choices</h2>
      <p><a className="underline" href="/api/privacy/export">Download your account and submission summary</a> while signed in. Contact the organizer for a fuller copy, corrections, or deletion.</p>
      <PrivacyAccountForm />
      <p>Submissions without a retention opt-out are scheduled for deletion after the event ends plus 24 hours; processing runs hourly and may be delayed by service failures. The opt-out applies to the whole team submission. Uploaded files are stored with the event data and deleted when their submission is deleted; uploads never attached to a submission are scheduled for deletion after 24 hours. Accounts, backups, exports and provider copies have separate retention: {retention || missing}</p>
      <p>Contact the privacy contact to request access, correction, deletion or restriction, to object to processing, or to withdraw consent where processing relies on it. These rights are subject to applicable conditions. You may also complain to your data protection regulator, such as the UK Information Commissioner’s Office or your relevant EU supervisory authority.</p>
      <p>If you provide information about teammates, share this notice with them first. The organizer should provide them the notice directly when required.</p>
    </article>
  );
}
