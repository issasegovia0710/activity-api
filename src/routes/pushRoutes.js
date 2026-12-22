const express = require('express');
const { verificarToken } = require('../middlewares/authMiddleware');
const pushController = require('../controllers/pushController');

const router = express.Router();

router.get('/clave-publica', pushController.verClavePublica);
router.get('/cron', pushController.cron);
router.post('/cron', pushController.cron);

router.post('/suscribir', verificarToken, pushController.suscribir);
router.post('/desuscribir', verificarToken, pushController.desuscribir);
router.post('/probar', verificarToken, pushController.probar);

module.exports = router;
