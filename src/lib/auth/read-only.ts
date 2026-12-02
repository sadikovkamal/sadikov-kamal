/**
 * View-mode write refusal, shared by server (scope.ts throws it) and client
 * (error boundary / form catches show it). Production strips server-action
 * error messages but keeps a thrown error's own `digest`, so the client
 * recognises the refusal by digest.
 */
export const READ_ONLY_MESSAGE = "Ko'rish rejimida o'zgartirish mumkin emas";
export const READ_ONLY_DIGEST = "READ_ONLY_VIEW_MODE";

export function isReadOnlyError(e: unknown): boolean {
  return (e as { digest?: unknown } | null)?.digest === READ_ONLY_DIGEST;
}
