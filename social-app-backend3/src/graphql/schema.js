const {
  GraphQLSchema, GraphQLObjectType, GraphQLString, GraphQLInt, GraphQLBoolean, GraphQLID,
  GraphQLList, GraphQLNonNull,
} = require('graphql');
const posts = require('../services/post.service');
const comments = require('../services/comment.service');
const notifications = require('../services/notification.service');
const postV = require('../validators/post.validators');
const { objectId, pagination } = require('../validators/common');

const nn = (type) => new GraphQLNonNull(type);
const list = (type) => nn(new GraphQLList(nn(type)));
const id = (value) => objectId.parse(value);
const ID_ARG = { type: nn(GraphQLID) };
const PAGE_ARGS = { page: { type: GraphQLInt }, limit: { type: GraphQLInt } };
const page = ({ page: p, limit }) => pagination.parse({ page: p ?? undefined, limit: limit ?? undefined });
const date = (key) => ({ type: GraphQLString, resolve: (o) => o[key] && new Date(o[key]).toISOString() });

// public fields only (no email / password)
const UserType = new GraphQLObjectType({
  name: 'User',
  fields: {
    _id: { type: nn(GraphQLID) },
    username: { type: nn(GraphQLString) },
    name: { type: nn(GraphQLString) },
    avatar: { type: GraphQLString },
  },
});

const CommentType = new GraphQLObjectType({
  name: 'Comment',
  fields: () => ({
    _id: { type: nn(GraphQLID) },
    post: { type: nn(GraphQLID) },
    parent: { type: GraphQLID },
    content: { type: nn(GraphQLString) },
    author: { type: UserType },
    createdAt: date('createdAt'),
    replies: {
      type: list(CommentType),
      args: PAGE_ARGS,
      resolve: async (c, args, { user }) =>
        (c.parent ? [] : (await comments.list(user._id, String(c.post), page(args), String(c._id))).items),
    },
  }),
});

const PostType = new GraphQLObjectType({
  name: 'Post',
  fields: {
    _id: { type: nn(GraphQLID) },
    content: { type: GraphQLString },
    images: { type: list(GraphQLString) },
    likesCount: { type: nn(GraphQLInt) },
    commentsCount: { type: nn(GraphQLInt) },
    likedByMe: { type: nn(GraphQLBoolean) },
    author: { type: UserType },
    createdAt: date('createdAt'),
    comments: {
      type: list(CommentType),
      args: PAGE_ARGS,
      resolve: async (p, args, { user }) => (await comments.list(user._id, String(p._id), page(args))).items,
    },
  },
});

const NotificationType = new GraphQLObjectType({
  name: 'Notification',
  fields: {
    notification_id: { type: nn(GraphQLID) },
    type: { type: nn(GraphQLString) },
    target_id: { type: nn(GraphQLID) },
    target_type: { type: nn(GraphQLString) },
    sender: { type: UserType },
    is_seen: { type: nn(GraphQLBoolean) },
    is_read: { type: nn(GraphQLBoolean) },
    seen_at: date('seen_at'),
    created_at: date('created_at'),
  },
});

const postPage = (name) => new GraphQLObjectType({
  name, fields: { items: { type: list(PostType) }, total: { type: nn(GraphQLInt) } },
});
const PostPage = postPage('PostPage');

const NotificationPage = new GraphQLObjectType({
  name: 'NotificationPage',
  fields: {
    items: { type: list(NotificationType) },
    total: { type: nn(GraphQLInt) },
    unreadCount: { type: nn(GraphQLInt) },
    unseenCount: { type: nn(GraphQLInt) },
  },
});

const LikeResult = new GraphQLObjectType({
  name: 'LikeResult',
  fields: { likesCount: { type: nn(GraphQLInt) }, likedByMe: { type: nn(GraphQLBoolean) } },
});

const getPost = async (userId, postId) => {
  const post = await posts.getVisiblePost(userId, id(postId));
  return (await posts.decoratePosts([post], userId))[0];
};

