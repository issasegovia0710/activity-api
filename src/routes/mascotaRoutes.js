const express = require('express');
const router = express.Router();

const mascotaController = require('../controllers/mascotaController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.get('/', mascotaController.verMascota);
router.post('/invertir', mascotaController.invertirExp);
router.post('/interactuar', mascotaController.interactuar);
router.put('/nombre', mascotaController.cambiarNombre);

module.exports = router;
