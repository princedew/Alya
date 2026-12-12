"use client";

import { useMutation } from "@tanstack/react-query";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, AudioLines, Eye, EyeOff } from "lucide-react";
import { type FormEvent } from "react";
import { useAuthUi } from "@/store/auth-ui";

type Mode = "signin" | "signup";

async function submitCredentials(input: { mode: Mode; email: string; password: string; name: string }) {
  if (input.mode === "signup") {
    const response = await fetch("/api/register", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: input.email, password: input.password, name: input.name }),
    });
    if (!response.ok) {
      const data: { error?: string } = await response.json().catch(() => ({}));
      throw new Error(data.error ?? "Could not create account");
    }
  }
  const result = await signIn("credentials", { email: input.email, password: input.password, redirect: false });
  if (!result || result.error) throw new Error(input.mode === "signup" ? "Account created. Please log in." : "Invalid email or password");
}

export default function AuthForm({ mode, destination, oauthError, googleEnabled, githubEnabled }: { mode: Mode; destination: string; oauthError: boolean; googleEnabled: boolean; githubEnabled: boolean }) {
  const router = useRouter();
  const isSignUp = mode === "signup";
  const showPassword = useAuthUi((state) => state.showPassword);
  const togglePassword = useAuthUi((state) => state.togglePassword);
  const resetPasswordVisibility = useAuthUi((state) => state.resetPasswordVisibility);
  const mutation = useMutation({
    mutationFn: submitCredentials,
    onSuccess: () => { resetPasswordVisibility(); router.push(destination); router.refresh(); },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    mutation.mutate({ mode, email: String(values.get("email") ?? ""), password: String(values.get("password") ?? ""), name: String(values.get("name") ?? "user") });
  }

  return (
    <main className="auth-page">
      <section className="auth-story" aria-labelledby="auth-story-title">
        <Link href="/" className="auth-brand"><span className="auth-brand-mark"><AudioLines size={17} /></span>Vela</Link>
        <div className="auth-story-light" aria-hidden="true" />
        <div className="auth-story-copy"><p className="auth-story-index">Live voice companions</p><h1 id="auth-story-title">Every voice<br />has a story.</h1><p>Make room for a conversation that moves at your pace.</p></div>
        <div className="auth-story-bottom"><span className="auth-story-line" /><span>Vela / Voice in motion</span></div>
      </section>
      <section className="auth-form-side" aria-labelledby="auth-form-title">
        <div className="auth-form-wrap">
          <Link href="/" className="auth-back">Back to home</Link>
          <div className="auth-heading">
            <p>{isSignUp ? "Start a new conversation" : "Welcome back"}</p>
            <h2 id="auth-form-title">{isSignUp ? "Create your account" : "Log in to Vela"}</h2>
            <span>{isSignUp ? "Already have an account?" : "New to Vela?"} <Link href={`/auth?mode=${isSignUp ? "signin" : "signup"}&next=${encodeURIComponent(destination)}`}>{isSignUp ? "Log in" : "Create an account"}</Link></span>
          </div>
          <form onSubmit={handleSubmit} className="auth-form">
            {isSignUp && <><label htmlFor="name">Your name</label><input required type="text" id="name" name="name" autoComplete="name" maxLength={20} placeholder="How should we call you?" /></>}
            <label htmlFor="email">Email address</label>
            <input required type="email" id="email" name="email" autoComplete="email" placeholder="you@example.com" />
            <label htmlFor="password">Password</label>
            <div className="auth-password">
              <input required type={showPassword ? "text" : "password"} id="password" name="password" autoComplete={isSignUp ? "new-password" : "current-password"} placeholder={isSignUp ? "At least 12 characters" : "Your password"} minLength={isSignUp ? 12 : 1} maxLength={1024} />
              <button type="button" onClick={togglePassword} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
            {(mutation.error || oauthError) && <p className="auth-error" role="alert">{mutation.error?.message ?? "Could not sign in with that provider. Try another method."}</p>}
            <button type="submit" disabled={mutation.isPending} className="auth-submit">{mutation.isPending ? "Please wait…" : isSignUp ? "Create account" : "Log in"}<ArrowUpRight size={18} /></button>
          </form>
          {(googleEnabled || githubEnabled) && <div className="auth-social">
            <p>Or continue with</p>
            <div>
              {googleEnabled && <button type="button" onClick={() => signIn("google", { callbackUrl: destination })}><span className="auth-google-g">G</span>Google</button>}
              {githubEnabled && <button type="button" onClick={() => signIn("github", { callbackUrl: destination })}>GitHub</button>}
            </div>
          </div>}
        </div>
      </section>
    </main>
  );
}
