import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  type AuthProvider,
  type User,
} from "firebase/auth";
import { evaluatePasswordStrength } from "@/lib/validation/password";

export function mapAccountControlError(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: string }).code)
      : "";

  switch (code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Your current password doesn't match. Please double-check and try again.";
    case "auth/requires-recent-login":
      return "For your security, please enter your current password (or confirm with Google) to verify it's you, then try again.";
    case "auth/email-already-in-use":
      return "That email address is already linked to another PadhaDo account.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "Please choose a stronger password (at least 8 characters and not easy to guess).";
    case "auth/too-many-requests":
      return "Too many attempts right now. Please wait a minute and try again.";
    case "auth/popup-closed-by-user":
      return "Confirmation window was closed before finishing.";
    case "auth/operation-not-allowed":
      return "Email updates are not enabled right now. Contact support if this continues.";
    case "auth/network-request-failed":
      return "Network error while checking your account. Check your connection and try again.";
    default:
      return err instanceof Error && err.message
        ? err.message
        : "Could not update your account right now. Please try again.";
  }
}

export function userHasPasswordProvider(user: Pick<User, "providerData">): boolean {
  return (user.providerData ?? []).some((p) => p?.providerId === "password");
}

export function isRecentSignIn(
  user: Pick<User, "metadata">,
  maxAgeMs = 5 * 60 * 1000,
  nowMs = Date.now()
): boolean {
  const lastSignInTime = user.metadata?.lastSignInTime;
  if (!lastSignInTime) return false;
  const ms = Date.parse(lastSignInTime);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms <= maxAgeMs;
}

export interface AccountAuthOps {
  updateProfile: typeof updateProfile;
  reauthenticateWithCredential: typeof reauthenticateWithCredential;
  reauthenticateWithPopup: typeof reauthenticateWithPopup;
  verifyBeforeUpdateEmail: typeof verifyBeforeUpdateEmail;
  updatePassword: typeof updatePassword;
  createEmailCredential: (email: string, password: string) => ReturnType<typeof EmailAuthProvider.credential>;
  createGoogleProvider: () => AuthProvider;
}

const defaultAuthOps: AccountAuthOps = {
  updateProfile,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  verifyBeforeUpdateEmail,
  updatePassword,
  createEmailCredential: (email, password) =>
    EmailAuthProvider.credential(email, password),
  createGoogleProvider: () => new GoogleAuthProvider(),
};

export async function reauthenticateCurrentUser(
  user: User,
  currentPassword?: string,
  ops: AccountAuthOps = defaultAuthOps
): Promise<void> {
  if (userHasPasswordProvider(user)) {
    if (!user.email || !currentPassword) {
      const err = new Error(
        "Please enter your current password to confirm this change."
      ) as Error & { code?: string };
      err.code = "auth/requires-recent-login";
      throw err;
    }
    const cred = ops.createEmailCredential(user.email, currentPassword);
    await ops.reauthenticateWithCredential(user, cred);
    return;
  }

  await ops.reauthenticateWithPopup(user, ops.createGoogleProvider());
}

export async function saveDisplayName(
  user: User,
  nextName: string,
  authedFetch: (input: string, init?: RequestInit) => Promise<Response>,
  ops: AccountAuthOps = defaultAuthOps
): Promise<string> {
  const clean = nextName.trim();
  if (clean.length < 2 || clean.length > 60) {
    throw new Error("Display name must be between 2 and 60 characters.");
  }
  await ops.updateProfile(user, { displayName: clean });
  await authedFetch("/api/onboarding", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName: clean }),
  }).catch(() => undefined);
  return clean;
}

export async function requestEmailChange(
  user: User,
  newEmail: string,
  currentPassword?: string,
  ops: AccountAuthOps = defaultAuthOps
): Promise<void> {
  const cleanEmail = newEmail.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Please enter a valid new email address.");
  }
  if (user.email && cleanEmail.toLowerCase() === user.email.toLowerCase()) {
    throw new Error("Please enter a different email address than your current one.");
  }

  // Require recent re-authentication before initiating email verification transfer
  if (currentPassword || !isRecentSignIn(user)) {
    await reauthenticateCurrentUser(user, currentPassword, ops);
  }
  await ops.verifyBeforeUpdateEmail(user, cleanEmail);
}

export async function changeUserPassword(
  user: User,
  params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  },
  ops: AccountAuthOps = defaultAuthOps
): Promise<void> {
  if (!userHasPasswordProvider(user)) {
    throw new Error(
      "Your account uses Google sign-in. Manage your password in your Google account."
    );
  }
  if (!params.currentPassword) {
    throw new Error("Please enter your current password.");
  }
  const check = evaluatePasswordStrength(params.newPassword, user.email);
  if (!check.valid) {
    throw new Error(check.primaryError || "Please choose a stronger password.");
  }
  if (params.newPassword !== params.confirmPassword) {
    throw new Error("New passwords do not match.");
  }

  await reauthenticateCurrentUser(user, params.currentPassword, ops);
  await ops.updatePassword(user, params.newPassword);
}