const query = new GraphQLObjectType({
  name: 'Query',
  fields: {
    me: { type: nn(UserType), resolve: (_, __, { user }) => user },
    post: { type: nn(PostType), args: { postId: ID_ARG }, resolve: (_, a, { user }) => getPost(user._id, a.postId) },
    feed: { type: nn(PostPage), args: PAGE_ARGS, resolve: (_, a, { user }) => posts.getFeed(user._id, page(a)) },
    userPosts: {
      type: nn(PostPage),
      args: { userId: ID_ARG, ...PAGE_ARGS },
      resolve: (_, a, { user }) => posts.getUserPosts(user._id, id(a.userId), page(a)),
    },
    comment: {
      type: nn(CommentType),
      args: { postId: ID_ARG, commentId: ID_ARG },
      resolve: (_, a, { user }) => comments.getOne(user._id, id(a.postId), id(a.commentId)),
    },
    notifications: {
      type: nn(NotificationPage),
      args: { ...PAGE_ARGS, unread: { type: GraphQLBoolean } },
      resolve: (_, a, { user }) => notifications.list(user._id, { ...page(a), unread: a.unread }),
    },
  },
});

const content = (value) => postV.createComment.parse({ content: value }).content;
const CONTENT_ARG = { type: nn(GraphQLString) };
const COMMENT_ARGS = { postId: ID_ARG, commentId: ID_ARG };

const mutation = new GraphQLObjectType({
  name: 'Mutation',
  fields: {
    createPost: {
      type: nn(PostType),
      args: { content: { type: GraphQLString }, images: { type: new GraphQLList(nn(GraphQLString)) } },
      resolve: (_, a, { user }) => posts.createPost(user._id, postV.createPost.parse({
        content: a.content ?? undefined, images: a.images ?? undefined,
      })),
    },
    deletePost: {
      type: nn(GraphQLBoolean),
      args: { postId: ID_ARG },
      resolve: async (_, a, { user }) => { await posts.deletePost(user._id, id(a.postId)); return true; },
    },
    likePost: { type: nn(LikeResult), args: { postId: ID_ARG }, resolve: (_, a, { user }) => posts.like(user._id, id(a.postId)) },
    unlikePost: { type: nn(LikeResult), args: { postId: ID_ARG }, resolve: (_, a, { user }) => posts.unlike(user._id, id(a.postId)) },
    createComment: {
      type: nn(CommentType),
      args: { postId: ID_ARG, content: CONTENT_ARG },
      resolve: (_, a, { user }) => comments.create(user._id, id(a.postId), content(a.content)),
    },
    createReply: {
      type: nn(CommentType),
      args: { ...COMMENT_ARGS, content: CONTENT_ARG },
      resolve: (_, a, { user }) => comments.create(user._id, id(a.postId), content(a.content), id(a.commentId)),
    },
    updateComment: { // comments and replies
      type: nn(CommentType),
      args: { ...COMMENT_ARGS, content: CONTENT_ARG },
      resolve: (_, a, { user }) => comments.update(user._id, id(a.postId), id(a.commentId), content(a.content)),
    },
    deleteComment: { // comments and replies
      type: nn(GraphQLBoolean),
      args: COMMENT_ARGS,
      resolve: async (_, a, { user }) => { await comments.remove(user._id, id(a.postId), id(a.commentId)); return true; },
    },
    markNotificationsSeen: { // returns how many changed
      type: nn(GraphQLInt),
      args: { ids: { type: new GraphQLList(nn(GraphQLID)) } },
      resolve: async (_, a, { user }) => (await notifications.markSeen(user._id, a.ids?.map(id))).updated,
    },
    markNotificationRead: {
      type: nn(NotificationType),
      args: { id: ID_ARG },
      resolve: (_, a, { user }) => notifications.markRead(user._id, id(a.id)),
    },
    deleteNotification: {
      type: nn(GraphQLBoolean),
      args: { id: ID_ARG },
      resolve: async (_, a, { user }) => { await notifications.remove(user._id, id(a.id)); return true; },
    },
  },
});

module.exports = new GraphQLSchema({ query, mutation });
