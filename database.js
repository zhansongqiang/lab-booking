const initSqlJs = require('sql.js');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

// 环境变量
require('dotenv').config();

const useMysql = process.env.USE_MYSQL === 'true';
const dbPath = path.join(__dirname, 'data', 'lab.db');
let db = null;
let pool = null;

// MySQL数据库连接池
async function initMysqlPool() {
  pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'lab_booking',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  });

  // 测试连接
  const connection = await pool.getConnection();
  console.log('MySQL数据库连接成功');
  connection.release();

  return pool;
}

// MySQL数据库API封装
const mysqlApi = {
  prepare(sql) {
    return {
      run: async (...params) => {
        const [result] = await pool.execute(sql, params);
        return { lastInsertRowid: result.insertId, affectedRows: result.affectedRows };
      },
      get: async (...params) => {
        const [rows] = await pool.execute(sql, params);
        return rows[0];
      },
      all: async (...params) => {
        const [rows] = await pool.execute(sql, params);
        return rows;
      }
    };
  },
  async exec(sql) {
    await pool.execute(sql);
  }
};

// SQLite数据库保存
function saveDb() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }
}

// 初始化SQLite数据库
async function initSqlite() {
  const SQL = await initSqlJs();

  // 尝试加载已有数据库
  if (fs.existsSync(dbPath)) {
    const buffer = fs.readFileSync(dbPath);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // 创建表
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'teacher')),
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      setting_key TEXT UNIQUE NOT NULL,
      setting_value TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS labs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      capacity INTEGER DEFAULT 30,
      location TEXT,
      equipment TEXT,
      status TEXT DEFAULT 'available' CHECK(status IN ('available', 'maintenance', 'disabled')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS lab_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      description TEXT,
      color TEXT DEFAULT '#3B82F6',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS semesters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      year INTEGER NOT NULL,
      term INTEGER NOT NULL CHECK(term IN (1, 2, 3)),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      is_current INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      lab_id INTEGER NOT NULL,
      date DATE NOT NULL,
      time_slot TEXT NOT NULL,
      period_id INTEGER,
      purpose TEXT NOT NULL,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      approved_by INTEGER,
      approved_at DATETIME,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (lab_id) REFERENCES labs(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 初始化默认管理员账号
  const adminExists = db.exec("SELECT id FROM users WHERE username = 'admin'");
  if (adminExists.length === 0 || adminExists[0].values.length === 0) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    db.run('INSERT INTO users (username, password, role, name) VALUES (?, ?, ?, ?)', ['admin', hashedPassword, 'admin', '系统管理员']);
    console.log('默认管理员账号已创建: admin / admin123');
  }

  // 初始化实验室类型
  const typeExists = db.exec('SELECT id FROM lab_types');
  if (typeExists.length === 0 || typeExists[0].values.length === 0) {
    const types = [
      { name: '物理实验室', code: 'physics', color: '#3B82F6', description: '物理实验专用教室' },
      { name: '化学实验室', code: 'chemistry', color: '#10B981', description: '化学实验专用教室' },
      { name: '生物实验室', code: 'biology', color: '#F59E0B', description: '生物实验专用教室' },
      { name: '科学实验室', code: 'science', color: '#8B5CF6', description: '综合科学实验室' },
      { name: '计算机实验室', code: 'computer', color: '#EF4444', description: '计算机房' }
    ];
    types.forEach(type => {
      db.run('INSERT INTO lab_types (name, code, color, description) VALUES (?, ?, ?, ?)', [type.name, type.code, type.color, type.description]);
    });
    console.log('实验室类型已初始化');
  }

  // 初始化实验室
  const labExists = db.exec('SELECT id FROM labs');
  if (labExists.length === 0 || labExists[0].values.length === 0) {
    const labs = [
      { name: '物理实验室1', type: 'physics', capacity: 30, location: '教学楼A101' },
      { name: '物理实验室2', type: 'physics', capacity: 30, location: '教学楼A102' },
      { name: '化学实验室1', type: 'chemistry', capacity: 30, location: '教学楼B201' },
      { name: '化学实验室2', type: 'chemistry', capacity: 30, location: '教学楼B202' },
      { name: '生物实验室1', type: 'biology', capacity: 30, location: '教学楼C301' },
      { name: '生物实验室2', type: 'biology', capacity: 30, location: '教学楼C302' }
    ];
    labs.forEach(lab => {
      db.run('INSERT INTO labs (name, type, capacity, location) VALUES (?, ?, ?, ?)', [lab.name, lab.type, lab.capacity, lab.location]);
    });
    console.log('实验室数据已初始化');
  }

  // 初始化默认时段
  const periodExists = db.exec('SELECT id FROM periods');
  if (periodExists.length === 0 || periodExists[0].values.length === 0) {
    const periods = [
      { name: '第1节', start_time: '08:00', end_time: '08:45', sort_order: 1 },
      { name: '第2节', start_time: '08:55', end_time: '09:40', sort_order: 2 },
      { name: '第3节', start_time: '10:00', end_time: '10:45', sort_order: 3 },
      { name: '第4节', start_time: '10:55', end_time: '11:40', sort_order: 4 },
      { name: '第5节', start_time: '14:00', end_time: '14:45', sort_order: 5 },
      { name: '第6节', start_time: '14:55', end_time: '15:40', sort_order: 6 },
      { name: '第7节', start_time: '16:00', end_time: '16:45', sort_order: 7 },
      { name: '第8节', start_time: '16:55', end_time: '17:40', sort_order: 8 }
    ];
    periods.forEach(period => {
      db.run('INSERT INTO periods (name, start_time, end_time, sort_order) VALUES (?, ?, ?, ?)', [period.name, period.start_time, period.end_time, period.sort_order]);
    });
    console.log('上课时段已初始化');
  }

  // 初始化默认设置
  const settingExists = db.exec("SELECT id FROM settings WHERE setting_key = 'school_name'");
  if (settingExists.length === 0 || settingExists[0].values.length === 0) {
    const settings = [
      { key: 'school_name', value: 'XX中学' },
      { key: 'school_address', value: '' },
      { key: 'school_contact', value: '' },
      { key: ' semester_weeks', value: '20' },
      { key: 'booking_advance_days', value: '14' },
      { key: 'require_approval', value: 'true' }
    ];
    settings.forEach(s => {
      db.run('INSERT OR REPLACE INTO settings (setting_key, setting_value) VALUES (?, ?)', [s.key, s.value]);
    });
    console.log('系统设置已初始化');
  }

  saveDb();
  console.log('SQLite数据库初始化完成');
}

