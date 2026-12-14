export default function Page() {
  const hasSupabaseConfig = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  const status = hasSupabaseConfig
    ? "Supabase public configuration is present."
    : "Supabase is not configured; the static form remains available.";

  return (
    <main>
      <h1>Canada Work Opportunity Demo</h1>
      <p>{status}</p>
      <p>The production form is served from the static index.html entrypoint.</p>
    </main>
  );
}
