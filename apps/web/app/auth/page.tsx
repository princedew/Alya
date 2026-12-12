import type { Metadata } from "next";
import AuthForm from "./AuthForm";
import "../css/auth.css";

export const metadata: Metadata = {
  title: "Sign in | Vela",
  description: "Create your Vela account or sign in to continue.",
};

export default async function AuthPage({ searchParams }: { searchParams: Promise<{ mode?: string; error?: string; next?: string }> }) {
  const { mode: requestedMode, error, next } = await searchParams;
  const mode = requestedMode === "signin" ? "signin" : "signup";
  const destination = next === "/app" || /^\/app\/conversations\/[0-9a-f-]{36}$/i.test(next ?? "") ? next! : "/app";
  return <AuthForm key={mode} mode={mode} destination={destination} oauthError={Boolean(error)} googleEnabled={Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.OAUTH_BRIDGE_SECRET)} githubEnabled={Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET && process.env.OAUTH_BRIDGE_SECRET)} />;
}
