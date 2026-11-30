# Reading List — Assignment 10 (MongoDB + Mongoose)

The Reading List application from the previous assignment now has a **real database**. Books and authors live in MongoDB (run with Docker Compose), the Express 5 API talks to it with Mongoose, and the React (Vite) client got authors, tags and paging.

> **Docker note (please read).** The database is run with Docker Compose as required: `compose.yaml` uses the image `mongo:8`, the port `127.0.0.1:27017:27017` and a named volume.
>
> On my computer `mongo:8` does **not** start. The container stops immediately and `docker compose logs mongo` shows:
>
> ```text
> MongoDB cannot start: Linux kernel versions 6.19.0 through 7.0.13 have a known incompatibility
> with this version of MongoDB. See https://jira.mongodb.org/browse/SERVER-121912
> ```
>
> The cause is my Docker Desktop (4.92.0): its Linux virtual machine runs kernel `7.0.12-linuxkit` (checked with `docker run --rm alpine uname -r`), which is inside the range that MongoDB 8 rejects on purpose. It is not a problem of my code or of `compose.yaml`. I also tried the `GLIBC_TUNABLES` workaround found in the MongoDB tickets, but the check is explicit and it did not help.
>
> **So all curl / mongosh / experiment evidence below was produced with the same `compose.yaml`, with only the image replaced by `mongo:7`** (`docker compose -f compose.yaml -f override.yaml up -d`, where the local override file contains only `services: mongo: image: mongo:7`; it is not part of the repository). Nothing in the application code depends on the MongoDB version (the features used, such as unique indexes with collation, `$facet` and `$group`, exist in both 7 and 8). On a machine whose Docker kernel is not in the affected range, `docker compose up -d` with the unchanged `compose.yaml` is all that is needed.

## 1. How to install and run

Requirements: Node.js (current LTS), npm, Docker. Use three terminals (or run the database detached).

### Database (port 27017, this computer only)

```bash
docker compose up -d          # starts MongoDB 8 in the container "readinglist-mongo"
docker compose logs mongo     # read the MongoDB logs
docker compose down           # stop it (data stays in the named volume)
docker compose down -v        # stop it AND delete the data volume
```

### Server (default port 3000)

```bash
cd server
cp .env.example .env     # then edit if needed (.env is never committed)
npm install
npm run seed             # empties both collections and inserts 5 authors + 10 books (safe to repeat)
npm start                # node --env-file=.env server.js
# or: npm run dev        # node --watch (restarts on file change)
```

| Environment variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port the API listens on |
| `CLIENT_ORIGIN` | `http://localhost:5173` | The single origin allowed by CORS |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/readinglist` | MongoDB connection string |
| `MONGOOSE_DEBUG` (optional) | unset | `true` prints every query Mongoose sends (see self-study) |

The server connects to MongoDB **before** it listens (`serverSelectionTimeoutMS: 5000`). If the connection fails it logs a clear message and exits with code 1. It also waits for `Model.init()` so the unique indexes exist before the first request.

### Client (Vite dev server, port 5173)

```bash
cd client
cp .env.example .env     # VITE_API_URL=http://localhost:3000
npm install
npm run dev
```

| Environment variable | Example | Meaning |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:3000` | Base URL of the API |

Open <http://localhost:5173>. `node_modules/` and `.env` are in `.gitignore` and are not committed.

## 2. File organization

```text
.
├── compose.yaml            # one service: mongo:8, 127.0.0.1:27017, named volume
├── .gitignore
├── README.md
├── server/
│   ├── server.js           # Express app: CORS, express.json, routes, 404, error middleware, connect-then-listen
│   ├── seed.js             # npm run seed
│   ├── errors.js           # translateError() (ONE helper) + route() wrapper used by every route
│   ├── query.js            # hand-written checks of the GET /api/books query options
│   ├── models/
│   │   ├── Author.js
│   │   ├── Book.js
│   │   └── toJSON.js       # the toJSON transform shared by both schemas
│   ├── .env.example        # PORT, CLIENT_ORIGIN, MONGODB_URI (placeholders)
│   ├── package.json        # "type": "module"; start, dev, seed scripts
│   └── package-lock.json
└── client/
    ├── src/
    │   ├── api/
    │   │   ├── request.js  # the shared request helper (the only fetch / import.meta.env)
    │   │   ├── books.js
    │   │   └── authors.js
    │   ├── components/     # Filters, BookList, BookItem, BookForm, AuthorsPanel, Pagination, StatsPanel, ErrorMessage
    │   ├── constants.js
    │   ├── App.jsx
    │   └── main.jsx
    ├── .env.example
    ├── index.html
    └── package.json
```

`booksStore.js` and `validate.js` of the previous assignment are removed: their work now belongs to the models and the routes.

## 3. Design notes

* **Validation lives in the schemas** (`required`, `minLength`, `maxLength`, `enum`, `default`, custom validators for the year, the rating rule and the number of tags). The routes only check things a schema cannot know (is the id well formed, does the author exist, is the author still used).
* **Rating rule.** A rating is an integer 1–5 and needs `read: true`. Mongoose validates only the *modified* paths on `save()`, so the rule is also attached to the `read` path: `PATCH {"read": false}` on a rated book is rejected too (see the extra evidence below).
* **PATCH / PUT** use find → change → `save()`, so the book is validated as a whole. PUT writes every field; omitted optional fields return to the defaults read from a blank `new Book()`.
* **Errors** are translated in one helper (`translateError` in `errors.js`): `ValidationError` → 400 (with `details`), `CastError` → 400, duplicate key `11000` → 409, anything else goes to the four-parameter error middleware (500 `{"error":"Something went wrong"}`, logged on the server).
* **409 for duplicates comes from the unique index** `{ title, author }` (case-insensitive collation), never from a search before the insert.
* **Statistics** are computed by MongoDB with one aggregation (`$facet` with two `$group` stages), on every request.
* **Paging.** `Promise.all([find(...).skip().limit(), countDocuments(sameFilter)])`; the total goes into the `X-Total-Count` header (exposed through CORS `exposedHeaders`). `_id` is the tie-breaker of the sort so pages are stable.
* **Where books without a rating appear when sorting by `rating`:** MongoDB sorts `null` as the *smallest* value, so unrated books come **first** with `order=asc` and **last** with `order=desc`. (Verified: `sort=rating` → `Pale Blue Dot, Animal Farm, Sapiens` (all `null`) first; `sort=rating&order=desc` → `Cosmos 5, The Hobbit 5, 1984 4`.) I kept this natural behaviour instead of adding extra logic, and the client's default direction is ascending, so the user can flip it to see the best rated books first.

## 4. React client

* `src/api/books.js` and `src/api/authors.js` share `src/api/request.js`; components never call `fetch`.
* Everything from the previous client is kept (loading/error/empty states, search, genre, read and sort controls that request a new list from the server, add, edit, read toggle, rating, delete, statistics refreshed after every change, server messages, aborting stale requests) and `book.id` is used everywhere.
* New: author `select` in the add/edit form, the author's name in the list, a small form to add an author and a button to delete one (a `409` message from the server is shown), filter by author, tags (comma-separated input, shown as chips), page controls (previous / next / "Page x of y") built from `X-Total-Count` and disabled when there is no previous or next page, and the `details` of a `400` are listed below the main message.
* The screen is changed only after the server confirmed a change (the list is refetched), submit buttons are disabled while a request runs, and after deleting the last book of a page the client goes back one page. All state updates are immutable.
