const form = document.querySelector("#application-form");
const submitButton = form.querySelector(".submit-final");
const submissionStatus = document.querySelector("#submission-status");
const themeToggle = document.querySelector("#theme-toggle");
const guideToggle = document.querySelector("#guide-toggle");
const formGuide = document.querySelector("#form-guide");
const photoDropzone = document.querySelector("#photo-dropzone");
const photoInput = document.querySelector("#photo-file");
const photoStatus = document.querySelector("#photo-status");
const photoPreview = document.querySelector("#photo-preview");
const photoPreviewImage = document.querySelector("#photo-preview-image");
const photoFileName = document.querySelector("#photo-file-name");
const removePhotoButton = document.querySelector("#remove-photo");
const phoneInput = document.querySelector("#phone");
const identityInput = document.querySelector("#identity");
const languageToggle = document.querySelector("#language-toggle");
const validationSummary = document.querySelector("#validation-summary");
const validationMessage = document.querySelector("#validation-message");
const validationAlert = document.querySelector("#validation-alert");
const validationJump = document.querySelector("#validation-jump");
const submissionNoticePrimary = document.querySelector(
  "#submission-notice-primary",
);
const submissionNoticeSecondary = document.querySelector(
  "#submission-notice-secondary",
);
const photoFileSize = document.querySelector("#photo-file-size");
// Supabase configuration. Set NEXT_PUBLIC_SUPABASE_URL and
// NEXT_PUBLIC_SUPABASE_ANON_KEY via your hosting provider's environment
// variables. The form will not submit if these are not configured.
// See .env.example for the expected variable names.
const runtimeConfig =
  typeof globalThis !== "undefined" &&
  globalThis.__WORK_OPPORTUNITY_CONFIG__ &&
  typeof globalThis.__WORK_OPPORTUNITY_CONFIG__ === "object"
    ? globalThis.__WORK_OPPORTUNITY_CONFIG__
    : {};
const buildTimeEnv =
  typeof process !== "undefined" && process.env ? process.env : {};
const SUPABASE_URL = String(
  runtimeConfig.supabaseUrl || buildTimeEnv.NEXT_PUBLIC_SUPABASE_URL || "",
)
  .trim()
  .replace(/\/+$/, "");
const SUPABASE_ANON_KEY = String(
  runtimeConfig.supabasePublishableKey ||
    runtimeConfig.supabaseAnonKey ||
    buildTimeEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    buildTimeEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "",
).trim();

const touchedFields = new Set();
const allowedPhotoTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);
const maxPhotoSize = 5 * 1024 * 1024;
const submissionEndpoint = SUPABASE_URL
  ? `${SUPABASE_URL}/functions/v1/submit-application`
  : "";
const supabasePublishableKey = SUPABASE_ANON_KEY;
const hcaptchaSiteKey = String(
  runtimeConfig.hcaptchaSiteKey || buildTimeEnv.HCAPTCHA_SITE_KEY || "",
)
  .trim();
const hcaptchaRequired = !!hcaptchaSiteKey;
// Independent submission enable switch. Submissions stay disabled unless
// PUBLIC_SUBMISSIONS_ENABLED is explicitly true; Supabase credentials on
// their own never enable submissions. The Edge Function enforces the same
// switch server-side. Production default is false.
const PUBLIC_SUBMISSIONS_ENABLED =
  runtimeConfig.publicSubmissionsEnabled === true ||
  String(buildTimeEnv.PUBLIC_SUBMISSIONS_ENABLED || "")
    .trim()
    .toLowerCase() === "true";
const publicSubmissionsEnabled =
  PUBLIC_SUBMISSIONS_ENABLED && !!(SUPABASE_URL && SUPABASE_ANON_KEY);
let selectedPhoto = null;
let photoObjectUrl = null;
let hcaptchaWidgetId = null;
let hcaptchaToken = null;
let validationAttempted = false;
const registeredPhoneNumbers = new Set();
const registeredIdentities = new Set();

// ---------------------------------------------------------------------------
// Anonymous Supabase Auth session
//
// The form obtains a Supabase Auth session before submission (restoring a
// stored session, refreshing it, or creating an anonymous user) and sends
// that user's access token to the Edge Function. The Edge Function verifies
// the token with Supabase Auth and uses the verified sub as the rate-limit
// identity. The submit body never contains a user ID.
//
// Anonymous IDs are per browser profile/storage. Clearing storage, using a
// private window, or using another browser/device creates a new anonymous
// user with its own rate-limit bucket. This raises cost and gives stable
// per-session limiting; it is not a strong per-person identity. Enable
// Supabase anonymous sign-ins (and their rate limits/CAPTCHA settings) in
// the Supabase Auth configuration. Tokens are never logged.
// ---------------------------------------------------------------------------
const AUTH_STORAGE_KEY = "work_opportunity_anon_session";
let authSession = null;
let authSessionPromise = null;

const readStoredSession = () => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.access_token !== "string" ||
      typeof parsed.refresh_token !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeStoredSession = (session) => {
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (privacy mode/quota). The session remains
    // in memory for this page load; submissions still work until reload.
  }
};

const clearStoredSession = () => {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability.
  }
};

const isSessionFresh = (session) =>
  !!session &&
  typeof session.access_token === "string" &&
  session.access_token.length > 0 &&
  Number.isFinite(Number(session.expires_at)) &&
  Number(session.expires_at) > Math.floor(Date.now() / 1000) + 60;

const authRequestHeaders = () => ({
  apikey: SUPABASE_ANON_KEY,
  "Content-Type": "application/json",
});

