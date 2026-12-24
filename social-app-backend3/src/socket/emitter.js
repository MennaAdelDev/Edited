// Holds the io instance so services can emit without depending on the socket server setup
let io = null;

const userRoom = (id) => `user:${id}`;
const postRoom = (id) => `post:${id}`;

module.exports = {
  userRoom,
  postRoom,
  setIO: (instance) => { io = instance; },
  emitToUser: (userId, event, data) => io?.to(userRoom(userId)).emit(event, data),
  emitToPost: (postId, event, data) => io?.to(postRoom(postId)).emit(event, data),
  disconnectUser: (userId) => io?.in(userRoom(userId)).disconnectSockets(true),
};
