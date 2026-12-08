// Server side of phone notifications: the web-push library, kept out of shared code.
import webpush from "web-push";
import { vapid, type Message, type PushSub, type Sender } from "./alerts.ts";
import type { Store } from "./store.ts";

export async function pushKeys(store: Store) {
  return vapid(store, () => webpush.generateVAPIDKeys());
}

export async function pushSender(store: Store): Promise<Sender> {
  const keys = await pushKeys(store);
  return async (sub: PushSub, msg: Message) => {
    try {
      await webpush.sendNotification(sub, JSON.stringify(msg), {
        TTL: 6 * 3600,
        vapidDetails: { subject: "https://vado.digital", publicKey: keys.publicKey, privateKey: keys.privateKey },
      });
      return "ok";
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      return code === 404 || code === 410 ? "gone" : "error";
    }
  };
}
