const router = require('express').Router();
const c = require('../controllers/notification.controller');
const v = require('../validators/notification.validators');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');

router.use(auth);

// fixed paths first, then "/:id"
router.get('/', validate({ query: v.list }), c.list);
router.delete('/', c.removeAll);
router.get('/unread-count', c.unreadCount);
router.patch('/seen', validate({ body: v.seen }), c.markSeen);
router.patch('/read-all', c.markAllRead);
router.get('/:id', validate({ params: v.idParam }), c.getOne);
router.patch('/:id/read', validate({ params: v.idParam }), c.markRead);
router.delete('/:id', validate({ params: v.idParam }), c.remove);

module.exports = router;
