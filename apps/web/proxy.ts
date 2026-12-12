import { auth } from "@/auth";
import { NextResponse } from "next/server";

export const proxy = auth((request) => {
  if (request.auth?.user && !request.auth.error) return NextResponse.next();
  const signIn = new URL("/auth", request.url);
  signIn.searchParams.set("mode", "signin");
  signIn.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(signIn);
});

export const config = { matcher: ["/app/:path*"] };
