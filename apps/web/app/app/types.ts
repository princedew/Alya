export type Companion = { id: string; name: string; nature: string; communicationStyle: string };
export type Conversation = { id: string; companionId: string; companionName: string;
  status: "ACTIVE" | "COMPLETED" | "INTERRUPTED"; startedAt: string; endedAt?: string | null; summary: string | null };

export async function readJson<T>(response: Response): Promise<T> {
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error : "Request failed. Try again.";
    throw new Error(error);
  }
  return data as T;
}

export function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
