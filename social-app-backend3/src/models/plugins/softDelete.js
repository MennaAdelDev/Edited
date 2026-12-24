/**
 * Soft delete: documents are marked with `deletedAt` instead of being removed.
 * Query/aggregate hooks hide them everywhere. Pass { withDeleted: true } to include them.
 */
const QUERY_HOOKS = [
  'find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'updateOne', 'updateMany',
];

module.exports = function softDelete(schema) {
  schema.add({ deletedAt: { type: Date, default: null } });

  schema.pre(QUERY_HOOKS, function hideDeleted() {
    if (this.getOptions().withDeleted || this.getFilter().deletedAt !== undefined) return;
    this.where({ deletedAt: null });
  });

  schema.pre('aggregate', function hideDeletedInPipeline() {
    if (!this.options.withDeleted) this.pipeline().unshift({ $match: { deletedAt: null } });
  });

  schema.statics.softDeleteMany = function softDeleteMany(filter) {
    return this.updateMany(filter, { deletedAt: new Date() });
  };
  // returns the document that was deleted, or null
  schema.statics.softDeleteOne = function softDeleteOne(filter) {
    return this.findOneAndUpdate(filter, { deletedAt: new Date() }, { new: true });
  };
};
