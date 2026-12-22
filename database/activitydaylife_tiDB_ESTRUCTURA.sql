-- Activity Day Life: estructura TiDB Cloud
-- Fuente: estructura de activitydaylife.sql, respaldo 29/09/2026
-- IMPORTANTE: el archivo contiene la estructura completa de 7 tablas, NO los datos.
-- Para crear el dump con todos los INSERT originales, ejecutar convert_mysql_dump.py
-- sobre el respaldo activitydaylife.sql original. No ejecutar sobre una base con datos.
CREATE DATABASE IF NOT EXISTS `actvitydaylife`
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE `actvitydaylife`;

CREATE TABLE IF NOT EXISTS `usuario` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nombre_usuario` varchar(100) NOT NULL,
  `correo` varchar(150) NOT NULL,
  `contrasena` varchar(255) NOT NULL,
  `exp` int DEFAULT '0',
  `nivel` int NOT NULL DEFAULT '1',
  `status` varchar(20) DEFAULT 'activo',
  `alta` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `correo` (`correo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `nivel` (
  `id` int NOT NULL AUTO_INCREMENT,
  `nivel` int NOT NULL,
  `exp_necesario` int NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `actividades` (
  `id` int NOT NULL AUTO_INCREMENT,
  `usuario_id` int NOT NULL,
  `nombre` varchar(150) NOT NULL,
  `descripcion` text,
  `tipo` varchar(50) DEFAULT NULL,
  `prioridad` varchar(20) DEFAULT NULL,
  `valor_exp` int NOT NULL,
  `duracion_horas` decimal(12,2) DEFAULT NULL,
  `fecha_inicio` datetime DEFAULT NULL,
  `fecha_fin` datetime DEFAULT NULL,
  `actividad_autoacompletable` tinyint(1) NOT NULL DEFAULT '0',
  `actividad_origen_id` int DEFAULT NULL,
  `plantilla_id` int DEFAULT NULL,
  `repetecion` text,
  `estatus` varchar(20) DEFAULT 'pendiente',
  `auxiliar` text,
  `orden_prioridad` int DEFAULT NULL,
  `fecha_completada` datetime DEFAULT NULL,
  `exp_ganada` int DEFAULT NULL,
  `multiplicador` int NOT NULL DEFAULT '1',
  `monedas_ganadas` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `usuario_id` (`usuario_id`),
  CONSTRAINT `actividades_ibfk_1` FOREIGN KEY (`usuario_id`) REFERENCES `usuario` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `daily_activities` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text,
  `repeat_days` json NOT NULL,
  `scheduled_time` time NOT NULL,
  `priority` enum('low','medium','high') NOT NULL DEFAULT 'medium',
  `exp_value` int NOT NULL DEFAULT '15',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_daily_activities_user_id` (`user_id`),
  KEY `idx_daily_activities_priority` (`priority`),
  KEY `idx_daily_activities_active` (`is_active`),
  KEY `idx_daily_activities_scheduled_time` (`scheduled_time`),
  CONSTRAINT `fk_daily_activities_user` FOREIGN KEY (`user_id`) REFERENCES `usuario` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `daily_activity_logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `daily_activity_id` int NOT NULL,
  `user_id` int NOT NULL,
  `completed_date` date NOT NULL,
  `completed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `exp_awarded` int NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_daily_activity_user_date` (`daily_activity_id`,`user_id`,`completed_date`),
  KEY `idx_daily_activity_logs_user_date` (`user_id`,`completed_date`),
  KEY `idx_daily_activity_logs_activity` (`daily_activity_id`),
  CONSTRAINT `fk_daily_activity_logs_activity` FOREIGN KEY (`daily_activity_id`) REFERENCES `daily_activities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_daily_activity_logs_user` FOREIGN KEY (`user_id`) REFERENCES `usuario` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `subactividades` (
  `id` int NOT NULL AUTO_INCREMENT,
  `actividad_id` int NOT NULL,
  `usuario_id` int NOT NULL,
  `nombre` varchar(200) NOT NULL,
  `completada` tinyint(1) NOT NULL DEFAULT '0',
  `orden` int NOT NULL DEFAULT '1',
  `fecha_completada` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_subactividades_actividad` (`actividad_id`),
  KEY `idx_subactividades_usuario` (`usuario_id`),
  CONSTRAINT `fk_subactividades_actividad` FOREIGN KEY (`actividad_id`) REFERENCES `actividades` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_subactividades_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuario` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `mascota` (
  `usuario_id` int NOT NULL,
  `nombre` varchar(60) NOT NULL DEFAULT 'Lunita',
  `nivel` int NOT NULL DEFAULT '0',
  `exp_progreso` int NOT NULL DEFAULT '0',
  `exp_invertida_total` int NOT NULL DEFAULT '0',
  `animo` int NOT NULL DEFAULT '80',
  `ultima_interaccion` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`usuario_id`),
  CONSTRAINT `fk_mascota_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuario` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ============================================================
-- Versión 2.1.0: varias mascotas, objetos, monedas y ruleta
-- (la tabla `mascota` vieja se queda; la API migra al lobito solita)
-- ============================================================

CREATE TABLE IF NOT EXISTS mascotas_usuario (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  especie VARCHAR(30) NOT NULL,
  nombre VARCHAR(60) NOT NULL,
  nivel INT NOT NULL DEFAULT 0,
  exp_progreso INT NOT NULL DEFAULT 0,
  exp_invertida_total INT NOT NULL DEFAULT 0,
  animo INT NOT NULL DEFAULT 80,
  ultima_interaccion DATETIME NULL DEFAULT NULL,
  posicion INT NULL DEFAULT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mascotas_usuario_especie (usuario_id, especie),
  KEY idx_mascotas_usuario_usuario (usuario_id),
  CONSTRAINT fk_mascotas_usuario_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS usuario_juego (
  usuario_id INT NOT NULL,
  monedas INT NOT NULL DEFAULT 0,
  multiplicadores INT NOT NULL DEFAULT 0,
  recuperacion_gratis TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (usuario_id),
  CONSTRAINT fk_usuario_juego_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS inventario_items (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  item VARCHAR(30) NOT NULL,
  mascota_id INT NULL DEFAULT NULL,
  comprado_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inventario_usuario_item (usuario_id, item),
  KEY idx_inventario_mascota (mascota_id),
  CONSTRAINT fk_inventario_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE,
  CONSTRAINT fk_inventario_mascota FOREIGN KEY (mascota_id) REFERENCES mascotas_usuario (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ruleta_giros (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  fecha DATE NOT NULL,
  premio VARCHAR(20) NOT NULL,
  exp INT NOT NULL DEFAULT 0,
  created_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_ruleta_usuario_fecha (usuario_id, fecha),
  CONSTRAINT fk_ruleta_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ============================================================
-- Versión 2.1.1: premio de la meta del día (cada 10 completadas = 500 XP + 2 monedas)
-- ============================================================

CREATE TABLE IF NOT EXISTS metas_dia_bonos (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  fecha DATE NOT NULL,
  bloque INT NOT NULL,
  exp INT NOT NULL DEFAULT 0,
  monedas INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_metas_dia_bloque (usuario_id, fecha, bloque),
  CONSTRAINT fk_metas_dia_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ============================================================
-- Versión 2.1.2: la vida diaria también da monedas
-- ============================================================
ALTER TABLE daily_activity_logs ADD COLUMN coins_awarded INT NULL DEFAULT NULL;

-- ============================================================
-- Versión 2.1.3: meta de misiones acumulada (cada 15, no se reinicia por día)
-- ============================================================
ALTER TABLE usuario_juego ADD COLUMN meta_progreso INT NULL DEFAULT NULL;
ALTER TABLE usuario_juego ADD COLUMN meta_bonos INT NOT NULL DEFAULT 0;

-- ============================================================
-- Versión 2.2.0: submisiones en vida diaria y notificaciones push
-- ============================================================

ALTER TABLE actividades ADD COLUMN creada_en DATETIME NULL DEFAULT NULL;

CREATE TABLE IF NOT EXISTS daily_subactividades (
  id INT NOT NULL AUTO_INCREMENT,
  daily_activity_id INT NOT NULL,
  user_id INT NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  orden INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_daily_subs_actividad (daily_activity_id),
  KEY idx_daily_subs_usuario (user_id),
  CONSTRAINT fk_daily_subs_actividad FOREIGN KEY (daily_activity_id) REFERENCES daily_activities (id) ON DELETE CASCADE,
  CONSTRAINT fk_daily_subs_usuario FOREIGN KEY (user_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS daily_subactividades_log (
  id INT NOT NULL AUTO_INCREMENT,
  sub_id INT NOT NULL,
  user_id INT NOT NULL,
  fecha DATE NOT NULL,
  completed_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_daily_sub_dia (sub_id, fecha),
  CONSTRAINT fk_daily_sub_log_sub FOREIGN KEY (sub_id) REFERENCES daily_subactividades (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS push_suscripciones (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  endpoint TEXT NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  aviso_inicio TINYINT(1) NOT NULL DEFAULT 1,
  aviso_vencer TINYINT(1) NOT NULL DEFAULT 1,
  aviso_diarias TINYINT(1) NOT NULL DEFAULT 1,
  dispositivo VARCHAR(255) NULL,
  ultimo_error VARCHAR(255) NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_endpoint (endpoint_hash),
  KEY idx_push_usuario (usuario_id),
  CONSTRAINT fk_push_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS push_enviadas (
  id INT NOT NULL AUTO_INCREMENT,
  usuario_id INT NOT NULL,
  clave VARCHAR(150) NOT NULL,
  enviada_en DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_enviada (usuario_id, clave),
  CONSTRAINT fk_push_enviada_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ============================================================
-- Versión 2.3.0: mensajes de la mascota
-- ============================================================
ALTER TABLE usuario_juego ADD COLUMN ultima_actividad DATETIME NULL DEFAULT NULL;
ALTER TABLE push_suscripciones ADD COLUMN aviso_mascota TINYINT(1) NOT NULL DEFAULT 1;
