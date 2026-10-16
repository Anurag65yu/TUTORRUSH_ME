import Notification from "../models/Notification.js";

async function notify({
  userId,
  type,
  title,
  message,
  relatedEntityType,
  relatedEntityId,
  session,
}) {
  return Notification.create([{
    userId,
    type,
    title,
    message,
    relatedEntityType,
    relatedEntityId,
  }], session ? { session } : undefined);
}

export { notify };
