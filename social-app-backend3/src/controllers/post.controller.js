const asyncHandler = require('../utils/asyncHandler');
const posts = require('../services/post.service');
const comments = require('../services/comment.service');

const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });
const sendPage = (req, res, { items, total }) =>
  res.json({ success: true, data: items, pagination: paginate(req.query.page, req.query.limit, total) });

// ---------- posts ----------
exports.createPost = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: { post: await posts.createPost(req.user._id, req.body) } });
});

exports.getPost = asyncHandler(async (req, res) => {
  const post = await posts.getVisiblePost(req.user._id, req.params.postId);
  const [data] = await posts.decoratePosts([post], req.user._id);
  res.json({ success: true, data: { post: data } });
});

exports.deletePost = asyncHandler(async (req, res) => {
  await posts.deletePost(req.user._id, req.params.postId);
  res.json({ success: true, message: 'Post deleted' });
});

exports.getFeed = asyncHandler(async (req, res) => sendPage(req, res, await posts.getFeed(req.user._id, req.query)));

exports.getUserPosts = asyncHandler(async (req, res) =>
  sendPage(req, res, await posts.getUserPosts(req.user._id, req.params.id, req.query)));

// ---------- likes ----------
exports.likePost = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await posts.like(req.user._id, req.params.postId) });
});

exports.unlikePost = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await posts.unlike(req.user._id, req.params.postId) });
});

// ---------- comments & replies ----------
// same handlers for both: `:commentId` present on the /replies routes means "reply"
exports.addComment = asyncHandler(async (req, res) => {
  const { postId, commentId } = req.params;
  const comment = await comments.create(req.user._id, postId, req.body.content, commentId);
  res.status(201).json({ success: true, data: { comment } });
});

exports.getComments = asyncHandler(async (req, res) => {
  const { postId, commentId } = req.params;
  sendPage(req, res, await comments.list(req.user._id, postId, req.query, commentId));
});

exports.getComment = asyncHandler(async (req, res) => {
  const { postId, commentId } = req.params;
  res.json({ success: true, data: { comment: await comments.getOne(req.user._id, postId, commentId) } });
});

exports.updateComment = asyncHandler(async (req, res) => {
  const { postId, commentId } = req.params;
  const comment = await comments.update(req.user._id, postId, commentId, req.body.content);
  res.json({ success: true, data: { comment } });
});

exports.deleteComment = asyncHandler(async (req, res) => {
  const { postId, commentId } = req.params;
  await comments.remove(req.user._id, postId, commentId);
  res.json({ success: true, message: 'Comment deleted' });
});
