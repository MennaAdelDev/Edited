const mongoose = require('mongoose');
const softDelete = require('./plugins/softDelete');

const likeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
likeSchema.index({ user: 1, post: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } }); // one live like per user per post
likeSchema.index({ post: 1, createdAt: -1 });

likeSchema.plugin(softDelete);

module.exports = mongoose.model('Like', likeSchema);
