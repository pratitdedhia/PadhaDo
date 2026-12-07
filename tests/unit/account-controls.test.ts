import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AuthProvider, User } from "firebase/auth";
import {
  changeUserPassword,
  mapAccountControlError,
  reauthenticateCurrentUser,
  requestEmailChange,
  saveDisplayName,
  type AccountAuthOps,
} from "@/lib/client/account-controls";

const revokeRefreshTokensMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@/lib/firebase-admin", () => ({
  isFirebaseAdminConfigured: () => true,
  getAdminDb: () => ({}),
  getAdminAuth: () => ({
    revokeRefreshTokens: revokeRefreshTokensMock,
  }),
  verifyFirebaseRequest: vi.fn(async () => ({
    uid: "user-profile-1",
    email: "asha@college.edu",
    name: "Asha",
    emailVerified: true,
    isAdmin: false,
  })),
  verifyAppCheckRequest: vi.fn(async () => ({ valid: true })),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ allowed: true })),
  extractClientIp: () => "127.0.0.1",
}));

import { POST as revokePost } from "@/app/api/account/revoke/route";

function makeFakeUser(overrides?: Partial<User>): User {
  return {
    uid: "u1",
    email: "asha@college.edu",
    displayName: "Asha",
    emailVerified: true,
    providerData: [{ providerId: "password" } as User["providerData"][number]],
    metadata: {
      lastSignInTime: new Date().toISOString(),
    },
    ...overrides,
  } as unknown as User;
}

function makeFakeOps(): AccountAuthOps {
  return {
    updateProfile: vi.fn(async () => undefined),
    reauthenticateWithCredential: vi.fn(async () => ({} as never)),
    reauthenticateWithPopup: vi.fn(async () => ({} as never)),
    verifyBeforeUpdateEmail: vi.fn(async () => undefined),
    updatePassword: vi.fn(async () => undefined),
    createEmailCredential: vi.fn((email, pw) => ({ email, pw } as never)),
    createGoogleProvider: vi.fn(() => ({ providerId: "google.com" } as AuthProvider)),
  };
}

describe("Item 5: Profile & account controls", () => {
  it("maps Firebase re-auth and credential error codes into friendly student messages", () => {
    expect(mapAccountControlError({ code: "auth/requires-recent-login" })).toContain(
      "current password"
    );
    expect(mapAccountControlError({ code: "auth/wrong-password" })).toContain(
      "doesn't match"
    );
    expect(mapAccountControlError({ code: "auth/email-already-in-use" })).toContain(
      "already linked"
    );
  });

  it("saves display name to Auth profile and server onboarding profile", async () => {
    const user = makeFakeUser();
    const ops = makeFakeOps();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const saved = await saveDisplayName(user, "  Asha Sharma  ", fetchMock, ops);
    expect(saved).toBe("Asha Sharma");
    expect(ops.updateProfile).toHaveBeenCalledWith(user, { displayName: "Asha Sharma" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/onboarding",
      expect.objectContaining({ method: "PATCH" })
    );
  });

  it("requires re-authentication before verifyBeforeUpdateEmail when session is not recent", async () => {
    const staleUser = makeFakeUser({
      metadata: {
        lastSignInTime: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      } as User["metadata"],
    });
    const ops = makeFakeOps();

    await expect(requestEmailChange(staleUser, "newasha@college.edu", undefined, ops)).rejects.toMatchObject({
      code: "auth/requires-recent-login",
    });
    expect(ops.verifyBeforeUpdateEmail).not.toHaveBeenCalled();

    await requestEmailChange(staleUser, "newasha@college.edu", "StrongPass!942", ops);
    expect(ops.reauthenticateWithCredential).toHaveBeenCalledTimes(1);
    expect(ops.verifyBeforeUpdateEmail).toHaveBeenCalledWith(
      staleUser,
      "newasha@college.edu"
    );
  });

  it("supports Google popup re-authentication when password provider is absent", async () => {
    const googleUser = makeFakeUser({
      providerData: [{ providerId: "google.com" } as User["providerData"][number]],
    });
    const ops = makeFakeOps();
    await reauthenticateCurrentUser(googleUser, undefined, ops);
    expect(ops.reauthenticateWithPopup).toHaveBeenCalledTimes(1);
  });

  it("enforces strong password rules and current-password re-auth on password change", async () => {
    const user = makeFakeUser();
    const ops = makeFakeOps();

    await expect(
      changeUserPassword(
        user,
        {
          currentPassword: "OldStrong!942",
          newPassword: "12345678",
          confirmPassword: "12345678",
        },
        ops
      )
    ).rejects.toThrow(/common|sequence/i);
    expect(ops.updatePassword).not.toHaveBeenCalled();

    await changeUserPassword(
      user,
      {
        currentPassword: "OldStrong!942",
        newPassword: "NewStrongVault!77",
        confirmPassword: "NewStrongVault!77",
      },
      ops
    );
    expect(ops.reauthenticateWithCredential).toHaveBeenCalledTimes(1);
    expect(ops.updatePassword).toHaveBeenCalledWith(user, "NewStrongVault!77");
  });

  it("POST /api/account/revoke revokes Firebase refresh tokens for all devices", async () => {
    revokeRefreshTokensMock.mockClear();
    const req = new NextRequest("http://localhost/api/account/revoke", {
      method: "POST",
      headers: { Authorization: "Bearer valid-token" },
    });
    const res = await revokePost(req);
    expect(res.status).toBe(200);
    expect(revokeRefreshTokensMock).toHaveBeenCalledWith("user-profile-1");
  });
});
