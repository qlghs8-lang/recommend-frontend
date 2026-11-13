import { profileImageUrl, validateProfileImage } from "./profileImage";

test("profile URL follows configured API path and handles default safely", () => {
  expect(profileImageUrl("/uploads/profile/a.png", "https://example.com/api/")).toBe("https://example.com/api/uploads/profile/a.png");
  expect(profileImageUrl("/uploads/profile/a.png", "/api")).toBe("/api/uploads/profile/a.png");
  expect(profileImageUrl("/uploads/profile/default.png")).toBe("");
  expect(profileImageUrl("//evil.example/a.png")).toBe("");
  expect(profileImageUrl("/uploads/profile/../a.png")).toBe("");
});
test("client validation rejects empty, oversized and unsupported files", () => {
  expect(validateProfileImage({ size: 10, type: "image/png" })).toBe("");
  expect(validateProfileImage({ size: 5 * 1024 * 1024, type: "image/jpeg" })).toBe("");
  expect(validateProfileImage({ size: 0, type: "image/png" })).not.toBe("");
  expect(validateProfileImage({ size: 5 * 1024 * 1024 + 1, type: "image/png" })).not.toBe("");
  expect(validateProfileImage({ size: 10, type: "image/svg+xml" })).not.toBe("");
});
