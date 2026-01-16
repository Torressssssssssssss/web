const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const bodyParser = require('body-parser');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const port = 3000;

// ===== DB =====
const pool = new Pool({
  user: 'torres',
  host: 'postgres-db',
  database: 'cyberaudit',
  password: 'Tr1400/800',
  port: 5432,
});

// ===== APP / VIEWS / STATIC =====
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use('/assets', express.static(path.join(__dirname, 'public')));
app.use(bodyParser.urlencoded({ extended: true }));

app.use(
  session({
    secret: 'cyberaudit_secret_key',
    resave: false,
    saveUninitialized: false,
  })
);
app.use(flash());

// ===== AUTH =====
function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  next();
}

app.get('/login', (req, res) => {
  res.render('login', { message: req.flash('error') });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  const users = { torres: 'Tr1400/800', bautista: 'ds2025' };
  if (users[username] && users[username] === password) {
    req.session.user = username;
    return res.redirect('/dashboard');
  }
  req.flash('error', 'Credenciales incorrectas');
  res.redirect('/login');
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// ===== Etiquetas de columnas =====
const PRETTY = {
  controles: {
    id_control: 'ID',
    numero_control: 'Núm. Control',
    titulo_control: 'Título',
    descripcion_control: 'Descripción',
  },
  salvaguardas: {
    // id_control NO se muestra; lo sustituimos por "Control"
    id_salvaguarda: 'ID',
    numero_salvaguarda: 'Núm. Salvaguarda',
    control: 'Control', // (Núm. + Título)
    titulo_salvaguarda: 'Título',
    descripcion_salvaguarda: 'Descripción',
    clase_activo: 'Clase de Activo',
    funcion_seguridad: 'Función de Seguridad',
    ig1: 'IG1',
    ig2: 'IG2',
    ig3: 'IG3',
  },
};

// ===== Utiles de data =====
async function getDistinctsForControles() {
  const dNum = await pool.query(
    `SELECT DISTINCT numero_control AS v FROM cis_controls.controles ORDER BY v`
  );
  const dTit = await pool.query(
    `SELECT DISTINCT titulo_control AS v FROM cis_controls.controles ORDER BY v`
  );
  return {
    numero_control: dNum.rows.map(r => r.v),
    titulo_control: dTit.rows.map(r => r.v),
  };
}

async function getDistinctsForSalvaguardas() {
  const dNumS = await pool.query(
    `SELECT DISTINCT numero_salvaguarda AS v FROM cis_controls.salvaguardas ORDER BY v`
  );
  const dClase = await pool.query(
    `SELECT DISTINCT clase_activo AS v FROM cis_controls.salvaguardas WHERE clase_activo IS NOT NULL AND clase_activo <> '' ORDER BY v`
  );
  const dFunc = await pool.query(
    `SELECT DISTINCT funcion_seguridad AS v FROM cis_controls.salvaguardas WHERE funcion_seguridad IS NOT NULL AND funcion_seguridad <> '' ORDER BY v`
  );
  const dControles = await pool.query(
    `SELECT c.id_control, c.numero_control, c.titulo_control
     FROM cis_controls.controles c
     ORDER BY c.numero_control`
  );
  return {
    numero_salvaguarda: dNumS.rows.map(r => r.v),
    clase_activo: dClase.rows.map(r => r.v),
    funcion_seguridad: dFunc.rows.map(r => r.v),
    controles: dControles.rows.map(r => ({
      id_control: r.id_control,
      label: `C${r.numero_control} · ${r.titulo_control}`,
    })),
  };
}

// ===== DASHBOARD =====
app.get('/dashboard', requireLogin, async (req, res) => {
  const tablas = [
    { value: 'cis_controls.controles', label: 'Controles', key: 'controles' },
    { value: 'cis_controls.salvaguardas', label: 'Salvaguardas', key: 'salvaguardas' },
  ];
  const tablaSeleccionada = req.query.tabla || 'cis_controls.controles';
  const key = tablaSeleccionada.endsWith('controles') ? 'controles' : 'salvaguardas';

  // Filtros desde querystring
  const {
    q = '', // palabra clave
    // controles
    fc_num_control = '',
    fc_titulo_control = '',
    // salvaguardas
    fs_id_control = '',
    fs_num_salvaguarda = '',
    fs_clase_activo = '',
    fs_funcion_seguridad = '',
    fs_ig1 = '',
    fs_ig2 = '',
    fs_ig3 = '',
  } = req.query;

  // Armar WHERE
  const where = [];
  const params = [];
  let i = 1;

  let sql, columnas, pretty;

  if (key === 'controles') {
    // columnas y etiquetas
    columnas = ['id_control', 'numero_control', 'titulo_control', 'descripcion_control'];
    pretty = PRETTY.controles;

    if (fc_num_control) { where.push(`c.numero_control = $${i++}`); params.push(Number(fc_num_control)); }
    if (fc_titulo_control) { where.push(`c.titulo_control = $${i++}`); params.push(fc_titulo_control); }
    if (q) { where.push(`(c.titulo_control ILIKE $${i} OR c.descripcion_control ILIKE $${i})`); params.push(`%${q}%`); i++; }

    const whereSQL = where.length ? `WHERE ${where.join(' AND ')}` : '';
    sql = `
      SELECT c.id_control, c.numero_control, c.titulo_control, c.descripcion_control
      FROM cis_controls.controles c
      ${whereSQL}
      ORDER BY c.numero_control
      LIMIT 1000;
    `;

  } else {
    // columnas y etiquetas (personalizamos para mostrar "control" en vez de id_control)
    columnas = [
      'id_salvaguarda',
      'numero_salvaguarda',
      'control', // alias bonito
      'titulo_salvaguarda',
      'descripcion_salvaguarda',
      'clase_activo',
      'funcion_seguridad',
      'ig1','ig2','ig3'
    ];
    pretty = PRETTY.salvaguardas;

    if (fs_id_control) { where.push(`s.id_control = $${i++}`); params.push(Number(fs_id_control)); }
    if (fs_num_salvaguarda) { where.push(`s.numero_salvaguarda = $${i++}`); params.push(Number(fs_num_salvaguarda)); }
    if (fs_clase_activo) { where.push(`s.clase_activo = $${i++}`); params.push(fs_clase_activo); }
    if (fs_funcion_seguridad) { where.push(`s.funcion_seguridad = $${i++}`); params.push(fs_funcion_seguridad); }
    if (fs_ig1 === 'true') where.push('s.ig1 = true');
    if (fs_ig1 === 'false') where.push('s.ig1 = false');
    if (fs_ig2 === 'true') where.push('s.ig2 = true');
    if (fs_ig2 === 'false') where.push('s.ig2 = false');
    if (fs_ig3 === 'true') where.push('s.ig3 = true');
    if (fs_ig3 === 'false') where.push('s.ig3 = false');
    if (q) { where.push(`(s.titulo_salvaguarda ILIKE $${i} OR s.descripcion_salvaguarda ILIKE $${i})`); params.push(`%${q}%`); i++; }

    const whereSQL = where.length ? `WHERE ${where.join(' AND ')}` : '';
    sql = `
      SELECT
        s.id_salvaguarda,
        s.numero_salvaguarda,
        ('C' || c.numero_control || ' · ' || c.titulo_control) AS control,
        s.titulo_salvaguarda,
        s.descripcion_salvaguarda,
        s.clase_activo,
        s.funcion_seguridad,
        s.ig1, s.ig2, s.ig3
      FROM cis_controls.salvaguardas s
      JOIN cis_controls.controles c ON c.id_control = s.id_control
      ${whereSQL}
      ORDER BY c.numero_control, s.numero_salvaguarda
      LIMIT 2000;
    `;
  }

  let resultados = [];
  try {
    const r = await pool.query(sql, params);
    resultados = r.rows;
  } catch (e) {
    console.error('SQL Error:', e);
  }

  // Opciones de combos
  let combos = {};
  if (key === 'controles') {
    combos = await getDistinctsForControles();
  } else {
    combos = await getDistinctsForSalvaguardas();
  }

  res.render('dashboard', {
    tablas,
    tablaSeleccionada,
    key,
    columnas,
    pretty,
    resultados,
    user: req.session.user,
    combos,
    // echo de filtros para mantener estado
    filters: {
      q,
      fc_num_control, fc_titulo_control,
      fs_id_control, fs_num_salvaguarda, fs_clase_activo, fs_funcion_seguridad, fs_ig1, fs_ig2, fs_ig3
    }
  });
});

// root
app.get('/', (req, res) => res.redirect('/login'));

app.listen(port, () => {
  console.log(`Servidor escuchando en http://localhost:${port}`);
});
