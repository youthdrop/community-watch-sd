# Community Watch SD

A standalone location-required police-presence reporting app for the City of San Diego.

## What is included

- Anonymous public pin-drop reporting
- Required browser/device location permission
- Draggable map pin
- Automatic approximate address lookup
- Official SanGIS municipal-boundary validation through the ArcGIS Feature Service
- Minimal optional incident category, unit count, and note
- Private staff dashboard with statuses: New, Assigned, En Route, On Scene, Closed
- CopStopSD complaint link after submission
- SQLite locally; PostgreSQL supported through `DATABASE_URL`

## Start the backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

## Start the frontend

Use Node.js 20.19 or newer.

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173

## Staff dashboard

Open http://localhost:5173/staff and enter the `STAFF_ACCESS_KEY` from `backend/.env`.

## Production notes

- Frontend: Vercel
- Backend: Railway
- Set `DATABASE_URL` to Railway PostgreSQL
- Set `CORS_ORIGINS` to the deployed frontend URL
- Replace the default staff access key before deployment
- Set `VITE_COPSTOP_COMPLAINT_URL` to the exact CopStopSD complaint URL

## Safety and privacy

The public form does not request a name, phone number, email address, or account. The server stores the submitted coordinates, approximate address, timestamp, optional minimal details, and operational status. Review your privacy policy and data-retention rules before public launch.

## Live dispatch dashboard

The staff dashboard now uses a WebSocket connection. After staff enter the access key, the browser connects to:

```text
/ws/staff/alerts?key=YOUR_STAFF_KEY
```

New reports appear immediately at the top of every connected staff dashboard. Status changes also synchronize across open dashboards without refreshing. The dashboard shows a green **Live** indicator and automatically reconnects if the connection drops.

### Test live dispatch locally

1. Start the backend on port 8000.
2. Start the frontend on port 5173.
3. Open `http://localhost:5173/staff` in one browser window and enter the staff key.
4. Open `http://localhost:5173` in another window.
5. Submit a test pin. It should appear instantly in the staff window.

For production, set `VITE_API_URL` to the HTTPS Railway backend URL. The frontend automatically changes `https://` to `wss://` for the live WebSocket connection.
