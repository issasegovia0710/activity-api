const express = require('express');
const router = express.Router();

const iaController = require('../controllers/iaController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.post('/redactar', iaController.redactar);

module.exports = router;
