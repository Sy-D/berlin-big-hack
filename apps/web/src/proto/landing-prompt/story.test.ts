import { describe, expect, test } from "bun:test";
import { hotWaterExample, storyFor, suggestions } from "./story";

describe("storyFor", () => {
  test("routes hot-water reports to the hot-water playbook", () => {
    expect(storyFor(hotWaterExample)).toBe("hot_water");
    expect(storyFor("The shower is cold since this morning")).toBe("hot_water");
    expect(storyFor(suggestions[0])).toBe("hot_water");
  });

  test("routes key-box trouble to the identity handover", () => {
    expect(storyFor(suggestions[1])).toBe("lockout");
    expect(storyFor("I'm locked out of unit 4")).toBe("lockout");
  });

  test("hands anything without a playbook to a person", () => {
    expect(storyFor(suggestions[2])).toBe("handover");
    expect(storyFor(suggestions[3])).toBe("handover");
    expect(storyFor("The hotel watercolour fell off the wall")).toBe("handover");
  });
});
