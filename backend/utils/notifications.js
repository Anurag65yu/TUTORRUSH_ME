const Notification = require("../models/Notification");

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

module.exports = { notify };
