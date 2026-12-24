const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app');
const initSocket = require('./socket');
const Like = require('./models/Like');
const Follow = require('./models/Follow');

(async () => {
  await connectDB();
  // replaces the old unique indexes with the soft-delete aware (partial) ones
  await Promise.all([Like.syncIndexes(), Follow.syncIndexes()]);
  const server = app.listen(env.PORT, () =>
    console.log(`Server running on port ${env.PORT} (${env.NODE_ENV})`)
  );

  const io = initSocket(server);

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down...`);
    io.close(async () => { // also closes the HTTP server
      await mongoose.connection.close();
      process.exit(0);
    });
  };
  ['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => shutdown(s)));
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled rejection:', err);
    shutdown('unhandledRejection');
  });
})().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