// SQLite数据库API封装
const sqliteApi = {
  prepare(sql) {
    return {
      run: (...params) => {
        db.run(sql, params);
        saveDb();
        const lastId = db.exec('SELECT last_insert_rowid()');
        return { lastInsertRowid: lastId[0]?.values[0]?.[0] || 0 };
      },
      get: (...params) => {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        if (stmt.step()) {
          const row = stmt.getAsObject();
          stmt.free();
          return row;
        }
        stmt.free();
        return undefined;
      },
      all: (...params) => {
        const stmt = db.prepare(sql);
        if (params.length > 0) {
          stmt.bind(params);
        }
        const results = [];
        while (stmt.step()) {
          results.push(stmt.getAsObject());
        }
        stmt.free();
        return results;
      }
    };
  },
  exec(sql) {
    db.run(sql);
    saveDb();
  }
};

// MySQL表初始化
async function initMysqlTables() {
  const connection = await pool.getConnection();

  try {
    // 用户表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT PRIMARY KEY AUTO_INCREMENT,
        username VARCHAR(50) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role ENUM('admin', 'teacher') NOT NULL,
        name VARCHAR(100) NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 系统设置表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS settings (
        id INT PRIMARY KEY AUTO_INCREMENT,
        setting_key VARCHAR(100) UNIQUE NOT NULL,
        setting_value TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // 实验室类型表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS lab_types (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        code VARCHAR(50) NOT NULL UNIQUE,
        description TEXT,
        color VARCHAR(20) DEFAULT '#3B82F6',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 实验室表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS labs (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        type VARCHAR(50) NOT NULL,
        capacity INT DEFAULT 30,
        location VARCHAR(200),
        equipment TEXT,
        status ENUM('available', 'maintenance', 'disabled') DEFAULT 'available',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 学期表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS semesters (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        year INT NOT NULL,
        term INT NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_current TINYINT DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 时段表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS periods (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(50) NOT NULL,
        start_time VARCHAR(10) NOT NULL,
        end_time VARCHAR(10) NOT NULL,
        sort_order INT DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 预约表
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS bookings (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        lab_id INT NOT NULL,
        date DATE NOT NULL,
        time_slot VARCHAR(50) NOT NULL,
        period_id INT,
        purpose TEXT NOT NULL,
        status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
        approved_by INT,
        approved_at DATETIME,
        remark TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (lab_id) REFERENCES labs(id)
      )
    `);

    // 检查并创建默认管理员
    const [admins] = await connection.execute("SELECT id FROM users WHERE username = 'admin'");
    if (admins.length === 0) {
      const hashedPassword = bcrypt.hashSync('admin123', 10);
      await connection.execute('INSERT INTO users (username, password, role, name) VALUES (?, ?, ?, ?)', ['admin', hashedPassword, 'admin', '系统管理员']);
      console.log('默认管理员账号已创建: admin / admin123');
    }

    // 初始化实验室类型
    const [types] = await connection.execute('SELECT id FROM lab_types');
    if (types.length === 0) {
      const typeData = [
        { name: '物理实验室', code: 'physics', color: '#3B82F6', description: '物理实验专用教室' },
        { name: '化学实验室', code: 'chemistry', color: '#10B981', description: '化学实验专用教室' },
        { name: '生物实验室', code: 'biology', color: '#F59E0B', description: '生物实验专用教室' },
        { name: '科学实验室', code: 'science', color: '#8B5CF6', description: '综合科学实验室' },
        { name: '计算机实验室', code: 'computer', color: '#EF4444', description: '计算机房' }
      ];
      for (const type of typeData) {
        await connection.execute('INSERT INTO lab_types (name, code, color, description) VALUES (?, ?, ?, ?)', [type.name, type.code, type.color, type.description]);
      }
      console.log('实验室类型已初始化');
    }

    // 初始化实验室
    const [labs] = await connection.execute('SELECT id FROM labs');
    if (labs.length === 0) {
      const labData = [
        { name: '物理实验室1', type: 'physics', capacity: 30, location: '教学楼A101' },
        { name: '物理实验室2', type: 'physics', capacity: 30, location: '教学楼A102' },
        { name: '化学实验室1', type: 'chemistry', capacity: 30, location: '教学楼B201' },
        { name: '化学实验室2', type: 'chemistry', capacity: 30, location: '教学楼B202' },
        { name: '生物实验室1', type: 'biology', capacity: 30, location: '教学楼C301' },
        { name: '生物实验室2', type: 'biology', capacity: 30, location: '教学楼C302' }
      ];
      for (const lab of labData) {
        await connection.execute('INSERT INTO labs (name, type, capacity, location) VALUES (?, ?, ?, ?)', [lab.name, lab.type, lab.capacity, lab.location]);
      }
      console.log('实验室数据已初始化');
    }

    // 初始化时段
    const [periods] = await connection.execute('SELECT id FROM periods');
    if (periods.length === 0) {
      const periodData = [
        { name: '第1节', start_time: '08:00', end_time: '08:45', sort_order: 1 },
        { name: '第2节', start_time: '08:55', end_time: '09:40', sort_order: 2 },
        { name: '第3节', start_time: '10:00', end_time: '10:45', sort_order: 3 },
        { name: '第4节', start_time: '10:55', end_time: '11:40', sort_order: 4 },
        { name: '第5节', start_time: '14:00', end_time: '14:45', sort_order: 5 },
        { name: '第6节', start_time: '14:55', end_time: '15:40', sort_order: 6 },
        { name: '第7节', start_time: '16:00', end_time: '16:45', sort_order: 7 },
        { name: '第8节', start_time: '16:55', end_time: '17:40', sort_order: 8 }
      ];
      for (const period of periodData) {
        await connection.execute('INSERT INTO periods (name, start_time, end_time, sort_order) VALUES (?, ?, ?, ?)', [period.name, period.start_time, period.end_time, period.sort_order]);
      }
      console.log('上课时段已初始化');
    }

    // 初始化默认设置
    const [settings] = await connection.execute("SELECT id FROM settings WHERE setting_key = 'school_name'");
    if (settings.length === 0) {
      const settingData = [
        { key: 'school_name', value: 'XX中学' },
        { key: 'school_address', value: '' },
        { key: 'school_contact', value: '' },
        { key: ' semester_weeks', value: '20' },
        { key: 'booking_advance_days', value: '14' },
        { key: 'require_approval', value: 'true' }
      ];
      for (const s of settingData) {
        await connection.execute('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)', [s.key, s.value]);
      }
      console.log('系统设置已初始化');
    }

    console.log('MySQL数据库表初始化完成');
  } finally {
    connection.release();
  }
}

// 初始化数据库
async function initDatabase() {
  if (useMysql) {
    await initMysqlPool();
    await initMysqlTables();
    return mysqlApi;
  } else {
    await initSqlite();
    return sqliteApi;
  }
}

// 导出
module.exports = { db: null, initDatabase, getDbApi: () => useMysql ? mysqlApi : sqliteApi };
