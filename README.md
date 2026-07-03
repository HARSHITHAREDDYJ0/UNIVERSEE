<div align="center">

# 🎓 UniVerse
### Integrated Academic Management System

A full-stack platform for universities and colleges to manage students, exams, certificates, clubs, and campus operations — all in one place.

[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](https://choosealicense.com/licenses/mit/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D16.0.0-brightgreen)](https://nodejs.org/)
[![React](https://img.shields.io/badge/react-18.3.1-blue)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/typescript-latest-blue)](https://www.typescriptlang.org/)

[Features](#features) • [Tech Stack](#tech-stack) • [Getting Started](#getting-started) • [Demo](#demo-accounts)

</div>

---

---

## Features

### Authentication & Access Control
- Multi-role login: Student, Faculty, Admin, Seating Manager, Club Coordinator
- JWT-based authentication with role-based permissions
- Secure password hashing with bcrypt

### Examination System
- Exam scheduling and hall ticket generation (with QR codes)
- CSV bulk upload for mass hall ticket creation
- Seating allocation across rooms with seat-level tracking
- Real-time QR scanning and validation at exam entry
- Fraud detection for duplicate or invalid QR attempts

### Certificate Vault
- Upload and organize certificates (PDF, JPG, PNG)
- Folder-based organization with color coding
- Duplicate detection via file hash
- Shareable links with secure tokens
- Resume and portfolio visibility controls

### AI-Powered Study Tools
- Generate structured notes from lectures (text, PDF, audio, video)
- Smart summaries in multiple formats: Cornell, Outline, Mind Map
- AI decision logging and override tracking

### Club & Event Management
- Create and manage student clubs
- Event planning with approval workflows
- Budget tracking per club and event
- Attendance and document management

### Academic Management
- Course enrollment and syllabus access
- Attendance tracking with analytics
- Student performance dashboard
- Grade tracking across semesters

### Campus & Admin Tools
- SOS emergency alert system
- System-wide notifications (email, in-app)
- Audit logging and system config management
- Bulk upload job tracking with row-level logs

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Radix UI |
| Backend | Node.js, Express.js |
| ORM | Prisma 5 |
| Database | SQLite (dev) / PostgreSQL (prod) |
| Auth | JWT, bcryptjs |
| File Handling | Multer, PDFKit, QRCode |
| Charts | Recharts, React Flow |
| Maps | Leaflet, React Leaflet |
| Email | Nodemailer |
| Docs | Swagger / OpenAPI |

---

## Getting Started

### Prerequisites
- Node.js 16+
- npm

### 1. Clone the repo

```bash
git clone https://github.com/HARSHITHAREDDYJ0/UNIVERSEE.git
cd UNIVERSEE
```

### 2. Set up the backend

```bash
cd backend
npm install
```

Copy the example env file and update values:

```bash
cp .env.example .env
```

Default `.env` for local development (SQLite, no install needed):

```env
DATABASE_URL="file:./prisma/dev.db"
PORT=3001
CORS_ORIGIN=http://localhost:3000
```

Run migrations and start:

```bash
npx prisma migrate dev --name init
npm run dev
```

### 3. Set up the frontend

```bash
cd ../frontend
npm install
npm run dev
```

### Access Points

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:3001/api |
| Swagger Docs | http://localhost:3001/api-docs |
| Prisma Studio | http://localhost:5556 |

---

## Demo Accounts

Once the server starts, demo data is seeded automatically:

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@university.edu | demo123 |
| Student | student@university.edu | demo123 |
| Faculty | faculty@university.edu | demo123 |

---

## Project Structure

```
uniuni/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma       # Database schema
│   │   └── migrations/         # Migration history
│   └── src/
│       ├── routes/             # Express route handlers
│       ├── services/           # Business logic
│       ├── middleware/         # Auth, validation, upload
│       └── index.js            # Entry point
├── frontend/
│   └── src/
│       ├── components/         # Reusable UI components
│       ├── pages/              # Page-level components
│       ├── hooks/              # Custom React hooks
│       └── lib/                # Utilities and API clients
└── data/                       # Sample CSV datasets
```

---

## API Overview

### Auth
```
POST /api/auth/login
POST /api/auth/register
GET  /api/auth/me
```

### Certificates
```
GET    /api/certificates
POST   /api/certificates/upload
PUT    /api/certificates/:id
DELETE /api/certificates/:id
GET    /api/certificates/share/:token
```

### Exams & Hall Tickets
```
GET  /api/exams
POST /api/hall-tickets
POST /api/hall-tickets/bulk-upload
GET  /api/seating
```

### AI Notes
```
POST /api/ai-notes/generate-notes
POST /api/ai-notes/upload-notes
POST /api/ai-notes/generate-summary
```

Full API documentation available at `/api-docs` when the server is running.

---

## Contributing

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "feat: add your feature"`
4. Push and open a PR

---

## License

MIT
