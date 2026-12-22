const express = require('express');
const router = express.Router();

const actividadesController = require('../controllers/actividadesController');
const dailyActivitiesController = require('../controllers/dailyActivitiesController');
const { verificarToken } = require('../middlewares/authMiddleware');

router.use(verificarToken);

// ===============================
// ACTIVIDADES NORMALES
// ===============================

router.get('/tipos', actividadesController.verTiposDelUsuario);
router.get('/resumen', actividadesController.verResumen);
router.get('/', actividadesController.verActividadesDelUsuario);
router.post('/procesar-vencidas', actividadesController.procesarVencidas);

// Prioridades: guardar el orden completo después de arrastrar y soltar
router.put('/prioridades/reordenar', actividadesController.reordenarPrioridades);

// Submisiones
router.put('/submisiones/:subId', actividadesController.editarSubmision);
router.delete('/submisiones/:subId', actividadesController.eliminarSubmision);

// ===============================
// ACTIVIDADES DIARIAS
// Base: /api/actividades/diarias
// ===============================

router.get('/diarias', dailyActivitiesController.verActividadesDiariasDelUsuario);
router.get('/diarias/hoy', dailyActivitiesController.verActividadesDiariasDeHoy);
router.put('/diarias/:id/completar-hoy', dailyActivitiesController.completarActividadDiariaHoy);
router.put('/diarias/submisiones/:subId', dailyActivitiesController.editarSubmisionDiaria);
router.delete('/diarias/submisiones/:subId', dailyActivitiesController.eliminarSubmisionDiaria);
router.get('/diarias/:id/submisiones', dailyActivitiesController.verSubmisionesDiaria);
router.post('/diarias/:id/submisiones', dailyActivitiesController.agregarSubmisionDiaria);
router.put('/diarias/:id/descripcion', dailyActivitiesController.editarDescripcionDiaria);
router.get('/diarias/:id', dailyActivitiesController.verActividadDiariaPorId);
router.post('/diarias', dailyActivitiesController.agregarActividadDiaria);
router.put('/diarias/:id', dailyActivitiesController.editarActividadDiaria);
router.put('/diarias/:id/estado', dailyActivitiesController.cambiarEstadoActividadDiaria);
router.delete('/diarias/:id', dailyActivitiesController.eliminarActividadDiaria);

// ===============================
// ACTIVIDADES NORMALES DINÁMICAS
// Estas van al final
// ===============================

router.get('/:id/submisiones', actividadesController.verSubmisiones);
router.post('/:id/submisiones', actividadesController.agregarSubmision);
router.get('/:id', actividadesController.verActividadPorId);
router.post('/', actividadesController.agregarActividad);
router.put('/:id/completar', actividadesController.completarActividad);
router.put('/:id/orden-prioridad', actividadesController.actualizarOrdenPrioridad);
router.put('/:id/cierre', actividadesController.editarCierreActividad);
router.put('/:id/descripcion', actividadesController.editarDescripcion);
router.put('/:id/multiplicador', actividadesController.usarMultiplicador);
router.delete('/:id/multiplicador', actividadesController.quitarMultiplicador);
router.put('/:id', actividadesController.editarActividad);
router.delete('/:id', actividadesController.eliminarActividad);

module.exports = router;
