const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const { initDatabase, getDbApi } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'lab-booking-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// 初始化数据库
let db;

async function startServer() {
  db = await initDatabase();

  app.listen(PORT, () => {
    console.log(`服务器已启动: http://localhost:${PORT}`);
    console.log(`默认管理员账号: admin / admin123`);
  });
}

// ============ 通用接口 ============

// 登录接口
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = await db.prepare('SELECT * FROM users WHERE username = ?').get(username);

  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.json({ success: false, message: '用户名或密码错误' });
  }

  req.session.user = { id: user.id, username: user.username, role: user.role, name: user.name };
  res.json({ success: true, user: req.session.user });
});

// 登出接口
app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

// 获取当前用户
app.get('/api/current-user', (req, res) => {
  if (req.session.user) {
    res.json({ user: req.session.user });
  } else {
    res.json({ user: null });
  }
});

// 修改密码
app.post('/api/change-password', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const { oldPassword, newPassword } = req.body;
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.user.id);

  if (!bcrypt.compareSync(oldPassword, user.password)) {
    return res.json({ success: false, message: '原密码错误' });
  }

  const hashedPassword = bcrypt.hashSync(newPassword, 10);
  await db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, req.session.user.id);
  res.json({ success: true, message: '密码修改成功' });
});

// ============ 系统设置接口 ============

// 获取系统设置
app.get('/api/settings', async (req, res) => {
  const settings = await db.prepare('SELECT * FROM settings').all();
  const settingsObj = {};
  settings.forEach(s => {
    settingsObj[s.setting_key] = s.setting_value;
  });
  res.json({ settings: settingsObj });
});

// 更新系统设置 (仅管理员)
app.put('/api/settings', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { key, value } = req.body;
  await db.prepare('UPDATE settings SET setting_value = ? WHERE setting_key = ?').run(value, key);
  res.json({ success: true, message: '设置更新成功' });
});

// ============ 实验室类型接口 ============

// 获取所有实验室类型
app.get('/api/lab-types', async (req, res) => {
  const types = await db.prepare('SELECT * FROM lab_types ORDER BY id').all();
  res.json({ types });
});

// 添加实验室类型 (仅管理员)
app.post('/api/lab-types', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, code, description, color } = req.body;
  try {
    const result = await db.prepare('INSERT INTO lab_types (name, code, description, color) VALUES (?, ?, ?, ?)').run(name, code, description || '', color || '#3B82F6');
    res.json({ success: true, message: '类型添加成功', id: result.lastInsertRowid });
  } catch (err) {
    res.json({ success: false, message: '类型代码已存在' });
  }
});

// 更新实验室类型
app.put('/api/lab-types/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, description, color } = req.body;
  await db.prepare('UPDATE lab_types SET name = ?, description = ?, color = ? WHERE id = ?').run(name, description, color, req.params.id);
  res.json({ success: true, message: '类型更新成功' });
});

// 删除实验室类型
app.delete('/api/lab-types/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  // 检查是否有实验室使用此类型
  const labs = await db.prepare('SELECT COUNT(*) as count FROM labs WHERE type = ?').get(req.params.id);
  if (labs && labs.count > 0) {
    return res.json({ success: false, message: '该类型下有实验室，无法删除' });
  }

  await db.prepare('DELETE FROM lab_types WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '类型删除成功' });
});

// ============ 学期管理接口 ============

// 获取所有学期
app.get('/api/semesters', async (req, res) => {
  const semesters = await db.prepare('SELECT * FROM semesters ORDER BY year DESC, term DESC').all();
  res.json({ semesters });
});

// 获取当前学期
app.get('/api/semesters/current', async (req, res) => {
  const semester = await db.prepare('SELECT * FROM semesters WHERE is_current = 1').get();
  res.json({ semester });
});

// 添加学期
app.post('/api/semesters', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, year, term, start_date, end_date } = req.body;

  // 清除其他学期的当前状态
  await db.prepare('UPDATE semesters SET is_current = 0').run();

  const result = await db.prepare('INSERT INTO semesters (name, year, term, start_date, end_date, is_current) VALUES (?, ?, ?, ?, ?, 1)').run(name, year, term, start_date, end_date);
  res.json({ success: true, message: '学期设置成功', id: result.lastInsertRowid });
});

