const Post = require('../models/Post');
const Comment = require('../models/Comment');
const ApiError = require('../utils/ApiError');
const { getVisiblePost, deleteComments, AUTHOR_FIELDS } = require('./post.service');
const { notify } = require('./notification.service');
const { emitToPost } = require('../socket/emitter');

// Loads a comment of a post the viewer is allowed to see
async function getVisibleComment(userId, postId, commentId) {
  const post = await getVisiblePost(userId, postId);
  const comment = await Comment.findOne({ _id: commentId, post: post._id });
  if (!comment) throw new ApiError(404, 'Comment not found');
  return { post, comment };
}

const withAuthor = async (comment) => (await comment.populate('author', AUTHOR_FIELDS)).toJSON();

// parentId set => reply (one level only)
async function create(userId, postId, content, parentId = null) {
  let post;
  let parent = null;
  if (parentId) {
    ({ post, comment: parent } = await getVisibleComment(userId, postId, parentId));
    if (parent.parent) throw new ApiError(400, 'You can only reply to a top-level comment');
  } else {
    post = await getVisiblePost(userId, postId);
  }

  const comment = await Comment.create({ post: post._id, author: userId, parent: parentId, content });
  await Post.updateOne({ _id: post._id }, { $inc: { commentsCount: 1 } });

  const base = { sender: userId, target: post._id, targetType: 'Post' };
  if (parent) await notify({ ...base, recipient: parent.author, type: 'reply' });
  // the post owner gets one alert, not two, when the reply is to their own comment
  if (!parent || String(parent.author) !== String(post.author)) {
    await notify({ ...base, recipient: post.author, type: 'comment' });
  }

  const data = await withAuthor(comment);
  emitToPost(post._id, 'comment:new', data);
  return data;
}

// parentId null => top-level comments (newest first), otherwise replies (oldest first)
async function list(userId, postId, { page, limit }, parentId = null) {
  if (parentId) await getVisibleComment(userId, postId, parentId);
  else await getVisiblePost(userId, postId);

  const filter = { post: postId, parent: parentId };
  const [rows, total] = await Promise.all([
    Comment.find(filter).sort({ createdAt: parentId ? 1 : -1 }).skip((page - 1) * limit).limit(limit)
      .populate('author', AUTHOR_FIELDS),
    Comment.countDocuments(filter),
  ]);
  return { items: rows.filter((c) => c.author).map((c) => c.toJSON()), total };
}

async function getOne(userId, postId, commentId) {
  const { comment } = await getVisibleComment(userId, postId, commentId);
  return withAuthor(comment);
}

async function update(userId, postId, commentId, content) {
  const { comment } = await getVisibleComment(userId, postId, commentId);
  if (String(comment.author) !== String(userId)) throw new ApiError(403, 'You can only edit your own comments');
  comment.content = content;
  await comment.save();
  const data = await withAuthor(comment);
  emitToPost(postId, 'comment:updated', data);
  return data;
}

// Comment author or post owner; replies are deleted with their parent
async function remove(userId, postId, commentId) {
  const [post, comment] = await Promise.all([
    Post.findById(postId).select('author'),
    Comment.findOne({ _id: commentId, post: postId }),
  ]);
  if (!post || !comment) throw new ApiError(404, 'Comment not found');
  const me = String(userId);
  if (String(comment.author) !== me && String(post.author) !== me) {
    throw new ApiError(403, 'You cannot delete this comment');
  }
  await deleteComments({ _id: comment._id });
  emitToPost(postId, 'comment:deleted', { postId: String(postId), commentId: String(commentId) });
}

module.exports = { create, list, getOne, update, remove };
