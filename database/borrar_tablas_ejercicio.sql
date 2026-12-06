-- OPCIONAL: borra para siempre las tablas de ejercicio y sus datos.
-- La API y la app ya no las usan, así que pueden quedarse sin problema.
-- Ejecútalo solo si estás seguro: no se puede deshacer. Haz un respaldo antes.
USE `actvitydaylife`;

DROP TABLE IF EXISTS `actividades_ejercicios_logs`;
DROP TABLE IF EXISTS `actividades_ejercicios_detalle`;
DROP TABLE IF EXISTS `actividades_ejercicios`;
DROP TABLE IF EXISTS `ejercicios`;
