import { describe, expect, it } from "vitest";
import { attachmentDownloadUrl } from "./attachments";
import { findDescriptionReference } from "./description-references";

const ID = "01J00000000000000000000ATT";
const url = attachmentDownloadUrl(ID);

describe("findDescriptionReference", () => {
  it("finds an image reference", () => {
    expect(
      findDescriptionReference(`# Plan\n\n![Roadmap: done](${url})\n`, ID),
    ).toEqual({ caption: "Roadmap: done", heading: "Plan" });
  });

  it("finds a file link reference", () => {
    expect(
      findDescriptionReference(`Intro\n\nSee [notes.md](${url}) now`, ID),
    ).toEqual({ caption: "notes.md", heading: null });
  });

  it("returns null when the attachment is not referenced", () => {
    expect(
      findDescriptionReference(
        `# Plan\n![x](${attachmentDownloadUrl("OTHER")})`,
        ID,
      ),
    ).toBeNull();
  });

  it("ignores headings inside fenced code blocks", () => {
    const text = `# Real\n\n\`\`\`\n# Not a heading\n\`\`\`\n\n![a](${url})`;
    expect(findDescriptionReference(text, ID)?.heading).toBe("Real");
  });

  it("returns a null heading when none is above the reference", () => {
    expect(
      findDescriptionReference(`![a](${url})\n\n# Later`, ID)?.heading,
    ).toBeNull();
  });

  it("uses the nearest heading above the reference", () => {
    const text = `# One\n## Two\ntext\n### 6. Roadmap ###\n![a](${url})\n# After`;
    expect(findDescriptionReference(text, ID)?.heading).toBe("6. Roadmap");
  });
});
