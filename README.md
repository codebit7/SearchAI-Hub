# SearchAI-Hub

A full-stack application featuring an intelligent search and recommendation engine. The frontend is built with React/TypeScript, and the backend uses a hybrid Express.js.

---

## Architecture Overview

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  React Frontend  │    │  Express Server │   │Gemenini LLM Model│
│                 │◄──►│                 │◄──►│                 │
│  - Vite + TS    │    │  - Authentication│
│  - shadcn-ui    │    │  - Web Scraping │    │  - Recommendations│
│  - Tailwind CSS │    │  - NLP Processing│    │  - Comparison  │
└─────────────────┘    └─────────────────┘    └─────────────────┘
                                │
                                ▼
                       ┌─────────────────┐
                       │   Supabase DB   │
                       │                 │
                       │  - User Data    │
                       │  - Search History│
                       │  - Item Data    │
                       │  - Embeddings   │
                       └─────────────────┘
```

---

## Tech Stack

### Frontend
- **Vite** — Fast build tooling and dev server
- **TypeScript** — Typed JavaScript
- **React** — UI library
- **shadcn-ui** — Component library
- **Tailwind CSS** — Utility-first CSS framework

### Backend
- **Express.js** (Port 3000) — API server, authentication, web scraping, NLP
- **Gemini**  —  recommendations,comparison
- **Supabase** — PostgreSQL database with pgvector for vector similarity search

### Key Libraries
- **Sentence Transformers** — Natural language processing
- **Puppeteer & Cheerio** — Web scraping and HTML parsing
- **Natural** — NLP utilities
- **pgvector** — Vector similarity search

---

## Project Structure

```
project-root/
├── frontend/                   # React/Vite frontend
│   ├── src/
│   ├── package.json
│   └── ...
├── backend/
│   ├── express-server/
│   │   ├── src/
│   │   │   ├── config/
│   │   │   │   └── supabase.js
│   │   │   ├── controllers/
│   │   │   │   ├── authController.js
│   │   │   │   ├── searchController.js
│   │   │   │   └── recommendationController.js
│   │   │   ├── routes/
│   │   │   │   ├── auth.js
│   │   │   │   ├── search.js
│   │   │   │   └── recommendations.js
│   │   │   └── server.js
│   │   ├── package.json
│   │   └── .env
│   ├── flask-server/
|   | 
│   └── database/
│       └── schema.sql
└── README.md
```

---

## Prerequisites

- Node.js v16 or higher & npm
- A Supabase account and project
-Gemini LLM model API

---

## Quick Start

### 1. Clone the Repository

```bash
git clone <YOUR_GIT_URL>
cd <YOUR_PROJECT_NAME>
```

### 2. Frontend Setup

```bash
cd frontend
npm install

# Start the frontend development server
npm run dev
```

You can also edit files directly in GitHub or use GitHub Codespaces:
- Navigate to the file → click the pencil icon → commit changes.
- Or open the repo in a new Codespace via the green **Code** button → **Codespaces** tab.

### 3. Backend Setup

```bash
cd backend/express-server
npm install
```

### 4. Environment Configuration

#### Express Server (`backend/express-server/.env`)
Create a `.env` file in `backend/express-server` (there is no checked-in `env.example`):

```env
SUPABASE_URL=your_supabase_project_url_here
SUPABASE_ANON_KEY=your_supabase_anon_key_here
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key_here
RAINFOREST_API_KEY=your_rainforest_api_key_here
PORT=3000
NODE_ENV=development
FLASK_SERVER_URL=http://localhost:5000
```

Keep the service-role key private and never put it in the frontend. The backend also accepts
`NEXT_PUBLIC_SUPABASE_URL` as the URL variable for compatibility with existing `.env` files.
`RAINFOREST_API_KEY` is optional, but required for the product search API fallback; without it,
the app returns only results collected directly from retailer pages and does not invent mock results.

#### Frontend (`frontend/.env`)

Set the backend URL used by the frontend. The Vite dev server runs on port `8080`, and the
backend configuration above uses port `3000`:

```env
VITE_API_URL=http://localhost:3000
```

### 5. Database Setup

1. Create a new Supabase project.
2. Enable the **pgvector** extension in your Supabase project settings.
3. Run `backend/database/schema.sql` in the Supabase SQL editor.
4. In Supabase Authentication email templates, configure the **Confirm signup** template to
   include the 6-digit code variable `{{ .Token }}`. Signup sends its verification email once;
   the app verifies that code as a signup OTP.
5. Supabase's built-in email provider is limited to 2 emails per hour. To allow 5 emails per hour,
   configure a custom SMTP provider (or an Auth Send Email Hook), then open **Authentication →
   Rate Limits** and set the email-sending limit to `5`. The per-address cooldown still applies.

The history-table definitions, indexes, RLS policies, and grants are all in
`backend/database/schema.sql`. For an existing database, run the relevant statements from that file
in the Supabase SQL editor; no separate migration files are used.

### 6. Start All Servers

Run these commands in two separate terminals:

```bash
# Terminal 1 — Express backend
cd backend/express-server
npm run start

