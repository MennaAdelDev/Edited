const router = require('express').Router();
const { createHandler } = require('graphql-http/lib/use/express');
const { GraphQLError, Kind } = require('graphql');
const { ZodError } = require('zod');
const env = require('../config/env');
const auth = require('../middleware/auth');
const schema = require('./schema');

const MAX_DEPTH = 7;
const MAX_ROOT_FIELDS = 5; // stops one request from batching many writes with aliases

function limits(context) {
  const depth = (node, seen) => {
    if (node.kind === Kind.FRAGMENT_SPREAD) {
      const name = node.name.value;
      const fragment = context.getFragment(name);
      return fragment && !seen.has(name) ? depth(fragment, new Set(seen).add(name)) : 0;
    }
    if (!node.selectionSet) return 0;
    const own = node.kind === Kind.FIELD ? 1 : 0;
    return own + Math.max(0, ...node.selectionSet.selections.map((s) => depth(s, seen)));
  };
  return {
    OperationDefinition(node) {
      if (node.selectionSet.selections.length > MAX_ROOT_FIELDS) {
        context.reportError(new GraphQLError(`Max ${MAX_ROOT_FIELDS} root fields per operation`));
      }
      if (depth(node, new Set()) > MAX_DEPTH) context.reportError(new GraphQLError('Query is too deep'));
    },
  };
}

// same status codes / messages as the REST error handler
function formatError(err) {
  const cause = err.originalError;
  if (!cause || cause instanceof GraphQLError) return err;
  let status = cause.statusCode || 500;
  let { message } = cause;
  if (cause instanceof ZodError) {
    status = 400;
    message = cause.issues.map((i) => i.message).join(', ');
  }
  if (status >= 500) {
    console.error(cause);
    if (env.NODE_ENV === 'production') message = 'Internal server error';
  }
  return new GraphQLError(message, { path: err.path, extensions: { status } });
}

router.all('/', auth, createHandler({
  schema,
  context: (req) => ({ user: req.raw.user }),
  validationRules: (_req, _args, rules) => [...rules, limits],
  formatError,
}));

module.exports = router;
