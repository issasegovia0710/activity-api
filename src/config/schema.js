// Crea las columnas y tablas nuevas si todavía no existen.
// Se ejecuta una sola vez por arranque (en Vercel, una vez por instancia).
const db = require('./db');

const COLUMNAS_ACTIVIDADES = {
  orden_prioridad: 'INT NULL DEFAULT NULL',
  fecha_completada: 'DATETIME NULL DEFAULT NULL',
  exp_ganada: 'INT NULL DEFAULT NULL',
};

const TABLAS = [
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
