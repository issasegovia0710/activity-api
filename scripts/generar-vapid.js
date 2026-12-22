// Genera las claves VAPID para las notificaciones push.
// Uso:  npm run vapid
// Copia los dos valores a Vercel → Settings → Environment Variables.
// NO las subas a GitHub.
const crypto = require('crypto');

const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

console.log('VAPID_PUBLIC_KEY=' + b64url(ecdh.getPublicKey()));
// La llave privada debe medir 32 bytes exactos (a veces Node quita ceros a la izquierda).
const privada = Buffer.alloc(32);
ecdh.getPrivateKey().copy(privada, 32 - ecdh.getPrivateKey().length);
console.log('VAPID_PRIVATE_KEY=' + b64url(privada));
console.log('CRON_SECRET=' + crypto.randomBytes(24).toString('hex'));
