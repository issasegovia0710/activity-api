const express = require('express');
const router = express.Router();

const mascotasController = require('../controllers/mascotasController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

// Estado completo: mascotas, equipo, estancia, monedas, objetos, tienda y ruleta
router.get('/', mascotasController.verEstado);

// Tienda (abre el 20 de diciembre)
router.post('/tienda/comprar', mascotasController.comprar);

// Ruleta de la tortuga
router.get('/ruleta', mascotasController.verRuleta);
router.post('/ruleta/girar', mascotasController.girarRuleta);

// Acciones sobre una mascota
router.post('/:id/invertir', mascotasController.invertirExp);
router.post('/:id/interactuar', mascotasController.interactuar);
router.post('/:id/recuperar', mascotasController.recuperarExp);
router.put('/:id/nombre', mascotasController.cambiarNombre);
router.put('/:id/posicion', mascotasController.cambiarPosicion);
router.put('/:id/equipar', mascotasController.equipar);
router.put('/:id/desequipar', mascotasController.desequipar);

module.exports = router;
