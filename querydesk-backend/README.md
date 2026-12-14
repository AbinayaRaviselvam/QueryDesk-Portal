# QueryDesk Backend (Node.js, Express, MongoDB, Mongoose)

REST API for the QueryDesk React frontend. Routes and JSON shapes follow the frontend README exactly, so the frontend needs no code changes.

## Setup

```powershell
cd querydesk-backend
npm install
Copy-Item .env.example .env      # then edit MONGO_URI and JWT_SECRET
npm run seed                     # DEVELOPMENT ONLY: loads demo users, complaints, resources (WIPES the DB)
npm run dev                      # http://localhost:8000
```

Frontend `.env`:

```
VITE_USE_MOCK=false
VITE_API_URL=http://localhost:8000
```

Restart `npm run dev` in the frontend after changing `.env`.

## Endpoints

| Method | Route | Access |
|---|---|---|
| POST | /auth/login | public |
| POST | /auth/register | public (creates role `user`) |
| GET | /auth/me | any logged-in user |
| GET | /complaints | user: own, staff: assigned + own, admin: all |
| POST | /complaints | any (multipart, field `files`, max 5 x 5 MB) |
| GET | /complaints/:id | owner, assigned staff, admin |
| PATCH | /complaints/:id | staff: status; admin: status, priority, assigned_to |
| POST | /complaints/:id/comments | anyone who can view it (internal notes: staff/admin only) |
| GET | /attachments/:cid/:filename?t=TOKEN | signed link (1 hour), issued inside complaint responses |
| GET | /admin/users?role= | admin |
| POST | /admin/users | admin (create user / staff / admin) |
| PATCH | /admin/users/:id | admin (change name, role, active, reset password) |
| GET | /staff | admin, staff (active staff only) |
| GET | /analytics | admin |
| GET | /resources | any logged-in user |
| GET | /bookings?resource_id=ID | any logged-in user |
| POST | /bookings | any logged-in user (409 on clash) |

Errors are returned as `{ "detail": "message" }`, which is what the frontend displays.

## Going live with many users

1. Never run `npm run seed` on the live database (it deletes everything).
2. Create your first admin: `npm run create-admin -- "Your Name" you@yourcollege.edu StrongPassword`
3. Admins then add staff/admin accounts from **Manage Users** in the app. Everyone else signs up on the register page.
4. Environment variables: `NODE_ENV=production`, a long random `JWT_SECRET`, `CLIENT_URL=https://your-frontend-domain`,
   `TRUST_PROXY=1` when behind a proxy/hosting platform, optional `ALLOWED_EMAIL_DOMAINS=yourcollege.edu`.
5. Booking clashes are serialized with an in-process lock (`utils/lock.js`), which is correct for one server process.
   If you run several instances, wrap the clash check + insert in a MongoDB transaction (needs a replica set, e.g. Atlas).
6. Uploaded files are stored on local disk (`UPLOAD_DIR`). Use a persistent volume, or move to S3/Cloudinary, on hosts with ephemeral disks.

## Roles from email domain

Set `ROLE_EMAIL_DOMAINS=student.tce.edu:user,staff.tce.edu:staff,admin.tce.edu:admin`. Sign-up then accepts only those
domains and assigns the role from the domain. Because anyone can type an `@admin...` address, staff and admin sign-ups are
created **pending** and an existing admin approves them in Manage Users (set `AUTO_APPROVE_PRIVILEGED=true` only if you verify emails).
