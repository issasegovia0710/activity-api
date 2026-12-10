// Compatibilidad con la app anterior a la 2.1.0: GET /api/mascota devuelve la mascota líder.
const express = require('express');
const router = express.Router();

const mascotasController = require('../controllers/mascotasController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.get('/', mascotasController.verMascotaLider);

module.exports = router;
