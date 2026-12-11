# Intelligent Business Analytics and Inventory Decision Support System

An AI-powered, full-stack SaaS business analytics platform designed to simplify inventory management, automate business operations, and enable data-driven decision-making for small businesses.

## Demo login

For a **fresh local development demo account**, use:

- **Email:** `demo@inventory.local`
- **Password:** `DemoInventory2026!`

From `Backend/`, run `npm run db:seed:demo` after applying the database
migrations to load the synthetic INR Indian kirana-store dataset. The seed
creates these credentials only if the demo account does not already exist; it
does not reset an existing account's password. These public demo credentials
are for local development only and must not be used in production.

## Key Modules

### 1. Inventory Management:

Product management, stock tracking, and low-stock alerts.

### 2. Sales Management:

Transaction processing, billing records, and sales history.

### 3. Business Analytics:

Revenue analysis, sales trends, product performance, and Power BI dashboards.

### 4. AI & Demand Forecasting:

Machine Learning-based demand prediction and intelligent reorder recommendations.

### 5. SaaS Administration:

Authentication, role-based access control, and business account management.

## Technology Stack

```
| Layer               | Technologies           |
| ------------------- | ---------------------- |
|Frontend             | React.js, Tailwind CSS |
|Backend              | Node.js, Express.js    |
|Database             | PostgreSQL             |
|APIs                 | RESTful APIs           |
|Data Analytics       | Python, Pandas, NumPy  |
|Machine Learning     | Scikit-learn, FastAPI  |
|Generative AI        | IBM watsonx.ai, Granite|
|Business Intelligence| Microsoft Power BI     |
|Automation           | n8n, MCP               |
|Version Control      | Git, GitHub            |
|CI/CD                | GitHub Actions         |
|Deployment           | Vercel, Render         |
```

## REST API Endpoints

The current endpoint inventory, frontend/backend source mapping, authorization,
database dependencies, and verification status are maintained in the
[API connectivity audit](Backend/docs/api-connectivity-audit.md).

## Authentication

The backend uses PostgreSQL-backed sessions with HttpOnly cookies. Cookies use
SameSite=Lax and are Secure in production. The frontend fetches and sends CSRF
tokens automatically for requests that change data.

### Authentication endpoints

```
| Method | Endpoint              | Description                                         |
| ------ | --------------------- | --------------------------------------------------- |
| GET    | `/api/auth/csrf`      | Start or refresh a CSRF-protected session           |
| POST   | `/api/auth/register`  | Register a user and create a new business workspace |
| POST   | `/api/auth/login`     | Authenticate and start a session                    |
| GET    | `/api/auth/me`        | Return the signed-in user and authorized workspaces |
| POST   | `/api/auth/logout`    | Invalidate the current session                      |
```

Registration requires a valid email address, a password between 12 and 72
UTF-8 bytes, and a business name between 1 and 200 characters. It creates a
new workspace and assigns its registrant as the owner. It does not grant access
to an existing business; existing businesses require trusted administrator
onboarding and an active membership.

Login failures use a generic response and are rate-limited to five failed
attempts per 15 minutes. Registration is limited to five attempts per hour.
Sessions expire after eight hours of inactivity; signing out invalidates the
server-side session.

In production, configure `SESSION_SECRET` in the backend environment with a
random value of at least 32 bytes. Keep it private and never place it in
frontend configuration or commit it to source control.

## System Architecture

```
                    USERS
                      |
               React Frontend
                   Vercel
                      |
                 REST APIs
                      |
              Node.js + Express
                   Render
                      |
              PostgreSQL DB
                      |
       Node API / services
        |            |
  Python worker   watsonx.ai
  Forecasting    Assistant
                      |
                  Power BI
```

## Project Workflow

