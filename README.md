# Reading List — Assignment 11 (users, JWT, middleware, ownership)

This continues the Reading List application of the previous assignment (the commit `assignment10-final` is the starting point). It is now **multi-user**: people register and log in, the API recognises them through JSON Web Tokens, every user works with **only their own books**, authors are shared, and changing or deleting an author is reserved for **administrators**. The React client got a login/registration page, a session that survives a reload, a protected route and a role-aware UI.

> **Docker note (unchanged from the previous assignment).** `compose.yaml` uses `mongo:8`, but on my computer `mongo:8` refuses to start (Docker Desktop's Linux kernel is inside the range MongoDB 8 rejects on purpose, see <https://jira.mongodb.org/browse/SERVER-121912>). All evidence below was therefore produced with the same `compose.yaml` and only the image replaced by `mongo:7` (a local override file that is not part of the repository). Nothing in the code depends on the MongoDB version.

## 1. How to install and run

Requirements: Node.js (current LTS), npm, Docker. `bcrypt` installed normally on my computer, so `bcryptjs` is **not** used.

### Database (port 27017, this computer only)

```bash
docker compose up -d          # starts MongoDB in the container "readinglist-mongo"
docker compose logs mongo     # read the MongoDB logs
docker compose down           # stop it (data stays in the named volume)
```

### Server (default port 3000)

```bash
cd server
cp .env.example .env          # then EDIT .env: JWT_SECRET, SEED_PASSWORD (.env is never committed)
npm install
npm run seed                  # empties books, authors AND users, then creates the demo data (safe to repeat)
npm start                     # node --env-file=.env server.js
# or: npm run dev             # node --env-file=.env --watch server.js
```

Generate a strong `JWT_SECRET` (at least 32 characters, the server refuses to start without it) with Node's `crypto` module and paste it into `server/.env`:

```bash
node -p "crypto.randomBytes(48).toString('hex')"
```

| Environment variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port the API listens on |
| `CLIENT_ORIGIN` | `http://localhost:5173` | The single origin allowed by CORS |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/readinglist` | MongoDB connection string |
| `JWT_SECRET` | **none (required)** | Secret that signs the tokens; at least 32 characters, otherwise the server logs a clear message and exits with code 1 before listening |
| `JWT_EXPIRES_IN` | `1h` | Token lifetime: seconds (`3600`) or a duration (`15m`, `1h`, `7d`) |
| `SEED_PASSWORD` | none (required by `npm run seed`) | Password of the seeded accounts (never written in the source code) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none (required by `npm run seed-admin`) | The administrator to create |
| `MONGOOSE_DEBUG` (optional) | unset | `true` prints every query Mongoose sends |

`.env` files are loaded with Node's own option (`node --env-file=.env`); `dotenv` is not used.

### Seeding and the administrator

* `npm run seed` empties the `books`, `authors` and `users` collections, then creates **2 normal users** (`alice@example.com`, `bob@example.com`), **1 administrator** (`admin@example.com`), **5 authors** and **10 books** (5 for Alice, 5 for Bob; 5 genres; 5 rated; 6 with tags). All three accounts use the password from `SEED_PASSWORD`. It is safe to run again and again, and it disconnects when it finishes (the process exits by itself). It also runs `syncIndexes()`, which replaces the old global `(title, author)` index of the previous assignment by the new per-owner one.
* **Creating an administrator.** Administrators can **only** be created by the script, never through the API (registration always creates a `user`, whatever the body says):

  ```bash
  cd server
  ADMIN_EMAIL=boss@example.com ADMIN_PASSWORD='a-long-password' npm run seed-admin
  # or put ADMIN_EMAIL / ADMIN_PASSWORD in server/.env and run: npm run seed-admin
  ```

  It creates the account, or replaces the password and the role of the existing account with that e-mail, hashes the password with bcrypt and exits with a clear message if the e-mail or the password is missing or invalid.

### Client (Vite dev server, port 5173)

```bash
cd client
cp .env.example .env          # VITE_API_URL=http://localhost:3000
npm install
npm run dev
```

| Environment variable | Example | Meaning |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:3000` | Base URL of the API (no Vite proxy: the server sends the CORS headers itself) |

Open <http://localhost:5173>. You are sent to the login page; log in with `alice@example.com` (or `bob@…`, `admin@…`) and your `SEED_PASSWORD`, or create an account. `node_modules/` and `.env` are in `.gitignore` and are not committed.

## 2. File organization and the order of the middleware

```text
.
├── compose.yaml
├── .gitignore
├── README.md
├── server/
│   ├── server.js            # the app: middleware order, routes, 404 fallback, error middleware, connect-then-listen
│   ├── middleware/
│   │   ├── auth.js          # requireAuth, requireRole(...roles), signToken
│   │   ├── logger.js        # requestLogger
│   │   └── validateId.js    # validateId
│   ├── models/
│   │   ├── User.js          # email, passwordHash (select: false), role
│   │   ├── Book.js          # + owner; unique index (owner, title, author)
│   │   ├── Author.js
│   │   └── toJSON.js        # shared transform: id instead of _id, no __v, NO passwordHash
│   ├── credentials.js       # e-mail / password rules (8 chars, 72 bytes) and the bcrypt cost, shared by register, seed and seed-admin
│   ├── errors.js            # translateError() + route() wrapper (400 / 409 for database errors)
│   ├── query.js             # hand-written checks of the GET /api/books query options
│   ├── seed.js              # npm run seed
│   ├── seed-admin.js        # npm run seed-admin
│   ├── .env.example
│   ├── package.json         # "type": "module"; start, dev, seed, seed-admin
│   └── package-lock.json
└── client/
    ├── src/
    │   ├── api/
    │   │   ├── request.js   # shared helper: Bearer header, unauthorized handler (the only fetch / import.meta.env)
    │   │   ├── auth.js      # login, register, getMe
    │   │   ├── books.js
    │   │   └── authors.js
    │   ├── components/      # Filters, BookList, BookItem, BookForm, AuthorsPanel, Pagination, StatsPanel, ErrorMessage
    │   ├── pages/           # LoginPage.jsx, BooksPage.jsx
    │   ├── AuthContext.jsx  # AuthProvider + useAuth: user, token, login, register, logout
    │   ├── ProtectedRoute.jsx
    │   ├── constants.js
    │   ├── App.jsx          # the routes
    │   └── main.jsx         # BrowserRouter > AuthProvider > App
    ├── .env.example
    ├── index.html
    └── package.json
```

### Order of the middleware (in `server.js`) and the reason for each

| # | Middleware | One-line reason |
| --- | --- | --- |
| 1 | `requestLogger` | First, so that it sees every request, including preflights and the ones rejected later (it logs method, URL, status and duration when the response *finishes*, never a body or an `Authorization` header). |
| 2 | `cors({ origin: CLIENT_ORIGIN })` | Before `requireAuth`, because the browser's `OPTIONS` preflight never carries a token and would otherwise get a `401` (see reasoning question 1). |
| 3 | `express.json()` | Before every route that reads `req.body` (register, login, books...). |
| 4 | Public routes `POST /api/auth/register`, `POST /api/auth/login` | Registered **before** the `requireAuth` lines so that nobody needs a token to get a token. |
| 5 | `app.use('/api/me' \| '/api/books' \| '/api/stats' \| '/api/authors', requireAuth)` | Applied to path **prefixes**, so any route added later under them is protected automatically; it comes after the public routes and before the protected ones. |
| 6 | Per route: `requireRole('admin')` then `validateId` (author `PATCH`/`DELETE`), `validateId` (routes with `:id`) | `requireRole` needs `req.user`, so it runs after `requireAuth`; it also runs before `validateId` so a normal user always gets `403` and learns nothing about ids. |
| 7 | `app.use('/api', …)` 404 fallback | After all routes: only requests that matched nothing reach it. |
| 8 | Error-handling middleware (4 parameters) | Last: it catches whatever the routes pass to `next(err)`: malformed JSON → 400 JSON, anything else → `500 {"error":"Something went wrong"}` (logged, no stack trace in the answer). |

## 3. Design notes

* **Passwords.** Only a bcrypt hash (cost factor 12) is stored in `passwordHash`; there is no `password` field in the database. The field is `select: false` (excluded from every query unless asked for with `.select('+passwordHash')`, which only login does) **and** the shared `toJSON` transform deletes it, so it cannot leave the server by accident. Passwords are never logged.
* **Registration.** `email` and `password` must be strings, the password must have at least 8 characters and at most 72 **bytes**. A duplicate e-mail is a `409` produced by the database's **unique index** (error code `11000`), not by "search, then insert". The e-mail is trimmed and lower-cased; any `role` (or other unexpected field) in the body is ignored.
* **Login.** An unknown e-mail and a wrong password give the **same** `401` (status, message `Invalid email or password`, `WWW-Authenticate: Bearer`). The server always runs one `bcrypt.compare`, against a dummy hash when the user does not exist, so both cases also take the same time. A missing / non-string field is a `400`.
* **Tokens.** HS256, secret from `JWT_SECRET`. The payload has `sub` (the user's id) and `role`, plus `iat`/`exp` — no e-mail, no hash. Default lifetime one hour (`JWT_EXPIRES_IN`). `jwt.verify` **pins the algorithm** (`algorithms: ['HS256']`). `jwt.decode` is never used for decisions.
* **`requireAuth`.** Reads `Authorization: Bearer <token>`, verifies the token, loads the user from the database and sets `req.user`. A missing / malformed / tampered / expired token, or a token whose user no longer exists, is a `401` with `WWW-Authenticate: Bearer` and a generic message. A *database* error while loading the user is not the client's fault: it goes to `next(err)` and ends as a `500` from the error middleware. The **role is read from the database**, not from the token, so a demoted or deleted user loses access immediately.
* **Ownership.** `Book.owner` is required and `immutable`. The owner is set by the server from `req.user` on creation; an `owner` in the body is ignored and it cannot be changed by `PUT`/`PATCH` (it is not in the list of accepted fields). **Every** book query includes the owner: list, count (`X-Total-Count`), one, update, delete and the `$match` at the start of the statistics pipeline. A book that does not exist and a book of another user are **both** a `404` with the same message.
* **Uniqueness per owner.** The unique index is now `{ owner, title, author }` (case-insensitive collation): two users may both have "The Hobbit" by the same author, one user may not have it twice (`409`). Deleting an author who still has books is a `409` even when the books belong to another user (the check does not use the owner).
* **`401` vs `403` vs `404`.** `401`: no/invalid/expired token. `403`: authenticated but the role does not allow it (a `user` changing or deleting an author). `404`: the book does not exist *or is not yours*.
* **Everything else from the previous assignment is kept**: query options and paging, `404` fallback for unknown `/api` routes, JSON `400` for malformed JSON bodies, the four-parameter error middleware, Mongoose validation, `X-Total-Count`.

## 4. React client

* **API module.** `src/api/request.js` is the one shared helper: it adds `Authorization: Bearer <token>` when a token exists, sets `Content-Type` only when there is a body, turns the server's `{ error, details }` into an `ApiError`, and calls a registered **unauthorized handler** when the API answers `401` for a request that carried a token. `src/api/auth.js` provides `login`, `register` and `getMe` (`GET /api/me`). Components never call `fetch`.
* **Session.** `AuthContext.jsx` provides `user`, `token`, `login`, `register` and `logout` (and the `useAuth` hook). The session is kept in `localStorage` as **only `{ token, user }`** (never the password), so a reload does not log the user out. The stored token is given to the request helper when the module is first imported — before React renders — because the effects of child components run before those of their parent; otherwise the first request after a reload would go out without a token.
* **Expiry.** On a `401` for a token that was sent, the handler logs out (clears the storage), and the visitor lands on the login page with the message *"Your session has expired. Please log in again."* (the handler is idempotent because three requests may fail at once).
* **Pages and routing** (React Router): `/login` (`LoginPage`: a mode toggle between *Log in* and *Register*, shows the server's messages including `details`, disables the submit button while a request is running; after registering it logs in with the same credentials) and `/` (`BooksPage` inside `ProtectedRoute`). `ProtectedRoute` redirects visitors without a session to `/login` and remembers the page they asked for; after a successful login they are sent back to it. The books page shows **who is signed in (e-mail and role)** and a **Log out** button.
* **Role-aware UI.** Only an administrator sees the *Edit* (rename) and *Delete* buttons of authors; this only mirrors the server's rule. If a non-admin request were sent anyway, the client shows the server's `403` message (every failed request shows the server's message).
* **Kept from before:** loading / error / empty states, search, genre / read / author filters and sorting through the server, paging, add / edit / read toggle / rating / delete, statistics (now the signed-in user's own) refreshed after every change, stale requests cancelled with `AbortController`, no screen change before the server confirms, immutable state updates. User-provided text is only ever rendered as React text, never as HTML.

## 5. Testing evidence

All answers below are real. The `Date`, `ETag`, `Vary`, `X-Powered-By` and `Connection` headers are trimmed, and `Access-Control-Expose-Headers` is only kept in the preflight. `$BASE` is `http://localhost:3000`; `$ALICE`, `$BOB`, `$ADMIN` are tokens from `POST /api/auth/login`; `$TAMPERED` and `$EXPIRED` are explained below. For the tests I pointed `MONGODB_URI` at a separate database (`readinglist_a11`) so that my data from the previous assignment stayed untouched; it was seeded with `npm run seed`.

### 5.1 `curl --include`

**1. `201` registration — the response contains **no hash****

```text
$ curl --include -X POST $BASE/api/auth/register -H 'Content-Type: application/json' -d '{"email":"carol@example.com","password":"carolpass123"}'
HTTP/1.1 201 Created
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 153

{"email":"carol@example.com","role":"user","createdAt":"2026-12-06T07:32:32.133Z","updatedAt":"2026-12-06T07:32:32.133Z","id":"6b150f90143e1521bec56d9c"}
```

**2. `201` registration with an extra `"role": "admin"` field — it **still creates a normal user** (`"role":"user"`)**

```text
$ curl --include -X POST $BASE/api/auth/register -H 'Content-Type: application/json' -d '{"email":"dave@example.com","password":"davepass123","role":"admin"}'
HTTP/1.1 201 Created
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 152

{"email":"dave@example.com","role":"user","createdAt":"2026-12-06T07:32:32.414Z","updatedAt":"2026-12-06T07:32:32.414Z","id":"6b150f90143e1521bec56d9d"}
```

**3. `409` duplicate e-mail (same address in another case, `CAROL@…`)**

```text
$ curl --include -X POST $BASE/api/auth/register -H 'Content-Type: application/json' -d '{"email":"CAROL@example.com","password":"another-pass-1"}'
HTTP/1.1 409 Conflict
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 54

{"error":"An account with this e-mail already exists"}
```

**4. `400` invalid e-mail and too-short password (both problems listed in `details`)**

```text
$ curl --include -X POST $BASE/api/auth/register -H 'Content-Type: application/json' -d '{"email":"not-an-email","password":"short"}'
HTTP/1.1 400 Bad Request
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 129

{"error":"Validation failed","details":["\"email\" must be a valid e-mail address","\"password\" must be at least 8 characters"]}
```

**5. `200` login (token and user; the token is shortened here)**

```text
$ curl --include -X POST $BASE/api/auth/login -H 'Content-Type: application/json' -d '{"email":"alice@example.com","password":"seedpass123"}'
HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 364

{"token":"eyJhbGciOiJIU…(shortened here)","user":{"email":"alice@example.com","role":"user","createdAt":"2026-12-06T07:32:30.817Z","updatedAt":"2026-12-06T07:32:30.817Z","id":"6b150f8e198bac30066179ea"}}
```

**6. `401` login with a **wrong password****

```text
$ curl --include -X POST $BASE/api/auth/login -H 'Content-Type: application/json' -d '{"email":"alice@example.com","password":"WRONG-password"}'
HTTP/1.1 401 Unauthorized
Access-Control-Allow-Origin: http://localhost:5173
WWW-Authenticate: Bearer
Content-Type: application/json; charset=utf-8
Content-Length: 37

{"error":"Invalid email or password"}
```

**7. `401` login with an **unknown e-mail** — status, headers and body are identical to 6**

```text
$ curl --include -X POST $BASE/api/auth/login -H 'Content-Type: application/json' -d '{"email":"nobody@example.com","password":"WRONG-password"}'
HTTP/1.1 401 Unauthorized
Access-Control-Allow-Origin: http://localhost:5173
WWW-Authenticate: Bearer
Content-Type: application/json; charset=utf-8
Content-Length: 37

{"error":"Invalid email or password"}
```

**8. `200` `GET /api/me` with a token**

```text
$ curl --include $BASE/api/me -H "Authorization: Bearer $ALICE"
HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 153

{"email":"alice@example.com","role":"user","createdAt":"2026-12-06T07:32:30.817Z","updatedAt":"2026-12-06T07:32:30.817Z","id":"6b150f8e198bac30066179ea"}
```

**9. `401` `GET /api/me` **without a token** (note the `WWW-Authenticate` header)**

```text
$ curl --include $BASE/api/me
HTTP/1.1 401 Unauthorized
Access-Control-Allow-Origin: http://localhost:5173
WWW-Authenticate: Bearer
Content-Type: application/json; charset=utf-8
Content-Length: 35

{"error":"Authentication required"}
```

**10. `401` a **tampered** token (explained below)**

```text
$ curl --include $BASE/api/me -H "Authorization: Bearer $TAMPERED"
HTTP/1.1 401 Unauthorized
Access-Control-Allow-Origin: http://localhost:5173
WWW-Authenticate: Bearer
Content-Type: application/json; charset=utf-8
Content-Length: 35

{"error":"Authentication required"}
```

**11. `404` a book **owned by another user** (Alice asks for Bob's book)**

```text
$ curl --include $BASE/api/books/$BOB_BOOK -H "Authorization: Bearer $ALICE"   # a book that belongs to Bob
HTTP/1.1 404 Not Found
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 51

{"error":"Book 6b150f8e198bac30066179f7 not found"}
```

**12. `200` the same book asked by its owner (Bob)**

```text
$ curl --include $BASE/api/books/$BOB_BOOK -H "Authorization: Bearer $BOB"     # the same book, asked by its owner
HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 301

{"title":"The Hobbit","owner":"6b150f8e198bac30066179eb","author":{"name":"J.R.R. Tolkien","id":"6b150f8e198bac30066179ed"},"year":1937,"genre":"fantasy","read":false,"rating":null,"tags":[],"createdAt":"2026-12-06T07:32:30.829Z","updatedAt":"2026-12-06T07:32:30.829Z","id":"6b150f8e198bac30066179f7"}
```

**13. A book created with an `owner` in the body: `201`, and the stored `owner` is **Alice, the authenticated user** (compare with `id` in evidence 8), not `000…0`**

```text
$ curl --include -X POST $BASE/api/books -H "Authorization: Bearer $ALICE" -H 'Content-Type: application/json' -d '{"title":"Dune","author":"$TOLKIEN","year":1965,"genre":"fiction","owner":"000000000000000000000000"}'
HTTP/1.1 201 Created
Access-Control-Allow-Origin: http://localhost:5173
Location: /api/books/6b150f91143e1521bec56d9f
Content-Type: application/json; charset=utf-8
Content-Length: 295

{"title":"Dune","owner":"6b150f8e198bac30066179ea","author":{"name":"J.R.R. Tolkien","id":"6b150f8e198bac30066179ed"},"year":1965,"genre":"fiction","read":false,"rating":null,"tags":[],"createdAt":"2026-12-06T07:32:33.635Z","updatedAt":"2026-12-06T07:32:33.635Z","id":"6b150f91143e1521bec56d9f"}
```

**14. `403` a normal user deleting an author**

```text
$ curl --include -X DELETE $BASE/api/authors/$TOLKIEN -H "Authorization: Bearer $ALICE"   # normal user
HTTP/1.1 403 Forbidden
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 49

{"error":"You do not have permission to do this"}
```

**15. administrator deleting an author who still has books: `409` (explanation: books of any user count)**

```text
$ curl --include -X DELETE $BASE/api/authors/$TOLKIEN -H "Authorization: Bearer $ADMIN"   # administrator, but the author still has books
HTTP/1.1 409 Conflict
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 55

{"error":"Cannot delete an author who still has books"}
```

**16. administrator deleting an author without books: `204`**

```text
$ curl --include -X DELETE $BASE/api/authors/$NEW_AUTHOR -H "Authorization: Bearer $ADMIN"   # administrator, author without books (created just before by Alice)
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
```

**17. `GET /api/stats` for Alice (6 books)**

```text
$ curl --include $BASE/api/stats -H "Authorization: Bearer $ALICE"
HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 111

{"total":6,"read":3,"unread":3,"averageRating":4.7,"byGenre":{"fantasy":1,"fiction":2,"history":1,"science":2}}
```

**18. `GET /api/stats` for Bob (5 books) — different numbers**

```text
$ curl --include $BASE/api/stats -H "Authorization: Bearer $BOB"
HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Content-Type: application/json; charset=utf-8
Content-Length: 103

{"total":5,"read":2,"unread":3,"averageRating":3.5,"byGenre":{"fantasy":2,"fiction":2,"non-fiction":1}}
```

**19. The preflight (`OPTIONS`) of a request that will carry `Authorization`, simulated with curl: answered `204` **without a token****

```text
$ curl --include -X OPTIONS $BASE/api/books -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization'
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE
Access-Control-Allow-Headers: authorization
Access-Control-Expose-Headers: X-Total-Count,Location
Content-Length: 0
```

**20. `401` an **expired** token**

```text
$ curl --include $BASE/api/me -H "Authorization: Bearer $EXPIRED"   # token issued by a server started with JWT_EXPIRES_IN=1, used after 2 seconds
HTTP/1.1 401 Unauthorized
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Expose-Headers: X-Total-Count,Location
WWW-Authenticate: Bearer
Content-Type: application/json; charset=utf-8
Content-Length: 35

{"error":"Authentication required"}
```

Payload of that token (decoded only to *show* it): `{"role":"user","iat":1796542368,"exp":1796542369,"sub":"6b150f8e198bac30066179ea"} lifetime(s)= 1` — it lived one second.

**How the two bad tokens were produced.**

* *Tampered* (evidence 10): I logged in as Alice (a `user`), decoded the payload part of her token (base64url), changed `"role":"user"` to `"role":"admin"`, encoded it again and joined it with the **original** header and signature (a small Node script). The signature no longer matches the payload, so `jwt.verify` fails (`JsonWebTokenError: invalid signature`) and the server answers `401`.
* *Expired* (evidence 20): I started a second server instance with `PORT=3001 JWT_EXPIRES_IN=1` (a token valid for one second), logged in there, checked that the token worked immediately (`200`), waited two seconds and used it again: `401`.

**The request logger** (excerpt of the server's console while these requests ran; no bodies, no tokens, no passwords):

```text
POST /api/auth/login 401 273.0ms
POST /api/auth/login 401 275.3ms
POST /api/auth/login 401 272.9ms
POST /api/auth/login 401 271.6ms
POST /api/auth/login 401 270.1ms
POST /api/auth/login 401 270.7ms
POST /api/auth/login 401 269.2ms
GET /api/me 200 5.0ms
```

### 5.2 `mongosh` (run inside the container: `docker exec readinglist-mongo mongosh readinglist_a11 --eval '…'`)

**`db.users.findOne({ email: "alice@example.com" })`**

```text
{
  _id: ObjectId('6b150f8e198bac30066179ea'),
  email: 'alice@example.com',
  passwordHash: '$2b$12$UDNUIoKcMGne5cFtjoAjXeID5T0OcTfmfuoKX5dH.4VNrSS3aVGHK',
  role: 'user',
  createdAt: ISODate('2026-12-06T07:32:30.817Z'),
  updatedAt: ISODate('2026-12-06T07:32:30.817Z'),
  __v: 0
}
```

What is stored: the e-mail (lower case), the **bcrypt hash** `$2b$12$…` (algorithm `2b`, cost `12`, then salt and hash in one string — the salt is generated per password, so two users with the same password get different hashes) and the `role`. What is **not** stored: the password itself (there is no `password` field). The hash is also never sent by the API (evidence 1, 5, 8).

**`db.books.findOne({ title: "Cosmos" })`**

```text
{
  _id: ObjectId('6b150f8e198bac30066179f3'),
  title: 'Cosmos',
  owner: ObjectId('6b150f8e198bac30066179ea'),
  author: ObjectId('6b150f8e198bac30066179ee'),
  year: 1980,
  genre: 'science',
  read: true,
  rating: 5,
  tags: [ 'space', 'classic' ],
  createdAt: ISODate('2026-12-06T07:32:30.829Z'),
  updatedAt: ISODate('2026-12-06T07:32:30.829Z'),
  __v: 0
}
```

The book stores its **owner** by reference: `owner` is only the `ObjectId` of a document in `users` (it equals Alice's `_id` above) and `author` is the `ObjectId` of a document in `authors` (no name, no copy). The `tags` are embedded. Because every book carries its owner, every query can be restricted to `{ owner: <id from the token> }`.

**`db.books.getIndexes()`** (the old global `(title, author)` index of the previous assignment was removed by `syncIndexes()`):

```text
[
  { name: '_id_', key: { _id: 1 }, unique: undefined },
  {
    name: 'owner_1_title_1_author_1',
    key: { owner: 1, title: 1, author: 1 },
    unique: true
  }
]
```

### 5.3 Browser: the `OPTIONS` preflight of a call with `Authorization`

When the React page (origin `http://localhost:5173`) calls `GET /api/books` it sends the header `Authorization`, which is not a "simple" header, so the browser first sends an automatic **preflight**. In Chrome's Network tab (filter **All**, with *Disable cache* ticked, logged in as alice, page reloaded) it is a row `books?order=asc&page=1&limit=10` with **Type `preflight`** (method `OPTIONS`), status **204** and a duration of 22 ms. It is listed together with the real `fetch` calls, and the real `GET` for the same URL then answers `200` (1.9 kB). The browser only shows this row under the filter **All**; under *Fetch/XHR* only the real `GET` calls appear, and without *Disable cache* the browser may reuse an earlier preflight answer and not send a new `OPTIONS` at all.

* Request headers of a preflight: `Origin: http://localhost:5173`, `Access-Control-Request-Method: GET`, `Access-Control-Request-Headers: authorization`. **No `Authorization` header** (the preflight never carries it; it is sent only with the real `GET` that follows).
* Response headers that allowed it: `Access-Control-Allow-Origin: http://localhost:5173`, `Access-Control-Allow-Methods: GET,HEAD,PUT,PATCH,POST,DELETE`, `Access-Control-Allow-Headers: authorization`.

Evidence 19 sends the very same preflight with curl and shows these response headers in full. It works without a token because `cors` is registered before `requireAuth`.

## 6. Reasoning questions

**1. Order.** *Experiment:* I moved `app.use(cors(...))` below the `requireAuth` lines in a copy of the server. The preflight (`OPTIONS /api/books` with `Access-Control-Request-Headers: authorization`) was then answered by `requireAuth`: `401` with **no** `Access-Control-Allow-Origin` header (checked with curl), and the logger shows `OPTIONS /api/books 401` — the preflight is the request that failed first, the real `GET` is never even sent. In the browser (logged in as alice, then reloading the page) the console showed, once per request (`/api/books`, `/api/authors`, `/api/stats`): `Access to fetch at 'http://localhost:3000/api/books?order=asc&page=1&limit=10' from origin 'http://localhost:5173' has been blocked by CORS policy: Response to preflight request doesn't pass access control check: No 'Access-Control-Allow-Origin' header is present on the requested resource.` The Network tab listed the three calls as `CORS error`, and the server terminal printed only `OPTIONS /api/books?order=asc&page=1&limit=10 401`, `OPTIONS /api/authors 401` and `OPTIONS /api/stats 401`, never a `GET`. The message talks about CORS, but the real cause is a missing token on a request that can never carry one, which is why `cors` must come before `requireAuth`.

**2. Hashing.** SHA-256 is built to be *fast* (on my computer 100 000 hashes took 62 ms), so someone who steals the database can try billions of guesses per second; bcrypt is deliberately slow and adds a random salt, so equal passwords get different hashes and the cost can be raised as computers get faster. *Experiment:* hashing took about **67–74 ms with cost 10** and about **1070 ms with cost 14** (3 runs each; every +1 doubles the work, 2⁴ = 16×). For an attacker that is 16× fewer guesses per second; for my login route a cost of 14 would make every login (and every wrong guess) take more than a second of CPU, which is also a denial-of-service risk, while cost 12 (my choice) takes about 0.27 s per login (see question 5).

**3. Tampering.** *Experiment:* I took Alice's valid token, changed `role` in its payload to `admin` without touching the signature and sent it to `GET /api/me`: the answer was `401` (evidence 10). The signature is computed over header and payload with the secret, so after the change `jwt.verify` throws `JsonWebTokenError: invalid signature`. `jwt.decode` on the same token only base64-decodes the payload and prints `{"role":"admin",…}` **without checking anything** (see the output below), so a server that took decisions from `jwt.decode` would treat the attacker as an administrator. That is why the code only uses `jwt.verify` (and reads the role from the database anyway).

```text
jwt.decode  -> {"role":"admin","iat":1796542351,"exp":1796545951,"sub":"6b150f8e198bac30066179ea"}
jwt.verify  -> JsonWebTokenError: invalid signature
```

**4. Status codes.** *401:* `GET /api/me` without a token (evidence 9) — the server does not know who is asking; `403` would be wrong because there is nobody to forbid, and `404` would hide the real problem. *403:* Alice (a normal user, authenticated) deleting an author (evidence 14) — the server knows exactly who she is and refuses; `401` would be wrong because logging in again would not help, and `404` would be a lie because the author exists. *404:* Alice asking for Bob's book (evidence 11) — `403` would confirm that the book exists and belongs to somebody else (information leak), and `401` would be wrong because her token is fine.

**5. Login messages.** *Experiment:* six wrong-password logins and six unknown-e-mail logins gave the same `401`, the same body, the same `WWW-Authenticate` header (evidence 6 and 7) and the same time — about 0.27 s each (`wrong: 0.319242 0.271790 0.270818 0.272546 0.279958 0.273518 ` / `unknown: 0.275892 0.273539 0.272197 0.270807 0.271290 0.269684 `; the first request of a series is a little slower), because the server also runs `bcrypt.compare` against a dummy hash when the e-mail is unknown. Without the dummy comparison the unknown e-mail would answer in a few milliseconds and the difference would reveal which e-mails exist. What could still leak: **registration** (`409 "An account with this e-mail already exists"` tells anyone which addresses have an account), tiny timing differences (the database lookup), and the lack of rate limiting (an attacker can ask as often as they want).

**6. Logout.** *Experiment:* the client's *Log out* only deletes the token from `localStorage` and the request helper. I then used the old token with curl: `GET /api/me` still answered **`200`** (it is still a valid, unexpired, correctly signed token). A JWT is stateless: the server remembers nothing, so it cannot "take it back". To really invalidate it the server needs state: a **deny-list** of revoked tokens (checked in `requireAuth`), or a `tokenVersion` / "tokens valid after" value stored with the user and compared with the token, or very short-lived access tokens plus **refresh tokens** that are stored on the server and can be deleted at logout.

**7. Token storage.** My client keeps the token (and the user object) in `localStorage`. The risk is **XSS**: any JavaScript that runs on my page (an injected script, a compromised dependency) can read `localStorage` and send the token to an attacker, who can then use it from anywhere until it expires. If the token were stored in an `httpOnly` cookie, JavaScript could not read it at all, so XSS could no longer steal it — but the browser would then attach the cookie to every request automatically, which brings **CSRF** (another site makes the browser send a request that carries the cookie); it would have to be defended against (`SameSite` cookies, CSRF tokens) and CORS would need `credentials` settings.

## 7. Notes on the self-study items

* **Why bcrypt only uses the first 72 bytes, and how I enforce it.** The bcrypt algorithm (Blowfish key setup) takes a key of at most 72 bytes, so everything after byte 72 is silently ignored. I checked it: a hash of 72 × `a` also accepts `"a"×72 + "EXTRA"` (`true` in the output of question 2's script: `72 x a vs 72 x a + "EXTRA" -> true`). That would make two different long passwords equal. The rule is in **bytes**, not characters (`ü` is 2 bytes, an emoji 4), so registration checks `Buffer.byteLength(password, 'utf8') <= 72` and answers `400`; login also refuses a longer password (it answers the same generic `401`), so a "prefix" of a stored 72-byte password cannot log in.
* **Removing the timing difference.** If the e-mail is unknown the server would skip `bcrypt.compare` and answer in milliseconds, while a known e-mail with a wrong password takes ~270 ms. I compute a real bcrypt hash of a throw-away password once at start-up (`DUMMY_HASH`, same cost factor) and compare the submitted password against it when no user is found, so both paths do the same work and return the same answer.
* **A strong random secret with Node's `crypto`.** `node -p "crypto.randomBytes(48).toString('hex')"` gives 96 hex characters from the operating system's cryptographically secure random generator (`Math.random()` is not suitable). The secret goes only into `server/.env`; `.env.example` has a placeholder that is deliberately too short, so the server refuses to start until it is replaced. HS256 needs a secret that is at least as long as the hash output (32 bytes); the server's check is "at least 32 characters".
* **`jwt.verify` options and error classes.** `jwt.verify(token, secret, { algorithms: ['HS256'] })`: pinning `algorithms` prevents *algorithm confusion* (a token claiming `alg: none`, or another algorithm than the one I use, is rejected). Other options I read about: `audience`, `issuer`, `clockTolerance`. Errors: `TokenExpiredError` (`exp` passed; it has `expiredAt`), `NotBeforeError` (`nbf` not reached) and the base class `JsonWebTokenError` (invalid signature, malformed token, invalid algorithm ...). `TokenExpiredError` and `NotBeforeError` are *subclasses* of `JsonWebTokenError`, so one `instanceof jwt.JsonWebTokenError` check catches every client-caused failure and anything else is rethrown as a real error (→ 500). A trap I met in the docs: `expiresIn: "120"` (a string with only digits) means **120 milliseconds**, a number means seconds; because environment variables are always strings, `JWT_EXPIRES_IN=3600` is converted to a Number in `auth.js`.
* **`WWW-Authenticate`.** It is the response header with which a server says *how* to authenticate: a `401` must include it (HTTP semantics, RFC 9110; the Bearer scheme is defined in RFC 6750), so my `401`s send `WWW-Authenticate: Bearer`. A `403` does not need it (the client is already authenticated). The generic message and this header together say "send a bearer token" without telling an attacker what was wrong with theirs.
* **Producing an expired token for tests.** Start a second instance with a very short lifetime (`PORT=3001 JWT_EXPIRES_IN=1 npm start`), log in there, wait two seconds, and use the token (evidence 20). Signing a token by hand with `expiresIn: -1` also works, but the first way tests the real login code.
* **Refresh tokens (explained, not implemented).** A short-lived *access token* (minutes) is sent with every request; a long-lived *refresh token* (days) is stored by the server (e.g. in the database, linked to the user and device) and is only used to ask `POST /auth/refresh` for a new access token. If an access token is stolen it soon dies; to log someone out (or after a theft) the server deletes the refresh token, and with rotation (every refresh gives a new refresh token and invalidates the old one) a stolen refresh token can be detected. It gives the server the control that pure stateless JWTs do not have (see question 6).

## 8. Challenges I faced

* **Old data and the old unique index.** The database of the previous assignment has the global unique index `(title, author)`, and its books have no owner. Mongoose does not remove old indexes by itself, so the same book for two different users would have been a `409`. The server and the seed script now call `syncIndexes()`, which creates the per-owner index and drops the old one (the mongosh output above shows only the new one); old books without an owner are invisible to every user, and `npm run seed` replaces them.
* **Choosing the duplicate message.** My `409` helper chose the message from the *first* key of the violated index; with `(owner, title, author)` that key is `owner`. It now looks for the field names (`email`, `title`, `name`) inside `keyPattern`, so one helper still serves users, books and authors.
* **The token must exist before the first request.** In React the effects of child components run **before** the effects of their parent. If `AuthProvider` registered the token in a `useEffect`, the first request of a reloaded page (sent by an effect of the books page) would go out without a token, get a `401` and log the user out. Reading the stored session when the module is imported solves this.
* **`expiresIn` as a string.** `JWT_EXPIRES_IN=3600` from the environment is a string, and the `jsonwebtoken` documentation says that a string with only digits means *milliseconds*. I convert a pure number to a `Number`.
* **Order of `requireRole` and `validateId`.** If `validateId` ran first, a normal user would get `400` for a bad id and `403` for a good one on the same route; putting `requireRole` first gives `403` always.
* **401 vs 500.** Only failures that are the client's fault (bad / expired token, missing user) are `401`; a database error while loading the user must be a `500`, so `requireAuth` separates the two with `try`/`catch` and `next(err)`.
* **The server looked frozen at start-up.** After `npm start` (and `npm run seed`) the terminal printed nothing for up to about a minute and I thought the process had hung. It had not: the line `Server listening …` is printed only after the connection to MongoDB and `syncIndexes()` have finished. I checked with `lsof -iTCP:3000` and a `curl` that the port was open, and the line appeared a little later. I did not find out why the first connection is slow on my computer.
* **I could not find the preflight in the Network tab.** With the filter *Fetch/XHR* only the real requests were listed. The `OPTIONS` rows show up (Type `preflight`) under the filter **All**, and because browsers cache preflight answers I had to tick *Disable cache* to see a new one.
* **Keeping the rules of the previous assignment.** The rating rule and the validation of the whole book on `PUT`/`PATCH` keep working because the owner filter was added to the `findOne` that loads the book, while the schema still validates the whole book on `save()`.
