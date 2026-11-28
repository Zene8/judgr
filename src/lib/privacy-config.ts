export function privacyConfigurationReady(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  return [
    process.env.PRIVACY_OPERATOR,
    process.env.PRIVACY_CONTACT_EMAIL,
    process.env.PRIVACY_RETENTION,
    process.env.PRIVACY_PROVIDERS,
    process.env.PRIVACY_LAWFUL_BASES,
    process.env.DATABASE_URL,
    process.env.AUTH_SECRET,
    process.env.CRON_SECRET,
  ].every((value) => Boolean(value?.trim()));
}
