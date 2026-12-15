// Pure, dependency-free security helpers shared by the Edge Functions.
// This module must never read Deno.env itself and must never contain
// credentials: callers pass configuration values in explicitly. Keeping the
// decisions here makes them unit-testable outside the Deno runtime.

export const SIGNED_URL_EXPIRES_SECONDS = 300;

const TRUE_FLAG = "true";

export const parsePublicSubmissionsEnabled = (value) => {
  if (value === true) {
    return true;
  }
  if (typeof value === "string") {
    return value.trim().toLowerCase() === TRUE_FLAG;
  }
  return false;
};

export const isPublicSubmissionsEnabled = parsePublicSubmissionsEnabled;

export const parseAllowedOrigins = (raw) => {
  if (typeof raw !== "string") {
    return [];
  }
  const origins = [];
  for (const entry of raw.split(",")) {
    const candidate = entry.trim();
    if (!candidate || candidate === "*") {
      continue;
    }
    try {
      const url = new URL(candidate);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        continue;
      }
      if (url.username || url.password) {
        continue;
      }
      // An allowlist entry is an origin only: scheme + host + optional port.
      if (url.pathname !== "/" && url.pathname !== "") {
        continue;
      }
      if (url.search || url.hash) {
        continue;
      }
      const origin = url.origin;
      if (origin && origin !== "null" && !origins.includes(origin)) {
        origins.push(origin);
      }
    } catch {
      continue;
    }
  }
  return origins;
};

export const isOriginAllowed = (origin, allowedOrigins) => {
  if (typeof origin !== "string" || origin.trim() === "") {
    return false;
  }
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    return false;
  }
  const candidate = origin.trim();
  if (candidate === "null" || candidate === "*") {
    return false;
  }
  try {
    return allowedOrigins.includes(new URL(candidate).origin);
  } catch {
    return allowedOrigins.includes(candidate);
  }
};

export const getBearerToken = (authorizationHeader) => {
  if (typeof authorizationHeader !== "string") {
    return null;
  }
  const match = authorizationHeader.trim().match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
};

// Administrator authorization.
//
// Only trusted, server-set claims count: the Auth `app_metadata` object
// (settable only with the service role / Admin API, never by the user) or
// the server-only ADMIN_USER_IDS allowlist secret. User-editable profile
// metadata and any client-provided flag are deliberately never consulted.
export const isAdministrator = ({ userId, appMetadata, adminUserIds = [] } = {}) => {
  const trustedIds = Array.isArray(adminUserIds)
    ? adminUserIds.map((id) => String(id).trim()).filter(Boolean)
    : [];
  if (userId && trustedIds.includes(String(userId))) {
    return true;
  }
  if (!appMetadata || typeof appMetadata !== "object") {
    return false;
  }
  if (appMetadata.role === "admin") {
    return true;
  }
  if (
    Array.isArray(appMetadata.roles) &&
    appMetadata.roles.some((role) => role === "admin")
  ) {
    return true;
  }
  return appMetadata.is_admin === true;
};

export const isAdministratorUser = (user, adminUserIds = []) => {
  if (!user || typeof user !== "object") {
    return false;
  }
  return isAdministrator({
    userId: user.id ?? user.sub ?? null,
    appMetadata: user.app_metadata ?? null,
    adminUserIds,
  });
};

export const isSafeStoragePath = (value) => {
  if (typeof value !== "string") {
    return false;
  }
  const candidate = value.trim();
  if (
    !candidate ||
    candidate.startsWith("/") ||
    candidate.includes("\\") ||
    candidate.includes("://") ||
    candidate.includes("?") ||
    candidate.includes("#")
  ) {
    return false;
  }
  if (!/^[A-Za-z0-9._\-/]+$/.test(candidate)) {
    return false;
  }
  return candidate
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
};

export const extractLegacyStoragePath = (photoUrl) => {
  if (typeof photoUrl !== "string") {
    return null;
  }
  const marker = "/application-photos/";
  const markerIndex = photoUrl.indexOf(marker);
  if (markerIndex === -1) {
    return null;
  }
  let candidate = photoUrl.slice(markerIndex + marker.length);
  candidate = candidate.split("?")[0].split("#")[0];
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return null;
  }
  return isSafeStoragePath(candidate) ? candidate : null;
};

// Resolve the bucket object path for an application row. New rows store
// photo_path directly at submission time. Older rows are recovered only
// when photo_url embeds a storage path (public or signed object URLs);
// the original client filename stored in photo_file_name cannot be mapped
// back to a bucket object and is never treated as a path.
export const extractStoragePathFromLegacyReference = ({
  photoPath,
  photoUrl,
} = {}) => {
  if (typeof photoPath === "string" && isSafeStoragePath(photoPath)) {
    return photoPath.trim();
  }
  return extractLegacyStoragePath(photoUrl);
};
