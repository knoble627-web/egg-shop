"use client";
import { useFormStatus } from "react-dom";
export function SubmitButton({ children, className = "btn w-full" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending}>{pending ? "Please wait..." : children}</button>;
}
