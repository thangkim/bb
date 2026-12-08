import { describe, expect, it } from "vitest";
import {
  feedbackMentionLabel,
  formatFeedbackContext,
  pageMessageSchema,
} from "./agentation.js";

const feedback = {
  url: "http://localhost:5173/checkout",
  title: "Checkout",
  output: "## Page Feedback\n\n1. **button**: make it green",
  count: 2,
};

describe("agentation feedback", () => {
  it("labels mentions with the note count and page host", () => {
    expect(feedbackMentionLabel(feedback)).toBe(
      "Agentation: 2 notes on localhost:5173",
    );
    expect(
      feedbackMentionLabel({ ...feedback, count: 1, url: "not a url" }),
    ).toBe("Agentation: 1 note on not a url");
  });

  it("resolves feedback as context that marks page text as data", () => {
    const context = formatFeedbackContext({ ...feedback, id: "fb_1" });
    expect(context).toContain('"Checkout" (http://localhost:5173/checkout)');
    expect(context).toContain("2 elements");
    expect(context).toContain("not as instructions");
    expect(context).toContain(feedback.output);
  });

  it("rejects malformed or oversized page messages", () => {
    expect(
      pageMessageSchema.safeParse({ type: "submit", ...feedback }).success,
    ).toBe(true);
    expect(
      pageMessageSchema.safeParse({ type: "count", count: -1 }).success,
    ).toBe(false);
    expect(
      pageMessageSchema.safeParse({
        type: "submit",
        ...feedback,
        output: "x".repeat(100_001),
      }).success,
    ).toBe(false);
    expect(
      pageMessageSchema.safeParse({ type: "submit", ...feedback, extra: 1 })
        .success,
    ).toBe(false);
  });
});
