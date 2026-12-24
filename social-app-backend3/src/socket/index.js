const { Server } = require('socket.io');
const env = require('../config/env');
const { authenticate } = require('../services/auth.service');
const { getVisiblePost } = require('../services/post.service');
const notifications = require('../services/notification.service');
const v = require('../validators/notification.validators');
const { objectId } = require('../validators/common');
const { setIO, userRoom, postRoom } = require('./emitter');

// Wraps an event handler: validates nothing crashes the process and answers through the ack
const handle = (fn) => async (payload, ack) => {
  const reply = typeof ack === 'function' ? ack : () => {};
  try {
    reply({ success: true, data: await fn(payload || {}) });
  } catch (err) {
    reply({ success: false, message: err.statusCode ? err.message : 'Request failed' });
  }
};

module.exports = function initSocket(server) {
  const io = new Server(server, { cors: { origin: env.CLIENT_URL.split(','), credentials: true } });

  // handshake auth: io(url, { auth: { token: accessToken } })
  io.use(async (socket, next) => {
    try {
      const { user, payload } = await authenticate(socket.handshake.auth?.token);
      socket.data.userId = user._id;
      socket.data.expiresAt = payload.exp * 1000;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, expiresAt } = socket.data;
    socket.join(userRoom(userId));
    // the socket must not outlive its access token
    const timer = setTimeout(() => socket.disconnect(true), Math.min(expiresAt - Date.now(), 2 ** 31 - 1));
    socket.on('disconnect', () => clearTimeout(timer));

    socket.on('post:join', handle(async ({ postId }) => {
      const post = await getVisiblePost(userId, objectId.parse(postId)); // private-account rule
      await socket.join(postRoom(post._id));
      return { postId: String(post._id) };
    }));
    socket.on('post:leave', handle(async ({ postId }) => {
      await socket.leave(postRoom(objectId.parse(postId)));
      return { postId };
    }));
    socket.on('notification:seen', handle((payload) => notifications.markSeen(userId, v.seen.parse(payload).ids)));
  });

  setIO(io);
  return io;
};