# Terminal 2 — Vite frontend
cd frontend
npm run dev
```

---

## API Endpoints

### Authentication

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/signup` | Register a new user |
| POST | `/api/auth/signin` | Login an existing user |
| GET | `/api/auth/me` | Get current user info |

#### Signup Example

**Request:**
```json
{
  "firstname": "John",
  "lastname": "Doe",
  "email": "john.doe@example.com",
  "password": "securepassword123"
}
```
**Response:**
```json
{
  "message": "User created successfully",
  "user": {
    "id": "uuid",
    "email": "john.doe@example.com",
    "full_name": "John Doe"
  }
}
```

### Search

#### POST `/api/search`

**Request:**
```json
{
  "query": "best wireless headphones under $100",
  "userId": "user-uuid"
}
```
**Response:**
```json
{
  "success": true,
  "originalQuery": "best wireless headphones under $100",
  "processedQuery": {
    "keyTerms": ["wireless", "headphone", "best"],
    "categories": ["ecommerce"]
  },
  "results": [
    {
      "title": "Sony WH-CH720N Wireless Headphones",
      "price": "$99.99",
      "link": "https://amazon.com/...",
      "source": "Amazon",
      "type": "product"
    }
  ],
  "totalResults": 10
}
```

### Recommendations

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/recommendations` | Get personalized recommendations |
| GET | `/api/recommendations/trending` | Get trending recommendations |

#### POST `/api/recommendations`

**Request:**
```json
{
  "userId": "user-uuid",
  "query": "gaming accessories",
  "limit": 10
}
```
**Response:**
```json
{
  "success": true,
  "recommendations": [
    {
      "id": "item-uuid",
      "title": "Mechanical Gaming Keyboard",
      "category": "electronics",
      "price": 149.99,
      "similarity_score": 0.85,
      "recommendation_type": "bert_similarity"
    }
  ]
}
```

**GET `/api/recommendations/trending` query parameters:**
- `category` (optional) — Filter by category
- `limit` (optional) — Number of results (default: 10)

---

## Development Notes

### Adding New Scraping Sources

1. Create a new scraping function in `searchController.js`.
2. Add it to the appropriate category in `performWebScraping()`.
3. Update the NLP categorization in `categorizeQuery()`.

### Extending the Recommendation System

1. Modify the `RecommendationModel` class in `models/recommendation_model.py`.
2. Add new recommendation strategies.
3. Update the routes in `routes/recommendations.py`.

---

## Deployment

### Production Checklist

- Set all required environment variables (Supabase credentials, Flask secret key, etc.)
- Use **PM2** as a process manager for the Node.js/Express server
- Use **Gunicorn** for the Flask server
- Enable **HTTPS**
- Configure rate limiting
- Set up logging, monitoring, and database backups

---

## Contributing

1. Fork the repository.
2. Create a feature branch.
3. Make your changes and add tests where applicable.
4. Submit a pull request.

---

## License

This project is licensed under the MIT License.

## Support

For support and questions, please open an issue in the repository.
