import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

function getIstDateString(date = new Date()): string {
  // Format YYYY-MM-DD in Asia/Kolkata for Indian student daily streaks
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getYesterdayIstDateString(now = new Date()): string {
  return getIstDateString(new Date(now.getTime() - 24 * 60 * 60 * 1000));
}

export async function touchDailyStreak(db: Firestore, uid: string): Promise<number> {
  const userRef = db.collection("users").doc(uid);
  const today = getIstDateString();
  const yesterday = getYesterdayIstDateString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const data = snap.exists ? snap.data() || {} : {};
    const lastDate = typeof data.lastStudyDate === "string" ? data.lastStudyDate : null;
    const currentStreak = Number(data.streakCount ?? 0);

    let nextStreak = currentStreak;
    if (lastDate === today) {
      nextStreak = Math.max(1, currentStreak);
    } else if (lastDate === yesterday) {
      nextStreak = currentStreak + 1;
    } else {
      nextStreak = 1;
    }

    tx.set(
      userRef,
      {
        streakCount: nextStreak,
        lastStudyDate: today,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return nextStreak;
  });
}