const refreshAnonymousSession = async (refreshToken) => {
  const response = await fetch(
    `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
    {
      method: "POST",
      headers: authRequestHeaders(),
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token || !data?.refresh_token) {
    throw new Error("anonymous_refresh_failed");
  }
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at:
      data.expires_at ??
      Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
  };
  writeStoredSession(session);
  return session;
};

const signInAnonymously = async () => {
  // Supabase anonymous sign-in: POST /auth/v1/signup with no email/password.
  // Requires anonymous sign-ins to be enabled in the Supabase Auth settings.
  const response = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: authRequestHeaders(),
    body: JSON.stringify({ data: {}, gotrue_meta_security: {} }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token || !data?.refresh_token) {
    throw new Error("anonymous_signin_failed");
  }
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at:
      data.expires_at ??
      Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
  };
  writeStoredSession(session);
  return session;
};

const ensureAnonymousSession = async () => {
  if (authSession && isSessionFresh(authSession)) {
    return authSession;
  }
  if (authSessionPromise) {
    return authSessionPromise;
  }

  authSessionPromise = (async () => {
    const stored = readStoredSession();
    if (stored) {
      if (isSessionFresh(stored)) {
        authSession = stored;
        return authSession;
      }
      if (stored.refresh_token) {
        try {
          authSession = await refreshAnonymousSession(stored.refresh_token);
          return authSession;
        } catch {
          clearStoredSession();
        }
      }
    }
    authSession = await signInAnonymously();
    return authSession;
  })().finally(() => {
    authSessionPromise = null;
  });

  return authSessionPromise;
};

const birthdayInput = document.querySelector("#birthday");
const today = new Date();
const todayIso = [
  today.getFullYear(),
  String(today.getMonth() + 1).padStart(2, "0"),
  String(today.getDate()).padStart(2, "0"),
].join("-");
birthdayInput.max = todayIso;
let currentLanguage = localStorage.getItem("language") === "en" ? "en" : "am";
const englishText = new Map(
  Object.entries({
    "የካናዳ የስራ ዕድል": "Canada Work Opportunity",
    "የካናዳ የሥራ ዕድል ፕሮግራም": "Canada Work Opportunity Program",
    "የማመልከቻ ማስገባት ለጊዜው ተዘግቷል": "Public submissions are temporarily paused",
    "የማመልከቻ ማስገባት አለበት": "Applications are being accepted.",
    "/ Public submissions are temporarily paused while privacy and authorization safeguards are reviewed.":
      "/ Public submissions are temporarily paused while privacy and authorization safeguards are reviewed.",
    "የሥራና ክህሎት ሚኒስቴር": "Ministry of Labor and Skills",
    "እንኳን በደህና መጡ": "Welcome",
    "በቅድሚያ የማክበር ሰላምታችንን እያቀረብን የካናዳ መንግስት ባወጣው የስራ ዕድል መግለጫ መሰረት ብዛት ያለው የሰው ኃይል እንደሚያስፈልግ ያሳወቁ ሲሆን፣ በዚህ መሰረት የወጣውን የስራ ዕድል ተጠቃሚ ለመሆን ከዚህ በታች ያሉትን ጥያቄዎች በትክክል ሞልተው በመላክ ዕድሎን ይሞክሩ።":
      "The Government of Canada has announced a need for a large workforce. Complete and submit the questions below to apply for the advertised opportunity.",
    "ወደ የማመልከቻ ፎርም ይሂዱ": "Go to the application form",
    "ወደ ማሳያው እንኳን በደህና መጡ": "Welcome to the demo",
    "ይህ ለማሳያ ብቻ የተዘጋጀ የምዝገባ ቅጽ ነው። ከማንኛውም መንግሥት፣ ቀጣሪ ወይም የሥራ ፕሮግራም ጋር ግንኙነት የለውም።":
      "This registration form is for demonstration purposes only. It is not affiliated with any government, employer, or work program.",
    "ለማሳያ ብቻ፦": "Demo only:",
    "የሚያስገቡት መረጃ በዚህ ገጽ ላይ ብቻ ይታያል፤ ወደ ሰርቨር አይላክም እና አይቀመጥም። እውነተኛ የግል መረጃ አያስገቡ።":
      "Information you enter is shown only on this page; it is not sent to a server or saved. Do not enter real personal information.",
    "ወደ ምዝገባ ቅጹ ይሂዱ": "Go to the registration form",
    "የምዝገባ ቅጽ": "Registration form",
    "የማመልከቻ ፎርም": "Application form",
    መመሪያ: "Guide",
    "ማሳያውን ለመሙላት ፈጣን ምክሮችን ይክፈቱ።": "Open quick tips for completing this demo.",
    "አጭር መመሪያ": "Quick guide",
    "ለሙሉ ስም ቢያንስ ሁለት ፊደሎችን ይጠቀሙ።":
      "Enter at least two letters for your full name.",
    "ስልክ ቁጥሩን በ +251 91 234 5678 ቅርጽ ያስገቡ።":
      "Use the phone format +251 91 234 5678.",
    "ፎቶ አስፈላጊ ነው፤ JPG፣ PNG፣ GIF ወይም WEBP ይምረጡ።":
      "A photo is required. Choose a JPG, PNG, GIF, or WEBP file.",
    "ይህ ማሳያ ብቻ ነው፤ መረጃዎ አይላክም እና አይቀመጥም።":
      "This is a demo only; your information is not sent or saved.",
    "ሁሉም መስኮች አስፈላጊ ናቸው፤ ፎቶ መጫን አስፈላጊ ነው። ለማሳያ ብቻ · የሚያስገቡት መረጃ አይላክም ወይም አይቀመጥም":
      "All fields, including the photo, are required. Demo only · Your information is not sent or saved.",
    "ሁሉም መስኮች አስፈላጊ ናቸው።": "All fields are required.",
    "ማሳያው አልተጠናቀቀም፤ አንዳንድ መረጃዎች ጎድለዋል ወይም ቅርጻቸው ትክክል አይደለም። ወደ ቀይ የተጠቆሙት መስኮች ይሸብልሉ፣ ያስተካክሉና እንደገና ይሞክሩ።":
      "The form could not be completed because some information is missing or incorrectly formatted. Correct the fields marked in red and try again.",
    "ማሳያው አልተጠናቀቀም፤ አንዳንድ መረጃዎች ጎድለዋል ወይም ቅርጻቸው ትክክል አይደለም። ወደ ቀይ የተጠቆሙት መስኮች ያስተካክሉና እንደገና ይሞክሩ።":
      "The form could not be completed because some information is missing or incorrectly formatted. Correct the fields marked in red and try again.",
    "ወደ መጀመሪያው ችግር ይሂዱ": "Go to the first field to fix",
    "የግል መረጃ": "Personal information",
    "ሙሉ ስምዎ፣ ጾታዎ፣ የትውልድ ቀንዎ እና የትውልድ ቦታዎ።":
      "Your full name, gender, date of birth, and birthplace.",
    "ሙሉ ስም": "Full name",
    ጾታ: "Gender",
    ወንድ: "Male",
    ሴት: "Female",
    "የትውልድ ቀን ወር ዓመት": "Date of birth",
    "የትውልድ ቦታ": "Birthplace",
    "ለምሳሌ፦ አዲስ አበባ": "For example: Addis Ababa",
    "ለመፈለግ ይጻፉ ወይም ዝርዝሩን ያሸብልሉ፤ ከዝርዝሩ ውጭም መተየብ ይችላሉ።":
      "Type to search or browse the list. You can also enter a different location.",
    "የመኖሪያ አድራሻ": "Residential address",
    "የሚኖሩበት ክልል፣ ዞን፣ ወረዳ እና የቤት ቁጥር።":
      "Your region, zone, district, and house number.",
    "ቦታ ለመፈለግ ይጻፉ ወይም ዝርዝሩን ያሸብልሉ፤ ከዝርዝሩ ውጭም መተየብ ይችላሉ።":
      "Type to search or browse the list. You can also enter a different location.",
    ክልል: "Region",
    ዞን: "Zone",
    "ወረዳ / ክፍለ ከተማ": "District / Sub-city",
    "የቤት ቁጥር": "House number",
    "ለምሳሌ፦ ቤት ቁጥር 12": "For example: House no. 12",
    "ቤት ቁጥርዎን ያስገቡ": "Enter your house number",
    "ስልክ እና መታወቂያ": "Phone and identification",
    "የስልክ ቁጥር እና ፓስፖርት / ዲጂታል መታወቂያ።":
      "Phone number and passport or digital ID.",
    "ስልክ ቁጥር": "Phone number",
    "ቅርጽ፦ +251 91 234 5678። የማሳያ ቁጥር ብቻ ይጠቀሙ፤ እውነተኛ የስልክ ቁጥር አያስገቡ።":
      "Format: +251 91 234 5678. Use a demo number only; do not enter a real phone number.",
    "ፓስፖርት / ዲጂታል መታወቂያ": "Passport / digital ID",
    "ለምሳሌ፦ ማሳያ-0000": "For example: DEMO-0000",
    "ማሳያው እና ማጠናቀቂያ": "Demo and completion",
    "የማሳያ ገጹን ይመልከቱ። ምንም ማመልከቻ አይላክም።":
      "Preview the demo. No application will be submitted.",
    "ጉርድ ፎቶ": "Passport-size photo",
    "ፎቶ መጫኛ (አስፈላጊ)": "Photo upload (required)",
    "ፎቶውን እዚህ ይጎትቱ ወይም ለመምረጥ ይጫኑ": "Drag a photo here or click to choose",
    "JPG፣ PNG፣ GIF ወይም WEBP": "JPG, PNG, GIF, or WEBP",
    "ፎቶው በአሳሹ ውስጥ ብቻ ይታያል፤ ወደ ሰርቨር አይላክም።":
      "The photo is previewed only in your browser and is not uploaded.",
    "ምንም ፎቶ አልተመረጠም።": "No photo selected.",
    "የማሳያ ቅድመ እይታ · ፎቶው አልተላከም": "Demo preview · photo not uploaded",
    "ፎቶውን አስወግድ": "Remove photo",
    "ፎርሙን ይላኩ": "Submit form",
    "ማሳያውን አጠናቅቅ": "Complete demo",
    "የማሳያ ቅድመ እይታው በመጫን ላይ ነው። ምንም መረጃ አይላክም።":
      "Loading the demo preview. No information is being sent.",
    "ማመልከቻው ተጠናቋል": "Demo complete",
    "ማሳያው ተጠናቋል። ምንም መረጃ አልተላከም ወይም አልተቀመጠም።":
      "The demo is complete. No information was sent or saved.",
    "ማሳያውን እንደገና ጀምር": "Start the demo again",
    "አዲስ ማመልከቻ ለማስገባት": "Start a new demo",
    "ማመልከቻ አጠናቅቅ": "Complete",
    "ማመልከቻው በመጫን ላይ ነው": "Submitting…",
    "© 2026 የሥራና ክህሎት ሚኒስቴር • ሁሉም መረጃዎች በደህንነት ይጠበቃሉ":
      "© 2026 Ministry of Labor and Skills • All information is protected",
  }),
);
const englishAttributes = new Map(
  Object.entries({
    "የካናዳ ባንዲራ": "Canadian flag",
    "ወደ ጨለማ ሁነታ ቀይር": "Switch to dark mode",
    "ወደ ብርሃን ሁነታ ቀይር": "Switch to light mode",
    "የፈጣን መመሪያውን ክፈት": "Open the quick guide",
    "ሙሉ ስምዎን ያስገቡ": "Enter your full name",
    "ሁለት ወይም ከዚያ በላይ ፊደሎች፣ ክፍተት፣ ወይም ሰረዝ ያስገቡ።":
      "Enter at least two letters. Spaces and hyphens are allowed.",
    "የማሳያ ፎቶ ይምረጡ": "Choose a demo photo",
    "የተመረጠው የማሳያ ፎቶ": "Selected demo photo",
    "ፊደሎች እና ክፍተት ብቻ ይጠቀሙ።": "Use letters and spaces only.",
    "የትውልድ ቦታዎን ያስገቡ": "Enter your birthplace",
    "ፊደላትን ብቻ ይጠቀሙ።": "Use letters only.",
    "ክልልዎን ያስገቡ": "Enter your region",
    "ዞንዎን ያስገቡ": "Enter your zone",
    "ወረዳዎን ያስገቡ": "Enter your district",
    "ቤት ቁጥርዎን ያስገቡ": "Enter your house number",
    "ፊደሎችን፣ ክፍተትን ወይም - / , . ብቻ ይጠቀሙ።":
      "Use letters, spaces, or - / , . only.",
    "ፊደሎችን፣ ክፍተትን ወይም - / , . ይጠቀሙ።": "Use letters, spaces, or - / , .",
    "ቁጥር ብቻ ይጠቀሙ።": "Use numbers only.",
    "የኢትዮጵያ ቁጥር ይጠቀሙ፤ ለምሳሌ +251 91 234 5678።":
      "Use an Ethiopian phone number, for example +251 91 234 5678.",
    "ቁጥሮችን ብቻ ይጠቀሙ።": "Use numbers only.",
    "የኢትዮጵያ ቁጥር ቅርጽ ይጠቀሙ፤ ለምሳሌ +251 91 234 5678።":
      "Use an Ethiopian phone number, for example +251 91 234 5678.",
    "ፊደሎችን፣ ቁጥሮችን፣ ክፍተትን ወይም - / , . ይጠቀሙ።":
      "Use letters, numbers, spaces, or - / , .",
    "የቤት ቁጥር ወይም ፊደል፣ ቁጥር እና - / # ያስገቡ።":
      "Enter a house number or use letters, numbers, and - / #.",
    "ፊደሎችን፣ ቁጥሮችን፣ ክፍተትን፣ / ወይም - ያስገቡ።":
      "Use letters, numbers, spaces, /, or -.",
    "የማሳያ መታወቂያ ያስገቡ": "Enter a demo ID",
    "ለምሳሌ፦ ቤት ቁጥር 12": "For example: House no. 12",
    "ለምሳሌ፦ ማሳያ-0000": "For example: DEMO-0000",
    ወንድ: "Male",
    ሴት: "Female",
    "አዲስ አበባ": "Addis Ababa",
    አዳማ: "Adama",
    "ባህር ዳር": "Bahir Dar",
    ድሬዳዋ: "Dire Dawa",
    ጎንደር: "Gondar",
    ሐዋሳ: "Hawassa",
    ጅማ: "Jimma",
    መቀሌ: "Mekelle",
    "ወላይታ ሶዶ": "Wolaita Sodo",
    አፋር: "Afar",
    አማራ: "Amhara",
    "ቤንሻንጉል ጉሙዝ": "Benishangul-Gumuz",
    ጋምቤላ: "Gambella",
    ሐረሪ: "Harari",
    ኦሮሚያ: "Oromia",
    ሶማሌ: "Somali",
    ሲዳማ: "Sidama",
    "ደቡብ ኢትዮጵያ": "South Ethiopia",
    "ደቡብ ምዕራብ ኢትዮጵያ": "South West Ethiopia",
    ትግራይ: "Tigray",
    "ማዕከላዊ ኢትዮጵያ": "Central Ethiopia",
    "ሰሜን ሸዋ": "North Shewa",
    "ምስራቅ ሸዋ": "East Shewa",
    "ምዕራብ ጎጃም": "West Gojjam",
    "ምስራቅ ጎጃም": "East Gojjam",
    "ሰሜን ጎንደር": "North Gondar",
    "ደቡብ ወሎ": "South Wollo",
    ቦሌ: "Bole",
    ቂርቆስ: "Kirkos",
    "አዲስ ከተማ": "Addis Ketema",
    አራዳ: "Arada",
    ልደታ: "Lideta",
  }),
);
const staticTextNodes = [];
const staticAttributes = [];
const textWalker = document.createTreeWalker(
  document.body,
  NodeFilter.SHOW_TEXT,
);
while (textWalker.nextNode()) {
  const node = textWalker.currentNode;
  if (!node.parentElement.closest("#language-toggle")) {
    staticTextNodes.push({ node, original: node.nodeValue });
  }
}
document
  .querySelectorAll(
    "[placeholder], [title], [aria-label], [alt], option[value], input[type='radio'][value]",
  )
  .forEach((element) => {
    staticAttributes.push({
      element,
      values: ["placeholder", "title", "aria-label", "alt", "value"]
        .filter((name) => element.hasAttribute(name))
        .map((name) => [name, element.getAttribute(name)]),
    });
  });
let photoStatusCopy = {
  am: "ምንም ፎቶ አልተመረጠም።",
  en: "No photo selected.",
  state: "",
};
const setPhotoStatus = (amharic, english, state = "") => {
  photoStatusCopy = { am: amharic, en: english, state };
  photoStatus.textContent = translate(amharic, english);
  if (state) photoStatus.dataset.state = state;
  else photoStatus.removeAttribute("data-state");
};
const preferredTheme = window.matchMedia("(prefers-color-scheme: dark)").matches
  ? "dark"
  : "light";
let currentTheme = localStorage.getItem("theme") || preferredTheme;

const translate = (amharic, english) =>
  currentLanguage === "en" ? english : amharic;

const normalizePhone = (value) => value.replace(/\D/g, "");
const normalizeIdentity = (value) => value.trim();
const updateDuplicateValidity = () => {
  const phone = normalizePhone(phoneInput.value);
  const identity = normalizeIdentity(identityInput.value);
  phoneInput.setCustomValidity(
    phone && registeredPhoneNumbers.has(phone)
      ? translate(
          "ይህ ስልክ ቁጥር በዚህ ማሳያ ውስጥ ቀድሞ ተመዝግቧል። ሌላ የማሳያ ቁጥር ያስገቡ።",
          "This phone number is already registered in this demo. Enter a different demo number.",
        )
      : "",
  );
  identityInput.setCustomValidity(
    identity && registeredIdentities.has(identity)
      ? translate(
          "ይህ መታወቂያ በዚህ ማሳያ ውስጥ ቀድሞ ተመዝግቧል። ሌላ የማሳያ መታወቂያ ያስገቡ።",
          "This ID is already registered in this demo. Enter a different demo ID.",
        )
      : "",
  );
};

const applyLanguage = (language) => {
  currentLanguage = language;
  document.documentElement.lang = language;

  staticTextNodes.forEach(({ node, original }) => {
    const normalized = original.trim().replace(/\s+/g, " ");
    const translation = englishText.get(normalized);
    if (translation === undefined) return;
    const leading = original.match(/^\s*/)[0];
    const trailing = original.match(/\s*$/)[0];
    node.nodeValue =
      language === "en" ? `${leading}${translation}${trailing}` : original;
  });

  staticAttributes.forEach(({ element, values }) => {
    values.forEach(([name, original]) => {
      if (language === "en") {
        element.setAttribute(name, englishAttributes.get(original) ?? original);
      } else {
        element.setAttribute(name, original);
      }
    });
  });

  languageToggle.textContent = language === "en" ? "አማርኛ" : "English";
  languageToggle.lang = language === "en" ? "am" : "en";
  languageToggle.setAttribute(
    "aria-label",
    language === "en" ? "Switch page language to Amharic" : "ወደ እንግሊዝኛ ቋንቋ ቀይር",
  );
  languageToggle.title =
    language === "en" ? "Switch page language to Amharic" : "ወደ እንግሊዝኛ ቋንቋ ቀይር";
  submissionNoticePrimary.lang = language === "en" ? "en" : "am";
  submissionNoticeSecondary.hidden = language === "en";
  photoStatus.textContent = translate(photoStatusCopy.am, photoStatusCopy.en);
  if (photoStatusCopy.state === "error") {
    photoInput.setCustomValidity(
      translate(photoStatusCopy.am, photoStatusCopy.en),
    );
  }
  if (photoStatusCopy.state) photoStatus.dataset.state = photoStatusCopy.state;
  if (!validationSummary.hidden) {
    validationMessage.textContent = translate(
      "ማሳያው አልተጠናቀቀም፤ አንዳንድ መረጃዎች ጎድለዋል ወይም ቅርጻቸው ትክክል አይደለም። ወደ ቀይ የተጠቆሙት መስኮች ይሸብልሉ፣ ያስተካክሉና እንደገና ይሞክሩ።",
      "The form could not be completed because some information is missing or incorrectly formatted. Correct the fields marked in red and try again.",
    );
  }
  document.title =
    language === "en"
      ? "Canada Work Opportunity Program | Demo"
      : "የካናዳ የሥራ ዕድል ፕሮግራም | ማሳያ";
  localStorage.setItem("language", language);
  applyTheme(currentTheme);
};

const applyTheme = (theme) => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const isDark = theme === "dark";
  const label =
    currentLanguage === "en"
      ? isDark
        ? "Switch to light mode"
        : "Switch to dark mode"
      : isDark
        ? "ወደ ብርሃን ሁነታ ቀይር"
        : "ወደ ጨለማ ሁነታ ቀይር";
  themeToggle.setAttribute("aria-label", label);
  themeToggle.title = label;
};

applyLanguage(currentLanguage);

// Initialize hCaptcha widget when the API script is available.
if (hcaptchaRequired && typeof hcaptcha !== "undefined") {
  const container = document.querySelector("#hcaptcha-container");
  if (container) {
    hcaptchaWidgetId = hcaptcha.render(container, {
      sitekey: hcaptchaSiteKey,
      size: "invisible",
    });
  }
}

languageToggle.addEventListener("click", () => {
  applyLanguage(currentLanguage === "en" ? "am" : "en");
  updateDuplicateValidity();
  form.querySelectorAll("input").forEach((input) => {
    if (touchedFields.has(getFieldKey(input))) updateFieldValidation(input);
  });
  refreshValidationSummary();
});

themeToggle.addEventListener("click", () => {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", currentTheme);
  applyTheme(currentTheme);
});

if (guideToggle && formGuide) {
  guideToggle.addEventListener("click", () => {
    const isExpanded = guideToggle.getAttribute("aria-expanded") === "true";
    guideToggle.setAttribute("aria-expanded", String(!isExpanded));
    formGuide.hidden = isExpanded;
  });
}

const showPhotoError = (amharic, english) => {
  clearPhoto();
  setPhotoStatus(amharic, english, "error");
  photoInput.setCustomValidity(translate(amharic, english));
  photoInput.setAttribute("aria-invalid", "true");
  photoDropzone.classList.add("is-invalid");
};

const formatFileSize = (size) =>
  size < 1024
    ? `${size} B`
    : size < 1024 * 1024
      ? `${Math.round(size / 1024)} KB`
      : `${(size / (1024 * 1024)).toFixed(1)} MB`;

const choosePhoto = (file) => {
  if (!allowedPhotoTypes.has(file.type)) {
    showPhotoError(
      "የሚደገፉት JPG፣ PNG፣ GIF እና WEBP ፎቶዎች ብቻ ናቸው።",
      "Only JPG, PNG, GIF, and WEBP photos are supported.",
    );
    return;
  }

  if (file.size === 0) {
    showPhotoError(
      "የተመረጠው ፋይል ባዶ ነው። ሌላ ፎቶ ይምረጡ።",
      "The selected file is empty. Choose another photo.",
    );
    return;
  }

  if (file.size > maxPhotoSize) {
    showPhotoError(
      "ፎቶው ከ 5 MB መብለጥ የለበትም።",
      "The photo must be 5 MB or smaller.",
    );
    return;
  }

  if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
  photoObjectUrl = URL.createObjectURL(file);
  selectedPhoto = file;
  photoInput.setCustomValidity("");
  photoPreviewImage.src = photoObjectUrl;
  photoFileName.textContent = file.name;
  photoFileSize.textContent = formatFileSize(file.size);
  photoPreview.hidden = false;
  setPhotoStatus(
    "ፎቶው ተመርጧል።",
    "Photo selected. It is previewed only in your browser.",
    "success",
  );
  photoInput.removeAttribute("aria-invalid");
  photoDropzone.classList.remove("is-invalid");
};

const clearPhoto = () => {
  if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
  photoObjectUrl = null;
  selectedPhoto = null;
  photoInput.value = "";
  photoInput.setCustomValidity("");
  photoPreviewImage.removeAttribute("src");
  photoFileName.textContent = "";
  photoFileSize.textContent = "";
  photoPreview.hidden = true;
  setPhotoStatus("ምንም ፎቶ አልተመረጠም።", "No photo selected.");
  photoInput.removeAttribute("aria-invalid");
  photoDropzone.classList.remove("is-invalid", "dragging");
};

const getFieldKey = (input) => (input.type === "radio" ? input.name : input.id);
const listFieldIds = new Set([
  "birthplace",
  "region",
  "zone",
  "district",
]);

const isListField = (input) => listFieldIds.has(input.id);

const updateListFieldResult = (input) => {
  if (!isListField(input)) return;

  const result = document.querySelector(`#${input.id}-result`);
  if (!result) return;

  const value = input.value.trim();
  if (!value) {
    result.textContent = "";
    result.removeAttribute("data-state");
    return;
  }

  if (!input.validity.valid) {
    result.textContent = translate(
      "✕ የገቡትን መረጃ ያስተካክሉ።",
      "✕ Correct this field.",
    );
    result.dataset.state = "error";
    return;
  }

  const listId = input.getAttribute("list");
  const list = listId ? document.getElementById(listId) : null;
  const selectedFromList = list
    ? [...list.querySelectorAll("option")].some(
        (option) => option.value.trim() === value,
      )
    : false;

  result.textContent = selectedFromList
    ? translate(
        "✓ ከዝርዝሩ ተረጋግጧል።",
        "✓ Checked from the list.",
      )
    : translate(
        "✓ የገቡት ቦታ ተቀባይነት አለው።",
        "✓ Custom location accepted.",
      );
  result.dataset.state = "success";
};

const clearListFieldResults = () => {
  listFieldIds.forEach((id) => {
    const result = document.querySelector(`#${id}-result`);
    if (!result) return;
    result.textContent = "";
    result.removeAttribute("data-state");
  });
};

const getFieldError = (input) => {
  if (input.type === "radio") {
    return translate("እባክዎ አንዱን ይምረጡ።", "Please select an option.");
  }
  if (input.validity.customError) {
    return input.validationMessage;
  }
  if (input.type === "file" && input.validity.valueMissing) {
    return translate("እባክዎ ፎቶ ይምረጡ።", "Please choose a photo.");
  }
  if (input.validity.valueMissing) {
    return translate("ይህን መስክ ይሙሉ።", "This field is required.");
  }
  if (input.validity.patternMismatch) {
    return (
      input.title ||
      translate(
        "የገቡትን መረጃ ቅርጽ ያረጋግጡ።",
        "Please check the format of your entry.",
      )
    );
  }
  if (input.validity.rangeOverflow) {
    return translate(
      "የወደፊት ቀን መምረጥ አይቻልም።",
      "A future date cannot be selected.",
    );
  }
  if (input.validity.badInput || input.validity.typeMismatch) {
    return translate("ትክክለኛ ቅርጽ ያስገቡ።", "Enter a valid format.");
  }
  return "";
};

const updateFieldValidation = (input) => {
  const key = getFieldKey(input);
  if (!touchedFields.has(key)) return;

  const isRadioGroup = input.type === "radio";
  const groupInputs = isRadioGroup
    ? [...form.querySelectorAll(`input[name="${key}"]`)]
    : [input];
  const isInvalid = isRadioGroup
    ? groupInputs.every((radio) => !radio.checked)
    : !input.validity.valid;
  const error = form.querySelector(`#${key}-error`);

  groupInputs.forEach((field) => {
    if (isInvalid) {
      field.setAttribute("aria-invalid", "true");
      field.classList.remove("is-valid");
    } else {
      field.removeAttribute("aria-invalid");
      field.classList.add("is-valid");
    }
  });
  if (input === photoInput) {
    photoDropzone.classList.toggle("is-invalid", isInvalid);
  }
  error.textContent = isInvalid ? getFieldError(input) : "";
  updateListFieldResult(input);
};

const updatePhotoValidation = () => {
  touchedFields.add(getFieldKey(photoInput));
  updateFieldValidation(photoInput);
  refreshValidationSummary();
};

const refreshValidationSummary = () => {
  if (!validationAttempted) {
    validationSummary.hidden = true;
    validationAlert.textContent = "";
    return;
  }
  const hasInvalidInput = [...form.querySelectorAll("input")].some(
    (input) => !input.validity.valid,
  );
  validationSummary.hidden = !hasInvalidInput;
  if (hasInvalidInput) {
    const message = translate(
      "ማመልከቻው አልተጠናቀቀም፤ አንዳንድ መረጃዎች ጎድለዋል ወይም ቅርጻቸው ትክክል አይደለም። ወደ ቀይ የተጠቆሙት መስኮች ይሸብልሉ፣ ያስተካክሉና እንደገና ይሞክሩ።",
      "The form could not be completed because some information is missing or incorrectly formatted. Correct the fields marked in red and try again.",
    );
    validationMessage.textContent = message;
    validationAlert.textContent = message;
  } else {
    validationAlert.textContent = "";
  }
  updateSubmitButtonState();
};

validationJump.addEventListener("click", () => {
  const firstInvalidInput = [...form.querySelectorAll("input")].find(
    (input) => !input.validity.valid,
  );
  if (!firstInvalidInput) return;

  firstInvalidInput.scrollIntoView({ block: "center", behavior: "auto" });
  firstInvalidInput.focus({ preventScroll: true });
});

const formatPhoneNumber = (value) => {
  const trimmedValue = value.trim();
  let digits = value.replace(/\D/g, "");

  if (trimmedValue === "0") return "0";
  if (/^\+?251/.test(trimmedValue)) {
    digits = digits.slice(3);
  } else if (digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  digits = digits.slice(0, 9);
  if (!digits) return trimmedValue.startsWith("+251") ? "+251" : "";

  const groups = [
    digits.slice(0, 2),
    digits.slice(2, 5),
    digits.slice(5, 9),
  ].filter(Boolean);
  return `+251 ${groups.join(" ")}`;
};

phoneInput.addEventListener("input", () => {
  const previousValue = phoneInput.value;
  const cursorPosition = phoneInput.selectionStart ?? previousValue.length;
  const digitsBeforeCursor = previousValue
    .slice(0, cursorPosition)
    .replace(/\D/g, "").length;
  const digits = previousValue.replace(/\D/g, "");
  const hasCountryCode = /^\+?251/.test(previousValue.trim());
  const hasLocalPrefix =
    !hasCountryCode && digits.startsWith("0") && digits.length > 1;
  const localPrefixBeforeCursor =
    hasLocalPrefix &&
    previousValue.slice(0, cursorPosition).replace(/\D/g, "").startsWith("0");
  const nationalDigitsBeforeCursor = Math.max(
    0,
    digitsBeforeCursor - (hasCountryCode ? 3 : localPrefixBeforeCursor ? 1 : 0),
  );
  const formattedPhone = formatPhoneNumber(previousValue);

  if (formattedPhone !== previousValue) {
    phoneInput.value = formattedPhone;
    let position = 0;
    let digitCount = 0;
    const targetDigitCount =
      3 +
      Math.min(
        nationalDigitsBeforeCursor,
        Math.max(0, formattedPhone.replace(/\D/g, "").length - 3),
      );
    while (position < formattedPhone.length && digitCount < targetDigitCount) {
      if (/\d/.test(formattedPhone[position])) digitCount += 1;
      position += 1;
    }
    phoneInput.setSelectionRange(position, position);
  }
});

form.addEventListener(
  "blur",
  (event) => {
    if (
      !(event.target instanceof HTMLInputElement) ||
      event.target.type === "file"
    ) {
      return;
    }
    touchedFields.add(getFieldKey(event.target));
    updateFieldValidation(event.target);
    refreshValidationSummary();
  },
  true,
);

form.addEventListener("input", (event) => {
  if (event.target instanceof HTMLInputElement) {
    if (isListField(event.target)) {
      touchedFields.add(getFieldKey(event.target));
    }
    updateDuplicateValidity();
    updateFieldValidation(event.target);
    refreshValidationSummary();
  }
});

form.addEventListener("change", (event) => {
  if (event.target instanceof HTMLInputElement) {
    const isRadio = event.target.type === "radio";
    if (!isRadio && !isListField(event.target)) return;
    touchedFields.add(getFieldKey(event.target));
    updateFieldValidation(event.target);
    refreshValidationSummary();
  }
});

form.addEventListener(
  "invalid",
  (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    validationAttempted = true;
    touchedFields.add(getFieldKey(event.target));
    updateFieldValidation(event.target);
    validationSummary.hidden = false;
    refreshValidationSummary();
  },
  true,
);

photoInput.addEventListener("change", () => {
  const [file] = photoInput.files;
  if (file) choosePhoto(file);
  updatePhotoValidation();
});

photoDropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  photoDropzone.classList.add("dragging");
});

