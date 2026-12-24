const Notification = require('../models/Notification');
const ApiError = require('../utils/ApiError');
const { emitToUser } = require('../socket/emitter');

// Types that must exist only once per (recipient, sender, type, target) -> upsert instead of insert
const SINGLETON_TYPES = new Set(['follow', 'follow_request', 'follow_accept', 'like']);
const SENDER_FIELDS = 'username name avatar';

const log = (action) => (err) => console.error(`[notification] ${action} failed:`, err.message);

// Shape one notification for the client (sender_id stays an id, populated user goes in `sender`)
const serialize = (n) => ({
  notification_id: n._id,
  recipient_id: n.recipient_id,
  sender_id: n.sender_id?._id,
  sender: n.sender_id,
  type: n.type,
  target_id: n.target_id,
  target_type: n.target_type,
  is_seen: Boolean(n.is_seen),
  seen_at: n.seen_at || null,
  is_read: n.is_read,
  created_at: n.created_at,
});

const countUnread = (userId) => Notification.countDocuments({ recipient_id: userId, is_read: false });
const countUnseen = (userId) => Notification.countDocuments({ recipient_id: userId, is_seen: { $ne: true } });

/**
 * Create a notification and push it in real time. Never throws: a failed alert must not break
 * the main action (following, liking, commenting...). Self-notifications are skipped.
 */
async function notify({ recipient, sender, type, target, targetType }) {
  try {
    if (String(recipient) === String(sender)) return null;
    const doc = { recipient_id: recipient, sender_id: sender, type, target_id: target, target_type: targetType };
    const n = SINGLETON_TYPES.has(type)
      ? await Notification.findOneAndUpdate(
        doc, { $set: { is_read: false, is_seen: false, seen_at: null } }, { upsert: true, new: true }
      )
      : await Notification.create(doc);
    await n.populate('sender_id', SENDER_FIELDS);
    emitToUser(recipient, 'notification:new', {
      notification: serialize(n), unseen_count: await countUnseen(recipient),
    });
    return n;
  } catch (err) {
    log('create')(err);
    return null;
  }
}

// Remove notifications matching `filter` (after unfollow / unlike / post deletion). Never throws.
const removeNotifications = (filter) => Notification.softDeleteMany(filter).catch(log('delete'));

async function list(userId, { page, limit, unread }) {
  const filter = { recipient_id: userId, ...(unread && { is_read: false }) };
  const [rows, total, unreadCount, unseenCount] = await Promise.all([
    Notification.find(filter).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('sender_id', SENDER_FIELDS).lean(),
    Notification.countDocuments(filter),
    countUnread(userId),
    countUnseen(userId),
  ]);
  return {
    items: rows.filter((n) => n.sender_id).map(serialize), // skip alerts whose sender was deleted
    total, unreadCount, unseenCount,
  };
}

const notFound = () => new ApiError(404, 'Notification not found');

async function getOne(userId, id) {
  const n = await Notification.findOne({ _id: id, recipient_id: userId }).populate('sender_id', SENDER_FIELDS);
  if (!n) throw notFound();
  return serialize(n);
}

// ids omitted => mark everything as seen
async function markSeen(userId, ids) {
  const result = await Notification.updateMany(
    { recipient_id: userId, is_seen: { $ne: true }, ...(ids && { _id: { $in: ids } }) },
    { is_seen: true, seen_at: new Date() }
  );
  const data = { updated: result.modifiedCount, unseen_count: await countUnseen(userId) };
  emitToUser(userId, 'notification:seen', { ids: ids || null, ...data }); // sync other devices
  return data;
}

// reading implies seeing
async function markRead(userId, id) {
  await markSeen(userId, [id]);
  const n = await Notification.findOneAndUpdate({ _id: id, recipient_id: userId }, { is_read: true }, { new: true })
    .populate('sender_id', SENDER_FIELDS);
  if (!n) throw notFound();
  return serialize(n);
}

async function markAllRead(userId) {
  await markSeen(userId);
  const result = await Notification.updateMany({ recipient_id: userId, is_read: false }, { is_read: true });
  return { updated: result.modifiedCount };
}

async function remove(userId, id) {
  if (!(await Notification.softDeleteOne({ _id: id, recipient_id: userId }))) throw notFound();
}

async function removeAll(userId) {
  const result = await Notification.softDeleteMany({ recipient_id: userId });
  return { deleted: result.modifiedCount };
}

module.exports = {
  notify, removeNotifications, list, getOne, markSeen, markRead, markAllRead, remove, removeAll,
  countUnread, countUnseen,
};
