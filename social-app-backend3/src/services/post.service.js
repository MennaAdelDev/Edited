const Post = require('../models/Post');
const Like = require('../models/Like');
const Comment = require('../models/Comment');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { ensureCanView } = require('./follow.service');
const Follow = require('../models/Follow');
const { notify, removeNotifications } = require('./notification.service');

const AUTHOR_FIELDS = 'username name avatar isPrivate';

// Load a post and make sure the viewer is allowed to see it (private-account rule)
async function getVisiblePost(meId, postId) {
  const post = await Post.findById(postId);
  if (!post) throw new ApiError(404, 'Post not found');
  const author = await User.findById(post.author).select('isPrivate');
  if (!author) throw new ApiError(404, 'Post not found');
  await ensureCanView(meId, author);
  return post;
}

// Attach `author` + `likedByMe` to a list of posts
async function decoratePosts(posts, meId) {
  const ids = posts.map((p) => p._id);
  const [likes, authors] = await Promise.all([
    Like.find({ user: meId, post: { $in: ids } }).select('post').lean(),
    User.find({ _id: { $in: posts.map((p) => p.author) } }).select(AUTHOR_FIELDS).lean(),
  ]);
  const liked = new Set(likes.map((l) => String(l.post)));
  const byId = new Map(authors.map((u) => [String(u._id), u]));
  return posts
    .map((p) => {
      const obj = typeof p.toObject === 'function' ? p.toObject() : p;
      const author = byId.get(String(obj.author));
      if (!author) return null;
      delete obj.__v;
      return { ...obj, author, likedByMe: liked.has(String(obj._id)) };
    })
    .filter(Boolean);
}

// Soft-delete the matching comments + their replies, and keep commentsCount correct
async function deleteComments(filter) {
  const roots = await Comment.find(filter).select('_id post').lean();
  if (!roots.length) return;
  const replies = await Comment.find({ parent: { $in: roots.map((c) => c._id) } }).select('_id post').lean();
  const all = new Map([...roots, ...replies].map((c) => [String(c._id), c]));
  await Comment.softDeleteMany({ _id: { $in: [...all.keys()] } });
  await Post.bulkWrite(
    [...all.values()].map((c) => ({ updateOne: { filter: { _id: c.post }, update: { $inc: { commentsCount: -1 } } } }))
  );
}

async function createPost(userId, input) {
  const post = await Post.create({ author: userId, ...input });
  const [data] = await decoratePosts([post], userId);
  return data;
}

// Feed = my posts + posts of everyone I follow (accepted), newest first
async function getFeed(userId, { page, limit }) {
  const following = await Follow.find({ follower: userId, status: 'accepted' }).select('following').lean();
  return paginatePosts(userId, { author: { $in: [userId, ...following.map((f) => f.following)] } }, page, limit);
}

async function getUserPosts(userId, targetId, { page, limit }) {
  const target = await User.findById(targetId).select('isPrivate');
  if (!target) throw new ApiError(404, 'User not found');
  await ensureCanView(userId, target);
  return paginatePosts(userId, { author: target._id }, page, limit);
}

async function paginatePosts(userId, filter, page, limit) {
  const [posts, total] = await Promise.all([
    Post.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Post.countDocuments(filter),
  ]);
  return { items: await decoratePosts(posts, userId), total };
}

async function like(userId, postId) {
  const post = await getVisiblePost(userId, postId);
  try {
    await Like.create({ user: userId, post: post._id });
  } catch (e) {
    if (e.code === 11000) throw new ApiError(409, 'You already liked this post');
    throw e;
  }
  const updated = await Post.findByIdAndUpdate(post._id, { $inc: { likesCount: 1 } }, { new: true }).select('likesCount');
  await notify({ recipient: post.author, sender: userId, type: 'like', target: post._id, targetType: 'Post' });
  return { likesCount: updated.likesCount, likedByMe: true };
}

async function unlike(userId, postId) {
  if (!(await Like.softDeleteOne({ user: userId, post: postId }))) {
    throw new ApiError(404, 'You have not liked this post');
  }
  const updated = await Post.findByIdAndUpdate(postId, { $inc: { likesCount: -1 } }, { new: true }).select('likesCount');
  await removeNotifications({ sender_id: userId, type: 'like', target_id: postId });
  return { likesCount: Math.max(updated ? updated.likesCount : 0, 0), likedByMe: false };
}

// Soft-delete a post and everything attached to it
async function deletePost(userId, postId) {
  const post = await Post.findById(postId).select('author');
  if (!post) throw new ApiError(404, 'Post not found');
  if (String(post.author) !== String(userId)) throw new ApiError(403, 'You can only delete your own posts');
  await Promise.all([
    Like.softDeleteMany({ post: post._id }),
    Comment.softDeleteMany({ post: post._id }),
    removeNotifications({ target_type: 'Post', target_id: post._id }),
    Post.softDeleteOne({ _id: post._id }),
  ]);
}

// Account deletion: remove the user's posts + undo the counters of their likes/comments elsewhere
async function cleanupUserContent(userId) {
  const [likes, posts] = await Promise.all([
    Like.find({ user: userId }).select('post').lean(),
    Post.find({ author: userId }).select('_id').lean(),
  ]);
  if (likes.length) {
    await Post.bulkWrite(
      likes.map((l) => ({ updateOne: { filter: { _id: l.post }, update: { $inc: { likesCount: -1 } } } }))
    );
  }
  await deleteComments({ author: userId });

  const postIds = posts.map((p) => p._id);
  await Promise.all([
    Like.softDeleteMany({ $or: [{ user: userId }, { post: { $in: postIds } }] }),
    Comment.softDeleteMany({ post: { $in: postIds } }),
    removeNotifications({ target_type: 'Post', target_id: { $in: postIds } }),
    Post.softDeleteMany({ author: userId }),
  ]);
}

module.exports = {
  AUTHOR_FIELDS, getVisiblePost, decoratePosts, deleteComments, cleanupUserContent,
  createPost, getFeed, getUserPosts, like, unlike, deletePost,
};