// 更新学期
app.put('/api/semesters/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, year, term, start_date, end_date, is_current } = req.body;

  if (is_current) {
    await db.prepare('UPDATE semesters SET is_current = 0').run();
  }

  await db.prepare('UPDATE semesters SET name = ?, year = ?, term = ?, start_date = ?, end_date = ?, is_current = ? WHERE id = ?').run(name, year, term, start_date, end_date, is_current ? 1 : 0, req.params.id);
  res.json({ success: true, message: '学期更新成功' });
});

// 删除学期
app.delete('/api/semesters/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  await db.prepare('DELETE FROM semesters WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '学期删除成功' });
});

// ============ 时段管理接口 ============

// 获取所有时段
app.get('/api/periods', async (req, res) => {
  const periods = await db.prepare('SELECT * FROM periods ORDER BY sort_order').all();
  res.json({ periods });
});

// 添加时段
app.post('/api/periods', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, start_time, end_time, sort_order } = req.body;
  const result = await db.prepare('INSERT INTO periods (name, start_time, end_time, sort_order) VALUES (?, ?, ?, ?)').run(name, start_time, end_time, sort_order || 0);
  res.json({ success: true, message: '时段添加成功', id: result.lastInsertRowid });
});

// 更新时段
app.put('/api/periods/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, start_time, end_time, sort_order } = req.body;
  await db.prepare('UPDATE periods SET name = ?, start_time = ?, end_time = ?, sort_order = ? WHERE id = ?').run(name, start_time, end_time, sort_order, req.params.id);
  res.json({ success: true, message: '时段更新成功' });
});

// 删除时段
app.delete('/api/periods/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  await db.prepare('DELETE FROM periods WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '时段删除成功' });
});

// ============ 管理员接口 ============

// 获取所有用户
app.get('/api/admin/users', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const users = await db.prepare('SELECT id, username, role, name, created_at FROM users ORDER BY created_at DESC').all();
  res.json({ users });
});

// 创建用户
app.post('/api/admin/users', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { username, password, role, name } = req.body;

  try {
    const hashedPassword = bcrypt.hashSync(password, 10);
    const result = await db.prepare('INSERT INTO users (username, password, role, name) VALUES (?, ?, ?, ?)').run(username, hashedPassword, role, name);
    res.json({ success: true, message: '用户创建成功', userId: result.lastInsertRowid });
  } catch (err) {
    res.json({ success: false, message: '用户名已存在' });
  }
});

// 删除用户
app.delete('/api/admin/users/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const userId = parseInt(req.params.id);
  if (userId === req.session.user.id) {
    return res.json({ success: false, message: '不能删除当前登录账号' });
  }

  await db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ success: true, message: '用户删除成功' });
});

// 获取所有实验室
app.get('/api/admin/labs', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const labs = await db.prepare(`
    SELECT l.*, lt.name as type_name, lt.color as type_color
    FROM labs l
    LEFT JOIN lab_types lt ON l.type = lt.id
    ORDER BY l.type, l.id
  `).all();
  res.json({ labs });
});

// 添加实验室
app.post('/api/admin/labs', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, type, capacity, location, equipment } = req.body;
  const result = await db.prepare('INSERT INTO labs (name, type, capacity, location, equipment) VALUES (?, ?, ?, ?, ?)').run(name, type, capacity || 30, location || '', equipment || '');
  res.json({ success: true, message: '实验室添加成功', id: result.lastInsertRowid });
});

// 更新实验室
app.put('/api/admin/labs/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { name, type, capacity, location, equipment, status } = req.body;
  await db.prepare('UPDATE labs SET name = ?, type = ?, capacity = ?, location = ?, equipment = ?, status = ? WHERE id = ?').run(name, type, capacity, location, equipment, status, req.params.id);
  res.json({ success: true, message: '实验室更新成功' });
});

// 删除实验室
app.delete('/api/admin/labs/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  // 检查是否有预约
  const bookings = await db.prepare('SELECT COUNT(*) as count FROM bookings WHERE lab_id = ? AND status != "rejected"').get(req.params.id);
  if (bookings && bookings.count > 0) {
    return res.json({ success: false, message: '该实验室有预约记录，无法删除' });
  }

  await db.prepare('DELETE FROM labs WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: '实验室删除成功' });
});

