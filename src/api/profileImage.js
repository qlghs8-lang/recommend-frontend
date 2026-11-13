export function validateProfileImage(file) {
  if (!file.size || file.size > 5 * 1024 * 1024) return "이미지는 0바이트보다 크고 5MB 이하여야 합니다.";
  if (!["image/jpeg", "image/png"].includes(file.type)) return "JPEG 또는 PNG 이미지를 선택해주세요.";
  return "";
}

export function profileImageUrl(path, apiBase = "") {
  if (!path || path === "/uploads/profile/default.png") return "";
  if (!/^\/uploads\/profile\/[a-zA-Z0-9_.-]+$/.test(path)) return "";
  return `${apiBase.replace(/\/+$/, "")}${path}`;
}
