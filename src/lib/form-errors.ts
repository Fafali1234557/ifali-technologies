import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

/**
 * Shows the server's per-field messages under the matching boxes.
 * Returns the overall message for a toast or alert.
 */
export function applyServerErrors<T extends FieldValues>(
  result: { error: string; fieldErrors?: Record<string, string> },
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string {
  for (const [key, message] of Object.entries(result.fieldErrors ?? {})) {
    if ((fields as readonly string[]).includes(key)) setError(key as Path<T>, { type: "server", message });
  }
  return result.error;
}
