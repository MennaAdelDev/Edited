const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');

// Shared by REST, GraphQL and Socket.IO
async function authenticate(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  const user = await User.findById(payload.sub);
  if (!user) throw new ApiError(401, 'User no longer exists');
  if (user.passwordChangedAt && user.passwordChangedAt.getTime() / 1000 > payload.iat) {
    throw new ApiError(401, 'Password changed, please log in again');
  }
  return { user, payload };
}

module.exports = { authenticate };
