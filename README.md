# 实验室预约管理系统

一套面向中学实验室的预约管理系统，支持用户/管理员角色，可生成多种统计报表，支持云端部署。

## 功能特性

### 用户角色
- **管理员**: 用户管理、实验室管理、审批预约、查看统计报表
- **老师**: 查看实验室、提交预约、查看我的预约

### 核心功能
- ✅ 用户管理（添加/删除用户）
- ✅ 实验室管理（添加/编辑/删除实验室）
- ✅ 实验室类型管理
- ✅ 上课时段管理
- ✅ 学期管理
- ✅ 预约申请与审批
- ✅ 系统设置（单位信息配置）

### 报表功能
- 📊 周报表
- 📊 月报表
- 📊 学期报表
- 📊 学年报表

### 部署
- 🌐 支持云端部署（Railway、阿里云等）
- 💾 支持 MySQL 数据库

## 快速开始

### 本地开发

```bash
# 安装依赖
npm install

# 启动服务（使用SQLite）
npm start
```

访问 http://localhost:3000

默认管理员账号: `admin` / `admin123`

### 云端部署（Railway）

1. 注册 [Railway](https://railway.app/) 账号
2. 创建新项目，选择 "MySQL" 数据库
3. 部署 Node.js 服务：
   - 连接到 Railway 仓库或上传代码
   - 设置环境变量：
     ```
     USE_MYSQL=true
     DB_HOST=your_mysql_host
     DB_PORT=3306
     DB_USER=your_user
     DB_PASSWORD=your_password
     DB_NAME=lab_booking
     PORT=3000
     ```

## 系统架构

```
┌─────────────────────────────────────┐
│           前端 (HTML/CSS/JS)        │
├─────────────────────────────────────┤
│           后端 (Express.js)         │
├─────────────────────────────────────┤
│         数据库 (MySQL/SQLite)       │
└─────────────────────────────────────┘
```

## API 接口

### 登录认证
- `POST /api/login` - 登录
- `POST /api/logout` - 登出
- `GET /api/current-user` - 获取当前用户

### 管理员接口
- `GET /api/admin/users` - 获取用户列表
- `POST /api/admin/users` - 创建用户
- `DELETE /api/admin/users/:id` - 删除用户
- `GET /api/admin/labs` - 获取实验室列表
- `POST /api/admin/labs` - 添加实验室
- `PUT /api/admin/labs/:id` - 更新实验室
- `GET /api/admin/bookings` - 获取预约列表
- `PUT /api/admin/bookings/:id` - 审批预约
- `GET /api/admin/stats` - 获取统计数据

### 报表接口
- `GET /api/reports/weekly` - 周报表
- `GET /api/reports/monthly` - 月报表
- `GET /api/reports/semester` - 学期报表
- `GET /api/reports/year` - 学年报表

### 老师接口
- `GET /api/teacher/labs` - 获取可用实验室
- `GET /api/teacher/bookings` - 获取我的预约
- `POST /api/teacher/bookings` - 提交预约
- `DELETE /api/teacher/bookings/:id` - 取消预约

### 系统设置
- `GET /api/settings` - 获取设置
- `PUT /api/settings` - 更新设置
- `GET /api/lab-types` - 获取实验室类型
- `POST /api/lab-types` - 添加类型
- `GET /api/periods` - 获取时段
- `GET /api/semesters` - 获取学期

## 目录结构

```
lab-booking/
├── public/
│   ├── admin.html       # 管理员后台
│   ├── teacher.html     # 教师端
│   ├── index.html       # 登录页面
│   ├── css/
│   │   └── style.css    # 样式
│   └── js/
│       ├── admin.js     # 管理员脚本
│       └── teacher.js   # 教师脚本
├── database.js          # 数据库模块
├── server.js            # 后端服务
├── package.json
└── .env                 # 环境变量
```

## 技术栈

- **前端**: HTML5, CSS3, JavaScript (原生)
- **后端**: Node.js, Express.js
- **数据库**: MySQL / SQLite
- **部署**: Railway (支持MySQL云端部署)

## 许可证

MIT License
