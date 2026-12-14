# QueryDesk: Smart Complaint and Support Management System (Frontend)

React + Vite frontend. It runs out of the box in **demo mode** (sample data stored in the browser) and switches to your FastAPI backend with one setting.

## Features

| Feature | Where |
|---|---|
| Submit complaints with attachments (drag and drop, up to 5 files) | New Complaint |
| Priority levels (Low, Medium, High, Critical), auto-detected or chosen | New Complaint, Complaint detail |
| Admin assigns complaints to staff | Complaints table (quick assign), Complaint detail |
| Status tracking (Open, Assigned, In Progress, Resolved, Closed) with activity timeline | Complaint detail |
| Comments and communication (staff can add internal notes hidden from the requester) | Complaint detail |
| Resolution time analytics (average time, SLA compliance, by category, priority, staff) | Analytics (admin) |
| Campus resource booking with clash check | Resources |

## Run

```bash
npm install
npm run dev
```

Open http://localhost:5173

Demo logins (also available as one-click buttons on the login page):

| Role | Email | Password |
|---|---|---|
| User | user@querydesk.com | user123 |
| Staff | staff@querydesk.com | staff123 |
| Admin | admin@querydesk.com | admin123 |

Roles: **user** sees own complaints, **staff** sees complaints assigned to them and can update status, **admin** sees everything, assigns staff, changes priority and views analytics.

Demo mode limits attachments to 1 MB each because files are kept in browser storage.

## Connect to the FastAPI backend

Copy `.env.example` to `.env` and set:

```
VITE_USE_MOCK=false
VITE_API_URL=http://localhost:8000
```

Enable CORS for `http://localhost:5173` in FastAPI (`CORSMiddleware`). Send JWT as `Authorization: Bearer <token>`.

| Method | Route | Request | Response |
|---|---|---|---|
| POST | `/auth/login` | `{email, password}` | `{token, user:{id,name,email,role}}` (role: user, staff, admin) |
| GET | `/complaints` | | list (user: own, staff: assigned, admin: all) |
| GET | `/complaints/{id}` | | full complaint (see shape below) |
| POST | `/auth/register` | `{name, email, password}` | `{token, user}` (creates role `user`) |
| GET/POST/PATCH | `/admin/users` | admin only: list, create, update (role, active, password) | user objects |
| POST | `/complaints` | multipart form: `title, description, category, priority, files[]` (`category` and `priority` may be `Auto`) | created complaint plus optional `similar_complaint:{id,ref,title}` |
| PATCH | `/complaints/{id}` | any of `{status, priority, assigned_to}` (admin: all three, staff: status only) | updated full complaint |
| POST | `/complaints/{id}/comments` | `{text, internal}` | updated full complaint |
| GET | `/staff` | | `[{id, name, active}]` |
| GET | `/analytics` | | see below |
| GET | `/resources` | | `[{id,name,type,location}]` |
| GET | `/bookings?resource_id=ID` | | `[{id,resource_id,start_time,end_time}]` |
| POST | `/bookings` | `{resource_id,start_time,end_time}` | booking, or 4xx with `detail` on clash |

Complaint shape:

```json
{
  "id": 1, "ref": "QD-1001", "title": "...", "description": "...",
  "category": "Hostel", "priority": "Critical", "status": "Resolved",
  "user_id": 1, "requester_name": "...", "assigned_to": 3, "assignee_name": "...",
  "created_at": "ISO", "updated_at": "ISO", "resolved_at": "ISO or null",
  "attachments": [{"name": "photo.png", "size": 1234, "type": "image/png", "url": "/attachments/5"}],
  "attachment_count": 1, "comment_count": 2,
  "comments": [{"id":1,"author_name":"...","role":"staff","text":"...","internal":false,"created_at":"ISO"}],
  "history": [{"label":"Assigned to Ravi Shankar","by":"Administrator","at":"ISO"}]
}
```

List responses may omit `comments` and `history`. Hide `internal` comments from users with role `user`.

Analytics shape:

```json
{
  "total": 11, "resolved": 6, "open": 5,
  "avg_resolution_hours": 47.7, "fastest_hours": 6, "within_sla_pct": 67,
  "by_category": [{"name":"Hostel","count":2,"resolved":2,"avg_hours":53}],
  "by_priority": [{"name":"High","sla_hours":24,"count":3,"resolved":2,"avg_hours":25}],
  "by_staff":    [{"name":"Ravi Shankar","count":4,"resolved":3,"avg_hours":42}]
}
```

Resolution time = `resolved_at - created_at`. SLA targets: Critical 8h, High 24h, Medium 72h, Low 120h.

## Structure

```
querydesk/
├── index.html
├── package.json
├── vite.config.js
├── .env.example
└── src/
    ├── main.jsx
    ├── App.jsx
    ├── App.css
    ├── index.css
    ├── api/          index.js (real API client), mock.js (demo backend)
    ├── context/      AuthContext.jsx
    ├── utils/        helpers.js
    ├── components/   Sidebar, ProtectedRoute, Badges, StatCard, PageHeader,
    │                 Avatar, Icon, Timeline, CommentThread
    └── pages/        Login, Dashboard, NewComplaint, Complaints,
                      ComplaintDetail, Analytics, Resources, NotFound
```
