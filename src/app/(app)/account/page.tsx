import { getCtx } from "@/lib/ctx";
import { PasswordForm } from "@/components/PasswordForm";

export default async function Account() {
  const { user, role, bizName } = await getCtx();
  return (
    <div className="max-w-md"><h1 className="mb-1 text-xl font-bold">My account</h1>
      <div className="card mb-4 text-sm"><div className="label">Signed in as</div><div className="font-medium">{user.email}</div><div className="mt-1 capitalize text-stone-500">{role} · {bizName}</div></div>
      <h2 className="mb-2 font-semibold">Change password</h2><PasswordForm />
      <p className="mt-3 text-xs text-stone-500">Forgot it instead? Sign out and use "Forgot password?" on the sign-in page.</p></div>
  );
}