```mermaid

flowchart TD
A([Start]) --> B[Login or Registration]
B --> C[Submit CSRF-Protected Request]
C --> D{Login or Register?}
D -- Register --> E[Create User, New Business and Owner Membership]
D -- Login --> F[Verify Credentials and Active Membership]
E --> G[Create PostgreSQL-Backed Session]
F --> H{Login Valid?}
H -- No --> B
H -- Yes --> G
G --> I[Authorized Role-Based Dashboard]

    I --> J[Inventory Management]
    I --> K[Sales Management]
    J --> L{Active Membership for Requested Business?}
    K --> L
    L -- No --> M[403 Access Denied]
    L -- Yes --> N[(PostgreSQL Database)]

    N --> O[Data Processing and Analytics]
    O --> P[Power BI Dashboard]
    O --> Q[Machine Learning Model]
    Q --> R[Demand Forecasting]
    R --> S[Smart Reorder Recommendations]

    N --> T[IBM watsonx.ai]
    T --> U[AI Business Assistant]

    P --> V[Business Owner Reviews Insights]
    S --> V
    U --> V

    V --> W[Data-Driven Business Decisions]
    W --> X([End])

```

## Project Structure

```
Intelligent-Business-Analytics-and-Inventory-Decisions-Support-System/
├── Backend/
│   ├── docs/
│   ├── forecasting/
│   ├── migrations/
│   ├── n8n/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── scripts/
│   │   └── services/
│   ├── test/
│   ├── .env.example
│   └── package.json
├── Frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── auth/
│   │   │   ├── layout/
│   │   │   └── profile/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   └── utils/
│   ├── .env.example
│   └── package.json
├── PowerBI/
├── .github/
├── .gitignore
└── README.md
```

## Run Locally

The frontend and backend have separate package manifests; start each in its own
terminal.

1. Configure `Backend/.env` from `Backend/.env.example`. Set a local PostgreSQL
   `DATABASE_URL`, the frontend origin, and a stable `SESSION_SECRET` of at
   least 32 bytes. Keep credentials out of source control.
2. Apply the checked-in database migrations to a local development database
   deliberately. The application does not run migrations at startup.
3. Start the backend:

   ```powershell
   cd Backend
   npm install
   npm run dev
   ```
4. Start the frontend in a second terminal:

   ```powershell
   cd Frontend
   npm install
   npm run dev
   ```

The frontend development configuration defaults to `http://localhost:5000/api`
when `VITE_API_BASE_URL` is unset. For deployed builds, set
`VITE_API_BASE_URL` to the HTTPS backend origin; the shared client adds one
`/api` path suffix.

Prerequisites: Node.js and npm, PostgreSQL, and Python plus the dependencies in
`Backend/forecasting/requirements.txt` if forecasting workers are being used.

```

## CI/CD & Deployment

```

| Component      | Platform          |
| -------------- | ----------------- |
| Frontend       | Vercel            |
| Backend API    | Render            |
| ML Service     | Render            |
| Database       | Hosted PostgreSQL |
| CI/CD          | GitHub Actions    |
| Source Control | GitHub            |

```

- Automated build, linting, and testing workflows.
- Independent deployment of frontend, backend, and ML services.
- Environment-specific configurations.
- Secure management of application credentials.

## SaaS Capabilities

- Role-based access control.
- Business-specific data isolation.
- Centralized business management.
- Scalable API-based architecture.
- Foundation for multi-tenant operations.

## Project Objectives

- Simplify inventory and sales management.
- Reduce manual business analysis.
- Forecast product demand using Machine Learning.
- Improve stock planning through intelligent recommendations.
- Integrate AI and Business Intelligence for smarter decisions.

## Future Scope

- Supplier and purchase order management.
- Advanced inventory anomaly detection.
- Automated business reports.
- Multi-business support.
- Advanced AI-powered decision support.

## Project Information

- Domain: Full-Stack Development, SaaS, Business Intelligence & AI/ML
- Project Type: Academic CSE Project
- Status: In Development
- Developer: Vrushali Milke

---

Transforming business operations through AI, automation, and data-driven intelligence.