// 获取所有预约
app.get('/api/admin/bookings', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { status, date, lab_id, page = 1, limit = 50 } = req.query;

  let sql = `
    SELECT b.*, u.name as user_name, u.username, l.name as lab_name, l.type as lab_type
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN labs l ON b.lab_id = l.id
    WHERE 1=1
  `;
  const params = [];

  if (status) {
    sql += ' AND b.status = ?';
    params.push(status);
  }
  if (date) {
    sql += ' AND b.date = ?';
    params.push(date);
  }
  if (lab_id) {
    sql += ' AND b.lab_id = ?';
    params.push(lab_id);
  }

  sql += ' ORDER BY b.date DESC, b.time_slot LIMIT ? OFFSET ?';
  params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit));

  const bookings = await db.prepare(sql).all(...params);
  res.json({ bookings });
});

// 审批预约
app.put('/api/admin/bookings/:id', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { status, remark } = req.body;
  const approvedBy = req.session.user.id;
  const approvedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');

  await db.prepare('UPDATE bookings SET status = ?, approved_by = ?, approved_at = ?, remark = ? WHERE id = ?').run(status, approvedBy, approvedAt, remark || '', req.params.id);
  res.json({ success: true, message: status === 'approved' ? '预约已批准' : '预约已拒绝' });
});

// 统计数据
app.get('/api/admin/stats', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const totalBookings = await db.prepare('SELECT COUNT(*) as count FROM bookings').get();
  const approvedBookings = await db.prepare("SELECT COUNT(*) as count FROM bookings WHERE status = 'approved'").get();
  const pendingBookings = await db.prepare("SELECT COUNT(*) as count FROM bookings WHERE status = 'pending'").get();
  const totalUsers = await db.prepare('SELECT COUNT(*) as count FROM users WHERE role = "teacher"').get();

  const labStats = await db.prepare(`
    SELECT l.name, lt.name as type_name, lt.color as type_color, COUNT(b.id) as booking_count
    FROM labs l
    LEFT JOIN lab_types lt ON l.type = lt.id
    LEFT JOIN bookings b ON l.id = b.lab_id AND b.status = 'approved'
    GROUP BY l.id
    ORDER BY booking_count DESC
  `).all();

  res.json({
    totalBookings: totalBookings?.count || 0,
    approvedBookings: approvedBookings?.count || 0,
    pendingBookings: pendingBookings?.count || 0,
    totalUsers: totalUsers?.count || 0,
    labStats
  });
});

// ============ 报表接口 ============

// 获取周报表
app.get('/api/reports/weekly', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { year, week } = req.query;

  // 计算周的起始和结束日期
  const startOfYear = new Date(year, 0, 1);
  const days = (week - 1) * 7;
  const startDate = new Date(startOfYear);
  startDate.setDate(startDate.getDate() + days);
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + 6);

  const startStr = startDate.toISOString().slice(0, 10);
  const endStr = endDate.toISOString().slice(0, 10);

  const bookings = await db.prepare(`
    SELECT b.*, u.name as user_name, l.name as lab_name, lt.name as type_name, lt.color as type_color
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN labs l ON b.lab_id = l.id
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE b.date >= ? AND b.date <= ? AND b.status = 'approved'
    ORDER BY b.date, b.time_slot
  `).all(startStr, endStr);

  // 按实验室统计
  const labStats = {};
  bookings.forEach(b => {
    if (!labStats[b.lab_id]) {
      labStats[b.lab_id] = { name: b.lab_name, type: b.type_name, type_color: b.type_color, count: 0, hours: 0 };
    }
    labStats[b.lab_id].count++;
    labStats[b.lab_id].hours += 1;
  });

  // 按用户统计
  const userStats = {};
  bookings.forEach(b => {
    if (!userStats[b.user_id]) {
      userStats[b.user_id] = { name: b.user_name, count: 0 };
    }
    userStats[b.user_id].count++;
  });

  res.json({
    week: parseInt(week),
    year: parseInt(year),
    startDate: startStr,
    endDate: endStr,
    totalBookings: bookings.length,
    labStats: Object.values(labStats),
    userStats: Object.values(userStats),
    bookings
  });
});

