import { attachmentDownloadUrl } from "./attachments";

export interface DescriptionReference {
  caption: string;
  heading: string | null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

export function findDescriptionReference(
  description: string,
  attachmentId: string,
): DescriptionReference | null {
  const pattern = new RegExp(
    `!?\\[([^\\]]*)\\]\\(\\s*${escapeRegExp(attachmentDownloadUrl(attachmentId))}\\s*\\)`,
    "u",
  );
  let heading: string | null = null;
  let fence: string | null = null;
  for (const line of description.split(/\r?\n/u)) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/u.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]?.[0] ?? "`";
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const headingMatch = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/u.exec(line);
    if (headingMatch) {
      heading = headingMatch[1]?.trim() || null;
      continue;
    }
    const match = pattern.exec(line);
    if (match) return { caption: (match[1] ?? "").trim(), heading };
  }
  return null;
}
