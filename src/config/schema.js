// Crea las columnas y tablas nuevas si todavía no existen.
// Se ejecuta una sola vez por arranque (en Vercel, una vez por instancia).
const db = require('./db');

const COLUMNAS_ACTIVIDADES = {
  orden_prioridad: 'INT NULL DEFAULT NULL',
  fecha_completada: 'DATETIME NULL DEFAULT NULL',
  exp_ganada: 'INT NULL DEFAULT NULL',
  multiplicador: 'INT NOT NULL DEFAULT 1',
  monedas_ganadas: 'INT NULL DEFAULT NULL',
  creada_en: 'DATETIME NULL DEFAULT NULL',
};

// Columnas que se agregan a tablas que ya existen.
const COLUMNAS_EXTRA = {
  daily_activity_logs: {
    coins_awarded: 'INT NULL DEFAULT NULL',
  },
  usuario_juego: {
    // Meta de misiones: avance hacia las siguientes 15 (NULL = aún no se inicializa).
    meta_progreso: 'INT NULL DEFAULT NULL',
    meta_bonos: 'INT NOT NULL DEFAULT 0',
    // Última vez que abrió la app (para los avisos de "te extraño" de la mascota).
    ultima_actividad: 'DATETIME NULL DEFAULT NULL',
  },
  push_suscripciones: {
    aviso_mascota: 'TINYINT(1) NOT NULL DEFAULT 1',
  },
};

const TABLAS = [
  `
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
    CREATE TABLE IF NOT EXISTS daily_subactividades_log (
      id INT NOT NULL AUTO_INCREMENT,
      sub_id INT NOT NULL,
      user_id INT NOT NULL,
      fecha DATE NOT NULL,
      completed_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_daily_sub_dia (sub_id, fecha),
      CONSTRAINT fk_daily_sub_log_sub FOREIGN KEY (sub_id) REFERENCES daily_subactividades (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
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
      aviso_mascota TINYINT(1) NOT NULL DEFAULT 1,
      dispositivo VARCHAR(255) NULL,
      ultimo_error VARCHAR(255) NULL,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_push_endpoint (endpoint_hash),
      KEY idx_push_usuario (usuario_id),
      CONSTRAINT fk_push_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
    CREATE TABLE IF NOT EXISTS push_enviadas (
      id INT NOT NULL AUTO_INCREMENT,
      usuario_id INT NOT NULL,
      clave VARCHAR(150) NOT NULL,
      enviada_en DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_push_enviada (usuario_id, clave),
      CONSTRAINT fk_push_enviada_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
    CREATE TABLE IF NOT EXISTS subactividades (
      id INT NOT NULL AUTO_INCREMENT,
      actividad_id INT NOT NULL,
      usuario_id INT NOT NULL,
      nombre VARCHAR(200) NOT NULL,
      completada TINYINT(1) NOT NULL DEFAULT 0,
      orden INT NOT NULL DEFAULT 1,
      fecha_completada DATETIME NULL DEFAULT NULL,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_subactividades_actividad (actividad_id),
      KEY idx_subactividades_usuario (usuario_id),
      CONSTRAINT fk_subactividades_actividad FOREIGN KEY (actividad_id) REFERENCES actividades (id) ON DELETE CASCADE,
      CONSTRAINT fk_subactividades_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
    CREATE TABLE IF NOT EXISTS mascota (
      usuario_id INT NOT NULL,
      nombre VARCHAR(60) NOT NULL DEFAULT 'Lunita',
      nivel INT NOT NULL DEFAULT 0,
      exp_progreso INT NOT NULL DEFAULT 0,
      exp_invertida_total INT NOT NULL DEFAULT 0,
      animo INT NOT NULL DEFAULT 80,
      ultima_interaccion DATETIME NULL DEFAULT NULL,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (usuario_id),
      CONSTRAINT fk_mascota_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
    CREATE TABLE IF NOT EXISTS usuario_juego (
      usuario_id INT NOT NULL,
      monedas INT NOT NULL DEFAULT 0,
      multiplicadores INT NOT NULL DEFAULT 0,
      recuperacion_gratis TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (usuario_id),
      CONSTRAINT fk_usuario_juego_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
  `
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  `,
];

async function aplicarEsquema() {
  const [columnas] = await db.query(
    `
      SELECT COLUMN_NAME AS nombre
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'actividades'
    `
  );

  const existentes = new Set(columnas.map((c) => String(c.nombre).toLowerCase()));

  for (const [columna, definicion] of Object.entries(COLUMNAS_ACTIVIDADES)) {
    if (!existentes.has(columna)) {
      await db.query(`ALTER TABLE actividades ADD COLUMN ${columna} ${definicion}`);
      console.log(`🛠  Columna agregada: actividades.${columna}`);
    }
  }

  for (const sql of TABLAS) {
    await db.query(sql);
  }

  for (const [tabla, columnas] of Object.entries(COLUMNAS_EXTRA)) {
    const [existentesRows] = await db.query(
      `
        SELECT COLUMN_NAME AS nombre
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
      `,
      [tabla]
    );
    const existentes = new Set(existentesRows.map((c) => String(c.nombre).toLowerCase()));

    for (const [columna, definicion] of Object.entries(columnas)) {
      if (existentesRows.length && !existentes.has(columna)) {
        await db.query(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
        console.log(`🛠  Columna agregada: ${tabla}.${columna}`);
      }
    }
  }

  // Antes duracion_horas era DECIMAL(5,2) y no dejaba pasar de 999.99 horas.
  const [duracion] = await db.query(
    `
      SELECT NUMERIC_PRECISION AS precision_total
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'actividades'
        AND COLUMN_NAME = 'duracion_horas'
    `
  );

  if (duracion.length && Number(duracion[0].precision_total) < 12) {
    await db.query('ALTER TABLE actividades MODIFY COLUMN duracion_horas DECIMAL(12,2) NULL DEFAULT NULL');
    console.log('🛠  duracion_horas ampliada a DECIMAL(12,2)');
  }
}

let promesa = null;

function asegurarEsquema() {
  if (!promesa) {
    promesa = aplicarEsquema().catch((error) => {
      console.error('❌ No se pudo actualizar el esquema:', error.code || error.message);
      promesa = null; // se reintenta en la siguiente petición
    });
  }
  return promesa;
}

module.exports = { asegurarEsquema };
