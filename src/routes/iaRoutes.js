const express = require('express');
const router = express.Router();

const iaController = require('../controllers/iaController');
const { verificarToken } = require('../middlewares/authMiddleware');

// Diagnóstico público (no muestra llaves): ¿está configurada la IA?
router.get('/estado', iaController.estado);

router.post('/redactar', verificarToken, iaController.redactar);

module.exports = router;