// 获取月报表
app.get('/api/reports/monthly', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { year, month } = req.query;

  const startDate = new Date(year, month - 1, 1);
  const endDate = new Date(year, month, 0);
  const startStr = startDate.toISOString().slice(0, 10);
  const endStr = endDate.toISOString().slice(0, 10);

  const bookings = await db.prepare(`
    SELECT b.*, u.name as user_name, l.name as lab_name, lt.name as type_name, lt.color as type_color
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN labs l ON b.lab_id = l.id
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE b.date >= ? AND b.date <= ? AND b.status = 'approved'
    ORDER BY b.date, b.time_slot
  `).all(startStr, endStr);

  // 按实验室类型统计
  const typeStats = {};
  bookings.forEach(b => {
    const typeName = b.type_name || '未知';
    if (!typeStats[typeName]) {
      typeStats[typeName] = { name: typeName, color: b.type_color, count: 0 };
    }
    typeStats[typeName].count++;
  });

  // 按实验室统计
  const labStats = {};
  bookings.forEach(b => {
    if (!labStats[b.lab_id]) {
      labStats[b.lab_id] = { name: b.lab_name, type: b.type_name, type_color: b.type_color, count: 0 };
    }
    labStats[b.lab_id].count++;
  });

  // 按用户统计
  const userStats = {};
  bookings.forEach(b => {
    if (!userStats[b.user_id]) {
      userStats[b.user_id] = { name: b.user_name, count: 0 };
    }
    userStats[b.user_id].count++;
  });

  res.json({
    month: parseInt(month),
    year: parseInt(year),
    startDate: startStr,
    endDate: endStr,
    totalBookings: bookings.length,
    typeStats: Object.values(typeStats),
    labStats: Object.values(labStats),
    userStats: Object.values(userStats),
    bookings
  });
});

// 获取学期报表
app.get('/api/reports/semester', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { semester_id } = req.query;

  const semester = await db.prepare('SELECT * FROM semesters WHERE id = ?').get(semester_id);
  if (!semester) {
    return res.json({ success: false, message: '学期不存在' });
  }

  const bookings = await db.prepare(`
    SELECT b.*, u.name as user_name, l.name as lab_name, lt.name as type_name, lt.color as type_color
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN labs l ON b.lab_id = l.id
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE b.date >= ? AND b.date <= ? AND b.status = 'approved'
    ORDER BY b.date, b.time_slot
  `).all(semester.start_date, semester.end_date);

  // 按实验室类型统计
  const typeStats = {};
  bookings.forEach(b => {
    const typeName = b.type_name || '未知';
    if (!typeStats[typeName]) {
      typeStats[typeName] = { name: typeName, color: b.type_color, count: 0 };
    }
    typeStats[typeName].count++;
  });

  // 按实验室统计
  const labStats = {};
  bookings.forEach(b => {
    if (!labStats[b.lab_id]) {
      labStats[b.lab_id] = { name: b.lab_name, type: b.type_name, type_color: b.type_color, count: 0 };
    }
    labStats[b.lab_id].count++;
  });

  // 按用户统计
  const userStats = {};
  bookings.forEach(b => {
    if (!userStats[b.user_id]) {
      userStats[b.user_id] = { name: b.user_name, count: 0 };
    }
    userStats[b.user_id].count++;
  });

  // 按月统计
  const monthStats = {};
  bookings.forEach(b => {
    const month = b.date.substring(0, 7);
    if (!monthStats[month]) {
      monthStats[month] = { month, count: 0 };
    }
    monthStats[month].count++;
  });

  res.json({
    semester,
    totalBookings: bookings.length,
    typeStats: Object.values(typeStats),
    labStats: Object.values(labStats),
    userStats: Object.values(userStats),
    monthStats: Object.values(monthStats),
    bookings
  });
});

