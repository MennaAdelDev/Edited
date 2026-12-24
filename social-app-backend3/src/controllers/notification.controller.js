const asyncHandler = require('../utils/asyncHandler');
const service = require('../services/notification.service');

const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

exports.list = asyncHandler(async (req, res) => {
  const { page, limit } = req.query;
  const { items, total, unreadCount, unseenCount } = await service.list(req.user._id, req.query);
  res.json({
    success: true, data: items, unread_count: unreadCount, unseen_count: unseenCount,
    pagination: paginate(page, limit, total),
  });
});

exports.unreadCount = asyncHandler(async (req, res) => {
  const [unread, unseen] = await Promise.all([
    service.countUnread(req.user._id), service.countUnseen(req.user._id),
  ]);
  res.json({ success: true, data: { unread_count: unread, unseen_count: unseen } });
});

exports.getOne = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { notification: await service.getOne(req.user._id, req.params.id) } });
});

exports.markSeen = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.markSeen(req.user._id, req.body.ids) });
});

exports.markRead = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { notification: await service.markRead(req.user._id, req.params.id) } });
});

exports.markAllRead = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.markAllRead(req.user._id) });
});

exports.remove = asyncHandler(async (req, res) => {
  await service.remove(req.user._id, req.params.id);
  res.json({ success: true, message: 'Notification deleted' });
});

exports.removeAll = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.removeAll(req.user._id) });
});
