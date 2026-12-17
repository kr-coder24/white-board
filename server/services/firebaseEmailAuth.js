const jwt = require("jsonwebtoken");

function firebaseEmailEnabled() {
  return Boolean(process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID);
}

const firebaseErrors = {
  EMAIL_EXISTS: [409, "That email already has an account. Sign in to continue."],
  INVALID_EMAIL: [400, "Enter a valid email address."],
  WEAK_PASSWORD: [400, "Choose a stronger password."],
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: [400, "Choose a stronger password."],
  INVALID_LOGIN_CREDENTIALS: [400, "Invalid credentials"],
  INVALID_PASSWORD: [400, "Invalid credentials"],
  EMAIL_NOT_FOUND: [400, "Invalid credentials"],
  USER_DISABLED: [400, "Invalid credentials"],
  TOO_MANY_ATTEMPTS_TRY_LATER: [429, "Too many attempts. Try again in a few minutes."],
  QUOTA_EXCEEDED: [429, "Email verification is temporarily limited. Try again later."],
};

function failure(status = 503, message = "Email sign-in is temporarily unavailable.") {
  return { status, message };
}

async function identityRequest(action, body) {
  const url = new URL("https://identitytoolkit.googleapis.com/v1/accounts:" + action);
  url.searchParams.set("key", process.env.FIREBASE_API_KEY);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const result = await response.json();
    if (response.ok) return { result };
    const code = result.error?.message?.split(" : ")[0];
    if (Object.hasOwn(firebaseErrors, code)) return failure(...firebaseErrors[code]);
    return response.status === 429 ? failure(429, "Too many attempts. Try again later.") : failure();
  } catch {
    return failure();
  }
}

function boundIdentity(result) {
  if (typeof result?.idToken !== "string" || typeof result.localId !== "string") return null;
  // This token comes directly from Google's password endpoint over HTTPS.
  // Check the project binding before using its subject or requesting account data.
  const token = jwt.decode(result.idToken);
  const project = process.env.FIREBASE_PROJECT_ID;
  if (token?.aud !== project || token.iss !== "https://securetoken.google.com/" + project ||
      token.sub !== result.localId || token.firebase?.sign_in_provider !== "password") return null;
  return project + ":" + result.localId;
}

async function sendVerification(idToken) {
  return identityRequest("sendOobCode", { requestType: "VERIFY_EMAIL", idToken });
}

async function startFirebaseRegistration({ email, password, name }) {
  const { result, ...error } = await identityRequest("signUp", {
    email, password, displayName: name, returnSecureToken: true,
  });
  if (!result) return error;
  if (!boundIdentity(result)) return failure();
  const sent = await sendVerification(result.idToken);
  if (!sent.result) {
    return failure(sent.status, "Your email account was started. Go to sign in to resend the verification link.");
  }
  return { status: 202 };
}

async function authenticateFirebase(email, password) {
  const { result, ...error } = await identityRequest("signInWithPassword", {
    email, password, returnSecureToken: true,
  });
  if (!result) return error;
  const firebaseIdentity = boundIdentity(result);
  if (!firebaseIdentity) return failure();
  const account = await identityRequest("lookup", { idToken: result.idToken });
  if (!account.result) return account;
  const profile = account.result.users?.find((user) => user.localId === result.localId);
  if (profile?.email?.trim().toLowerCase() !== email) return failure(400, "Invalid credentials");
  return {
    idToken: result.idToken,
    firebaseIdentity,
    emailVerified: profile.emailVerified === true,
    name: typeof profile.displayName === "string" ? profile.displayName.trim().slice(0, 50) : "",
  };
}

module.exports = { firebaseEmailEnabled, startFirebaseRegistration, authenticateFirebase, sendVerification };
