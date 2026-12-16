import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PasswordForm } from "@/components/PasswordForm";

export default async function ResetPassword() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/forgot?expired=1"); // no valid recovery session: the link expired or was already used
  return (
    <main className="page mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6"><div>
      <h1 className="gold-text mb-1 text-3xl font-bold"><span className="egg">🥚</span> New password</h1>
      <p className="mb-6 text-sm text-stone-500">Choose a new password for {user.email}.</p>
      <PasswordForm redirectTo="/dashboard" />
    </div></main>
  );
}
