const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const http = require('http');
const { Server } = require('socket.io');

const authRoutes = require('./routes/authRoutes');
const actividadesRoutes = require('./routes/actividadesRoutes');
const mascotaRoutes = require('./routes/mascotaRoutes');
const mascotasRoutes = require('./routes/mascotasRoutes');
const iaRoutes = require('./routes/iaRoutes');
const pushRoutes = require('./routes/pushRoutes');
const { asegurarEsquema } = require('./config/schema');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

app.set('socketio', io);

// Crea columnas/tablas nuevas (submisiones, mascota, fecha de terminado) la primera vez.
app.use(async (req, res, next) => {
  await asegurarEsquema();
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/actividades', actividadesRoutes);
app.use('/api/mascota', mascotaRoutes);
app.use('/api/mascotas', mascotasRoutes);
app.use('/api/ia', iaRoutes);
app.use('/api/push', pushRoutes);

app.get('/', (req, res) => {
  res.json({ api: 'Activity Day Life', version: require('../package.json').version });
});

app.use((req, res) => {
  res.status(404).json({
    status: 'error',
    mensaje: 'Ruta no encontrada',
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`Servidor en puerto ${PORT}`);
});