import { handlers } from "@/auth";

export const GET = (request: Request) => handlers.GET(request as Parameters<typeof handlers.GET>[0]);
export const POST = (request: Request) => handlers.POST(request as Parameters<typeof handlers.POST>[0]);