photoDropzone.addEventListener("dragleave", () => {
  photoDropzone.classList.remove("dragging");
});

photoDropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  photoDropzone.classList.remove("dragging");
  const [file] = event.dataTransfer.files;
  if (file) {
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      photoInput.files = transfer.files;
    } catch {
      // The preview and validation still work where DataTransfer is unavailable.
    }
    choosePhoto(file);
    updatePhotoValidation();
  }
});

removePhotoButton.addEventListener("click", () => {
  clearPhoto();
  updatePhotoValidation();
});

const setSubmissionStatus = (amharic, english) => {
  submissionStatus.textContent = translate(amharic, english);
};

const updateSubmitButtonState = () => {
  const isValid =
    publicSubmissionsEnabled &&
    !!selectedPhoto &&
    form.checkValidity();
  submitButton.disabled = !isValid;
};

updateSubmitButtonState();

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!selectedPhoto) {
    setSubmissionStatus(
      "እባክዎ ፎቶ ይምረጡ።",
      "Please choose a photo.",
    );
    return;
  }

  if (!publicSubmissionsEnabled) {
    setSubmissionStatus(
      "የማመልከቻ ማስገባት ዝግ ነው። Submission is disabled.",
      PUBLIC_SUBMISSIONS_ENABLED
        ? "Supabase is not configured. Submission is disabled."
        : "Public submissions are not enabled. Submission is disabled.",
    );
    return;
  }

  const payload = {
    name: document.querySelector("#name").value.trim(),
    gender: form.elements.gender?.value || "",
    birthday: document.querySelector("#birthday").value,
    birthplace: document.querySelector("#birthplace").value.trim(),
    region: document.querySelector("#region").value.trim(),
    zone: document.querySelector("#zone").value.trim(),
    district: document.querySelector("#district").value.trim(),
    house: document.querySelector("#house").value.trim(),
    phone: phoneInput.value.trim(),
    identity: identityInput.value.trim(),
  };
  const request = new FormData();
  request.append("submission", JSON.stringify(payload));
  request.append("photo", selectedPhoto, selectedPhoto.name);

  // A valid Supabase Auth session is required before any CAPTCHA token is
  // consumed or the submission is sent. The Edge Function re-verifies the
  // access token server-side and uses the verified sub for rate limiting.
  submitButton.disabled = true;
  form.setAttribute("aria-busy", "true");
  setSubmissionStatus(
    "የማመልከቻ ተመዝግቧል…",
    "Creating an anonymous session…",
  );

  let session;
  const resetSubmissionUI = () => {
    form.setAttribute("aria-busy", "false");
    submitButton.disabled = false;
    updateSubmitButtonState();
  };
  try {
    session = await ensureAnonymousSession();
  } catch (error) {
    console.error("Anonymous session unavailable.", error);
    resetSubmissionUI();
    setSubmissionStatus(
      "የማመልከቻ ማስገባት አልተቻለም። Submission is disabled.",
      "Anonymous sign-in is unavailable. Submissions are disabled.",
    );
    return;
  }

  if (hcaptchaRequired) {
    if (typeof hcaptcha === "undefined" || hcaptchaWidgetId === null) {
      resetSubmissionUI();
      setSubmissionStatus(
        "የCAPTCHA ማድረግ ተቆርጸምም።",
        "CAPTCHA is not available. Submission is disabled.",
      );
      return;
    }
    hcaptchaToken = hcaptcha.getResponse(hcaptchaWidgetId);
    if (!hcaptchaToken) {
      resetSubmissionUI();
      setSubmissionStatus(
        "እባክዎ የCAPTCHA ማስታወቂያን ለመፈተል ይህንን ይዘቱ።",
        "Please complete the CAPTCHA challenge before submitting.",
      );
      return;
    }
    request.append("hcaptcha_token", hcaptchaToken);
  }

  setSubmissionStatus("በመላክ ላይ…", "Submitting securely…");

  try {
    const response = await fetch(submissionEndpoint, {
      method: "POST",
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: request,
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401) {
        clearStoredSession();
        authSession = null;
      }
      throw new Error(result.error || "Submission was rejected.");
    }

    setSubmissionStatus("ማመልከቻው ተቀምጧል።", "Application saved.");
    form.reset();
    clearPhoto();
    clearListFieldResults();
    validationSummary.hidden = true;
    touchedFields.clear();
  } catch (error) {
    console.error("Submission failed.", error);
    setSubmissionStatus(
      "ማመልከቻው አልተቀበለም። እባክዎ በኋላ እንደገና ይሞክሩ።",
      error instanceof Error
        ? error.message
        : "Submission failed. Try again later.",
    );
  } finally {
    form.setAttribute("aria-busy", "false");
    updateSubmitButtonState();
    if (hcaptchaWidgetId !== null && typeof hcaptcha !== "undefined") {
      hcaptcha.reset(hcaptchaWidgetId);
    }
    hcaptchaToken = null;
  }
});
