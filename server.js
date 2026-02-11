import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import sqlite3 from 'sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import XLSX from 'xlsx';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8765;
const JWT_SECRET = process.env.JWT_SECRET || 'tu-secreto-super-seguro-cambiar-en-produccion';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Base de datos
const dbPath = join(__dirname, 'devolucion_recibos.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Error conectando a BD:', err);
    process.exit(1);
  }
  console.log('✓ Base de datos conectada');
  inicializarBD();
});

db.configure('busyTimeout', 5000);

// Helper para ejecutar queries
const run = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
};

const get = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

const all = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
};

// Inicializar base de datos
async function inicializarBD() {
  try {
    await run(`
      CREATE TABLE IF NOT EXISTS usuarios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS devoluciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        referencia TEXT UNIQUE NOT NULL,
        nombre_deudor TEXT NOT NULL,
        iban TEXT,
        importe REAL NOT NULL,
        motivo TEXT,
        estado TEXT DEFAULT 'pendiente',
        fecha_carga DATETIME DEFAULT CURRENT_TIMESTAMP,
        fecha_pago DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS pagos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        devolucion_id INTEGER NOT NULL,
        monto REAL NOT NULL,
        estado TEXT DEFAULT 'pendiente',
        stripe_payment_id TEXT,
        enlace_pago TEXT UNIQUE,
        fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP,
        fecha_pago DATETIME,
        FOREIGN KEY (devolucion_id) REFERENCES devoluciones(id)
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS mensajes_whatsapp (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        devolucion_id INTEGER NOT NULL,
        numero_telefono TEXT,
        mensaje TEXT,
        estado TEXT DEFAULT 'pendiente',
        fecha_envio DATETIME,
        fecha_creacion DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (devolucion_id) REFERENCES devoluciones(id)
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS importaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre_archivo TEXT,
        cantidad_registros INTEGER,
        cantidad_exitosos INTEGER,
        cantidad_errores INTEGER,
        estado TEXT DEFAULT 'completada',
        fecha_importacion DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Crear usuario admin
    const admin = await get('SELECT * FROM usuarios WHERE username = ?', ['admin']);
    if (!admin) {
      const hashedPassword = bcrypt.hashSync('admin123', 10);
      await run('INSERT INTO usuarios (username, password, role) VALUES (?, ?, ?)', ['admin', hashedPassword, 'admin']);
      console.log('✓ Usuario admin creado (admin/admin123)');
    }
  } catch (error) {
    console.error('Error inicializando BD:', error);
  }
}

// Middleware de autenticación
const verificarToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Token no proporcionado' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Token inválido' });
  }
};

// Rutas de autenticación
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await get('SELECT * FROM usuarios WHERE username = ?', [username]);
    
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }
    
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    const hashedPassword = bcrypt.hashSync(password, 10);
    await run('INSERT INTO usuarios (username, password, role) VALUES (?, ?, ?)', [username, hashedPassword, 'user']);
    res.json({ message: 'Usuario registrado exitosamente' });
  } catch (error) {
    res.status(400).json({ error: 'El usuario ya existe' });
  }
});

app.get('/api/auth/me', verificarToken, async (req, res) => {
  try {
    const user = await get('SELECT id, username, role FROM usuarios WHERE id = ?', [req.user.id]);
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Rutas de devoluciones
app.get('/api/devoluciones', verificarToken, async (req, res) => {
  try {
    const { mes, año, estado } = req.query;
    let query = 'SELECT * FROM devoluciones WHERE 1=1';
    const params = [];
    
    if (mes && año) {
      query += ` AND strftime('%m', fecha_carga) = ? AND strftime('%Y', fecha_carga) = ?`;
      params.push(String(mes).padStart(2, '0'), año);
    }
    
    if (estado) {
      query += ' AND estado = ?';
      params.push(estado);
    }
    
    query += ' ORDER BY fecha_carga DESC';
    const devoluciones = await all(query, params);
    res.json(devoluciones);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/devoluciones/estadisticas', verificarToken, async (req, res) => {
  try {
    const total = await get('SELECT COUNT(*) as count FROM devoluciones');
    const pendientes = await get('SELECT COUNT(*) as count FROM devoluciones WHERE estado = ?', ['pendiente']);
    const pagadas = await get('SELECT COUNT(*) as count FROM devoluciones WHERE estado = ?', ['pagada']);
    const totalImporte = await get('SELECT SUM(importe) as total FROM devoluciones');
    const porMes = await all(`
      SELECT strftime('%Y-%m', fecha_carga) as mes, COUNT(*) as cantidad, SUM(importe) as importe
      FROM devoluciones
      GROUP BY strftime('%Y-%m', fecha_carga)
      ORDER BY mes DESC
    `);
    const motivos = await all(`
      SELECT motivo, COUNT(*) as cantidad
      FROM devoluciones
      WHERE motivo IS NOT NULL
      GROUP BY motivo
      ORDER BY cantidad DESC
    `);
    
    res.json({
      total: total?.count || 0,
      pendientes: pendientes?.count || 0,
      pagadas: pagadas?.count || 0,
      total_importe: totalImporte?.total || 0,
      por_mes: porMes,
      motivos: motivos
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/devoluciones/:id', verificarToken, async (req, res) => {
  try {
    const { estado } = req.body;
    await run('UPDATE devoluciones SET estado = ? WHERE id = ?', [estado, req.params.id]);
    res.json({ message: 'Devolución actualizada' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Rutas de importación
const upload = multer({ storage: multer.memoryStorage() });

app.post('/api/importacion/preview', verificarToken, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se proporcionó archivo' });
    }
    
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet);
    
    const preview = data.slice(0, 5).map((row, idx) => ({
      ...row,
      _row: idx + 2
    }));
    
    res.json({
      total_filas: data.length,
      preview,
      columnas: Object.keys(data[0] || {})
    });
  } catch (error) {
    res.status(400).json({ error: 'Error al procesar archivo: ' + error.message });
  }
});

app.post('/api/importacion/ejecutar', verificarToken, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se proporcionó archivo' });
    }
    
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet);
    
    let exitosos = 0;
    let errores = 0;
    const erroresDetalle = [];
    
    for (const row of data) {
      try {
        const referencia = String(row.Referencia || row.referencia || '').trim();
        const nombre = String(row['Nombre Deudor'] || row.nombre_deudor || '').trim();
        const iban = String(row.IBAN || row.iban || '').trim();
        const importe = parseFloat(String(row.Importe || row.importe || '0').replace(',', '.'));
        const motivo = String(row.Motivo || row.motivo || '').trim();
        
        if (!referencia || !nombre || isNaN(importe)) {
          errores++;
          erroresDetalle.push(`Fila: Campos requeridos faltantes`);
          continue;
        }
        
        await run(
          `INSERT OR IGNORE INTO devoluciones (referencia, nombre_deudor, iban, importe, motivo)
           VALUES (?, ?, ?, ?, ?)`,
          [referencia, nombre, iban, importe, motivo]
        );
        exitosos++;
      } catch (error) {
        errores++;
        erroresDetalle.push(`Error: ${error.message}`);
      }
    }
    
    const result = await run(
      `INSERT INTO importaciones (nombre_archivo, cantidad_registros, cantidad_exitosos, cantidad_errores)
       VALUES (?, ?, ?, ?)`,
      [req.file.originalname, data.length, exitosos, errores]
    );
    
    res.json({
      importacion_id: result.lastID,
      total: data.length,
      exitosos,
      errores,
      errores_detalle: erroresDetalle.slice(0, 10)
    });
  } catch (error) {
    res.status(400).json({ error: 'Error al procesar archivo: ' + error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Iniciar servidor
app.listen(PORT, () => {
  console.log(`✓ Servidor ejecutándose en puerto ${PORT}`);
  console.log(`✓ Base de datos: ${dbPath}`);
  console.log(`✓ URL: http://localhost:${PORT}`);
  console.log(`✓ Health check: http://localhost:${PORT}/api/health`);
});