// 获取学年报表
app.get('/api/reports/year', async (req, res) => {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.json({ success: false, message: '无权限' });
  }

  const { year } = req.query;

  // 学年从8月1日到次年7月31日
  const startDate = `${year}-08-01`;
  const endDate = `${parseInt(year) + 1}-07-31`;

  const bookings = await db.prepare(`
    SELECT b.*, u.name as user_name, l.name as lab_name, lt.name as type_name, lt.color as type_color
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN labs l ON b.lab_id = l.id
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE b.date >= ? AND b.date <= ? AND b.status = 'approved'
    ORDER BY b.date, b.time_slot
  `).all(startDate, endDate);

  // 按实验室类型统计
  const typeStats = {};
  bookings.forEach(b => {
    const typeName = b.type_name || '未知';
    if (!typeStats[typeName]) {
      typeStats[typeName] = { name: typeName, color: b.type_color, count: 0 };
    }
    typeStats[typeName].count++;
  });

  // 按实验室统计
  const labStats = {};
  bookings.forEach(b => {
    if (!labStats[b.lab_id]) {
      labStats[b.lab_id] = { name: b.lab_name, type: b.type_name, type_color: b.type_color, count: 0 };
    }
    labStats[b.lab_id].count++;
  });

  // 按用户统计
  const userStats = {};
  bookings.forEach(b => {
    if (!userStats[b.user_id]) {
      userStats[b.user_id] = { name: b.user_name, count: 0 };
    }
    userStats[b.user_id].count++;
  });

  // 按月统计
  const monthStats = {};
  bookings.forEach(b => {
    const month = b.date.substring(0, 7);
    if (!monthStats[month]) {
      monthStats[month] = { month, count: 0 };
    }
    monthStats[month].count++;
  });

  res.json({
    year: parseInt(year),
    startDate,
    endDate,
    totalBookings: bookings.length,
    typeStats: Object.values(typeStats),
    labStats: Object.values(labStats),
    userStats: Object.values(userStats),
    monthStats: Object.values(monthStats),
    bookings
  });
});

// ============ 老师接口 ============

// 获取可用实验室
app.get('/api/teacher/labs', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const labs = await db.prepare(`
    SELECT l.*, lt.name as type_name, lt.color as type_color
    FROM labs l
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE l.status = 'available'
    ORDER BY l.type, l.id
  `).all();
  res.json({ labs });
});

// 获取我的预约
app.get('/api/teacher/bookings', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const bookings = await db.prepare(`
    SELECT b.*, l.name as lab_name, lt.name as lab_type, lt.color as type_color
    FROM bookings b
    JOIN labs l ON b.lab_id = l.id
    LEFT JOIN lab_types lt ON l.type = lt.id
    WHERE b.user_id = ?
    ORDER BY b.date DESC, b.time_slot
  `).all(req.session.user.id);
  res.json({ bookings });
});

// 提交预约
app.post('/api/teacher/bookings', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const { lab_id, date, time_slot, purpose, period_id } = req.body;

  // 检查实验室是否存在且可用
  const lab = await db.prepare('SELECT * FROM labs WHERE id = ?').get(lab_id);
  if (!lab) {
    return res.json({ success: false, message: '实验室不存在' });
  }
  if (lab.status !== 'available') {
    return res.json({ success: false, message: '该实验室当前不可用' });
  }

  // 检查同一时段是否已有预约
  const existing = await db.prepare(`
    SELECT * FROM bookings
    WHERE lab_id = ? AND date = ? AND time_slot = ? AND status != 'rejected'
  `).get(lab_id, date, time_slot);

  if (existing) {
    return res.json({ success: false, message: '该时段已有预约' });
  }

  // 创建预约记录
  const result = await db.prepare(`
    INSERT INTO bookings (user_id, lab_id, date, time_slot, period_id, purpose)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.session.user.id, lab_id, date, time_slot, period_id || null, purpose);

  res.json({ success: true, message: '预约申请已提交', bookingId: result.lastInsertRowid });
});

// 取消预约
app.delete('/api/teacher/bookings/:id', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const bookingId = parseInt(req.params.id);
  const booking = await db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(bookingId, req.session.user.id);

  if (!booking) {
    return res.json({ success: false, message: '预约不存在' });
  }

  if (booking.status !== 'pending') {
    return res.json({ success: false, message: '只能取消待审批的预约' });
  }

  await db.prepare('DELETE FROM bookings WHERE id = ?').run(bookingId);
  res.json({ success: true, message: '预约已取消' });
});

// 获取某实验室某日期的已预约时段
app.get('/api/teacher/bookings/slots', async (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: '未登录' });
  }

  const { lab_id, date } = req.query;
  const bookedSlots = await db.prepare(`
    SELECT time_slot FROM bookings
    WHERE lab_id = ? AND date = ? AND status != 'rejected'
  `).all(lab_id, date);

  res.json({ bookedSlots: bookedSlots.map(b => b.time_slot) });
});

// 启动服务器
startServer();
