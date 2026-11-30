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

## 5. Testing evidence

### 5.1 `curl --include` (all answers are real; the `Date`, `ETag`, CORS and other unimportant headers are trimmed)

#### 1. `200` list with two query parameters (genre + sort/order/limit) — note `X-Total-Count: 3` while only 2 books are in the body

```text
$ curl --include localhost:3000/api/books?genre=fantasy&sort=year&order=desc&limit=2&page=1
HTTP/1.1 200 OK
X-Total-Count: 3
Content-Type: application/json; charset=utf-8

[{"title":"A Wizard of Earthsea","author":{"name":"Ursula K. Le Guin","id":"6b0ac37384ae8e25d2c5f1e2"},"year":1968,"genre":"fantasy","read":true,"rating":3,"tags":["magic"],"createdAt":"2026-11-28T12:05:07.835Z","updatedAt":"2026-11-28T12:05:07.835Z","id":"6b0ac37384ae8e25d2c5f1eb"},{"title":"The Fellowship of the Ring","author":{"name":"J.R.R. Tolkien","id":"6b0ac37384ae8e25d2c5f1de"},"year":1954,"genre":"fantasy","read":true,"rating":4,"tags":["classic","epic"],"createdAt":"2026-11-28T12:05:07.835Z","updatedAt":"2026-11-28T12:05:07.835Z","id":"6b0ac37384ae8e25d2c5f1e4"}]
```

#### 2. `200` one book with the populated author

```text
$ curl --include localhost:3000/api/books/6b0ac37384ae8e25d2c5f1e3
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"title":"The Hobbit","author":{"name":"J.R.R. Tolkien","id":"6b0ac37384ae8e25d2c5f1de"},"year":1937,"genre":"fantasy","read":true,"rating":5,"tags":["classic","adventure"],"createdAt":"2026-11-28T12:05:07.835Z","updatedAt":"2026-11-28T12:05:07.835Z","id":"6b0ac37384ae8e25d2c5f1e3"}
```

#### 3. `201` created, with the `Location` header (tags were lower-cased by the schema: `Sci-Fi` → `sci-fi`)

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":"Dune","author":"6b0ac37384ae8e25d2c5f1df","year":1965,"genre":"fiction","tags":["Sci-Fi","classic"]}
HTTP/1.1 201 Created
Location: /api/books/6b0ac373766730b3be1e2b0d
Content-Type: application/json; charset=utf-8

{"title":"Dune","author":{"name":"Carl Sagan","id":"6b0ac37384ae8e25d2c5f1df"},"year":1965,"genre":"fiction","read":false,"rating":null,"tags":["sci-fi","classic"],"createdAt":"2026-11-28T12:05:08.001Z","updatedAt":"2026-11-28T12:05:08.001Z","id":"6b0ac373766730b3be1e2b0d"}
```

#### 4. `400` invalid body, with `details`

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":"","author":"6b0ac37384ae8e25d2c5f1df","year":3000,"genre":"cooking"}
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Validation failed","details":["\"title\" is required","\"year\" must be an integer between 1000 and 2026","\"genre\" must be one of: fiction, non-fiction, science, history, fantasy, other"]}
```

#### 5. `400` a `rating` sent for a book that is not read

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":"Unread Rated","author":"6b0ac37384ae8e25d2c5f1df","year":2000,"read":false,"rating":4}
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Validation failed","details":["A rating is allowed only when the book is read"]}
```

#### 6a. `400` malformed id

```text
$ curl --include localhost:3000/api/books/abc
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Book id is not a valid id"}
```

#### 6b. `404` well-formed id that matches nothing

```text
$ curl --include localhost:3000/api/books/000000000000000000000000
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{"error":"Book 000000000000000000000000 not found"}
```

#### 7. `400` author id that does not exist

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":"Ghost","author":"000000000000000000000000","year":2000}
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Author 000000000000000000000000 does not exist"}
```

#### 8. `409` duplicate book (same title in another case + same author)

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":"dune","author":"6b0ac37384ae8e25d2c5f1df","year":1965}
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{"error":"A book with the same title and author already exists"}
```

#### 9. `409` deleting an author who still has books

```text
$ curl --include -X DELETE localhost:3000/api/authors/6b0ac37384ae8e25d2c5f1de
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8

{"error":"Cannot delete an author who still has books"}
```

#### 10a. `GET /api/stats` before the change (11 books after the Dune insert)

```text
$ curl --include localhost:3000/api/stats
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"total":11,"read":5,"unread":6,"averageRating":4.2,"byGenre":{"fantasy":3,"fiction":4,"history":1,"non-fiction":1,"science":2}}
```

#### 10b. `204` delete

```text
$ curl --include -X DELETE localhost:3000/api/books/6b0ac373766730b3be1e2b0d
HTTP/1.1 204 No Content
```

#### 10c. `404` the same delete repeated

```text
$ curl --include -X DELETE localhost:3000/api/books/6b0ac373766730b3be1e2b0d
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{"error":"Book 6b0ac373766730b3be1e2b0d not found"}
```

#### 10d. `GET /api/stats` after the change (10 books)

```text
$ curl --include localhost:3000/api/stats
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"total":10,"read":5,"unread":5,"averageRating":4.2,"byGenre":{"fantasy":3,"fiction":3,"history":1,"non-fiction":1,"science":2}}
```

#### Extra: `400` malformed JSON (JSON, not Express HTML)

```text
$ curl --include -X POST localhost:3000/api/books -H Content-Type: application/json -d {"title":
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Malformed JSON in request body"}
```

#### Extra: `404` unknown route under `/api`

```text
$ curl --include localhost:3000/api/nothing
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8

{"error":"Not found"}
```

#### Extra: `400` repeated query parameter

```text
$ curl --include localhost:3000/api/books?genre=fiction&genre=history
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Query parameter \"genre\" must not be repeated or nested"}
```

#### Extra: `400` PATCH `{"read": false}` on a rated book (only `read` is sent; the whole book is still validated)

```text
$ curl --include -X PATCH localhost:3000/api/books/6b0ac37384ae8e25d2c5f1e3 -H Content-Type: application/json -d {"read":false}
HTTP/1.1 400 Bad Request
Content-Type: application/json; charset=utf-8

{"error":"Validation failed","details":["A rating is allowed only when the book is read"]}
```

#### Extra: PATCH with only `rating` / only `read`, and PUT with omitted fields

```text
$ curl --include -X PATCH .../api/books/<Pale Blue Dot> -d '{"rating":3}'      (the book is unread)
HTTP/1.1 400 Bad Request
{"error":"Validation failed","details":["A rating is allowed only when the book is read"]}

$ curl --include -X PATCH .../api/books/<Pale Blue Dot> -d '{"read":true,"rating":3}'
HTTP/1.1 200 OK
{"title":"Pale Blue Dot",...,"read":true,"rating":3,...}

$ curl --include -X PUT .../api/books/<Pale Blue Dot> -d '{"title":"Pale Blue Dot","author":"<id>","year":1994}'
HTTP/1.1 200 OK
{"title":"Pale Blue Dot",...,"genre":"other","read":false,"rating":null,"tags":[],...}   <- omitted fields went back to their defaults
```

### 5.2 `mongosh` (run inside the container: `docker exec readinglist-mongo mongosh readinglist --eval '...'`)

**`db.books.findOne()`**

```text
{
  _id: ObjectId('6b0ac3805aa8ed6ae9fa09fa'),
  title: 'Cosmos',
  author: ObjectId('6b0ac3805aa8ed6ae9fa09f4'),
  year: 1980,
  genre: 'science',
  read: true,
  rating: 5,
  tags: [ 'space', 'classic' ],
  createdAt: ISODate('2026-11-28T12:05:20.595Z'),
  updatedAt: ISODate('2026-11-28T12:05:20.595Z'),
  __v: 0
}
```

The book stores its author **by reference**: `author` is only the `ObjectId` of a document in the `authors` collection (no name, no copy). The `tags` are **embedded**: a plain array of strings inside the book. `createdAt`/`updatedAt` come from `timestamps`, `__v` is Mongoose's version key (hidden by the `toJSON` transform in the API).

**`db.authors.findOne()`**

```text
{
  _id: ObjectId('6b0ac3805aa8ed6ae9fa09f3'),
  name: 'J.R.R. Tolkien',
  born: 1892,
  createdAt: ISODate('2026-11-28T12:05:20.588Z'),
  updatedAt: ISODate('2026-11-28T12:05:20.588Z'),
  __v: 0
}
```

An author is an independent document with its own `_id`. It does not know which books point to it, which is why "does this author still have books?" must be checked in the code.

**`db.books.getIndexes()`**

```text
[
  { v: 2, key: { _id: 1 }, name: '_id_' },
  {
    v: 2,
    key: { title: 1, author: 1 },
    name: 'title_1_author_1',
    unique: true,
    collation: {
      locale: 'en',
      caseLevel: false,
      caseFirst: 'off',
      strength: 2,
      numericOrdering: false,
      alternate: 'non-ignorable',
      maxVariable: 'punct',
      normalization: false,
      backwards: false,
      version: '57.1'
    }
  }
]
```

`title_1_author_1` is my unique index (`unique: true`): the pair title + author may exist only once. Its collation (`locale: 'en'`, `strength: 2`) makes the comparison case-insensitive, so "Dune" and "dune" are the same book. The other index is the automatic `_id_` index.

## 6. Reasoning questions

**1. Persistence.** I restarted the server: the data was still there (10 books), because it is not in the server process. `docker compose down` followed by `docker compose up -d`: still 10 books. `docker compose down -v` followed by `up -d` (no seed): 0 books, the database was empty. `down` removes the container but not the named volume, `down -v` removes the volume too. The part of `compose.yaml` that explains it is `volumes: - mongo-data:/data/db` together with the top-level `volumes: mongo-data:`: MongoDB writes its files into `/data/db`, which is stored in the named volume and outlives the container.

**2. `unique`.** Creating the same book twice gave `MongoServerError` with code `11000` (`E11000 duplicate key error collection: readinglist.books index: title_1_author_1 ...`). `unique` is not a validator: validators are JavaScript checks that run in Mongoose *before* saving on one document, while `unique` only tells Mongoose to build a unique index in MongoDB, and only the database can decide atomically whether another document already has the value (two simultaneous requests would both pass a search). My `translateError` helper checks `err.code === 11000` and answers `409` with a message chosen by the key in `err.keyPattern`.

**3. Update validators.** With `findByIdAndUpdate(id, { year: 3000 })` and no options the update succeeded and the book was saved with `year = 3000`: update queries skip the schema validators by default. With `runValidators: true` the same kind of update failed with `ValidationError: "year" must be an integer between 1000 and 2026`. Even then, validators of an update query have limits (for example `this` is not the document, so my rating rule that reads `this.read` could not see the other fields). That is why PATCH and PUT use find → change → `save()`: `save()` runs all validators on a real document, so the book is validated as a whole, also when only `read` or only `rating` is sent.

**4. Not found vs invalid.** A *malformed* id (`abc`) is not an ObjectId at all; Mongoose would throw a `CastError` when it tried to cast it. I check it first with `mongoose.isObjectIdOrHexString` and answer `400`. A *well-formed* id that matches nothing (`000000000000000000000000`) is a valid ObjectId: Mongoose casts it, the query runs and returns `null` (no error), so the API answers `404`. The first is a mistake of the client in the request, the second a perfectly good request for something that does not exist.

**5. Embedding vs referencing.** Tags are embedded because they are tiny strings that belong to exactly one book, are always shown with it and have no life of their own, so one read returns everything and there is nothing to keep consistent. The author is referenced because it is a resource of its own (own routes, own page of data), is shared by many books, and a change of an author's name must happen in one place. If tags became first-class objects (for example with a description, a colour and a "list all books with this tag" page, shared by many books), I would reference them; if the application only ever showed an author's name next to a book and authors had no resource of their own, embedding the name would be simpler and faster.

**6. Integrity and `populate`.** I deleted an author directly in the database layer (the same as removing my check) while the author still had a book, then requested that book: the answer was still `200`, but `"author": null`, because `populate` found no author document for the stored id (MongoDB has no foreign keys, so nothing stopped the delete). That is why the route answers `409` when the author still has books. For a list of ten books `populate('author')` sends **two** queries in total: one `find` for the books and one `find` on `authors` with `{ _id: { $in: [...] } }` containing the (unique) author ids of the ten books, after which Mongoose puts the results into the books. It is not one query per book (the debug output below shows it).

**7. Secrets and configuration.** The connection string is in `server/.env` (my real, local values; **not committed**, listed in `.gitignore`), in `server/.env.example` (**committed**, placeholder values and documentation) and as a default in the code (`mongodb://127.0.0.1:27017/readinglist`, no password). `compose.yaml` publishes the port but contains no connection string. A classmate copies `.env.example` to `.env` and edits `MONGODB_URI` (for example to an Atlas string); a hosted environment sets `MONGODB_URI` as an environment variable. No code needs to change; `npm start` loads the file with `node --env-file=.env`.

## 7. Notes on the self-study items

* **Case-insensitive title uniqueness.** I used a unique compound index `{ title: 1, author: 1 }` with `collation: { locale: 'en', strength: 2 }` (the MongoDB docs on *Collation*: strength 2 ignores case, but not accents). The index, not my code, therefore treats "Dune" and "dune" by the same author as equal. Tested: `POST` of `dune` after `Dune` gave `409` (evidence 8). The author names use the same kind of index. A normalised extra field (e.g. `titleLower`) would also work, but it has to be kept in sync by hand.
* **Statistics with the aggregation pipeline.** I used `Book.aggregate([{ $facet: { totals: [{ $group: { _id: null, total: { $sum: 1 }, read: { $sum: { $cond: ['$read', 1, 0] } }, averageRating: { $avg: '$rating' } } }], byGenre: [{ $group: { _id: '$genre', count: { $sum: 1 } } }] } }])`. The database does the counting, so the server never loads all books into memory and memory use does not grow with the number of books. `$avg` ignores `null`, which gives exactly "average of the rated books" and `null` when nothing is rated. `$facet` lets both groupings run in one pass.
* **`isValidObjectId` vs `isObjectIdOrHexString`.** `mongoose.isValidObjectId(x)` is loose: it is also `true` for any 12-character string and for numbers, because Mongoose *can cast* them to an ObjectId. `mongoose.isObjectIdOrHexString(x)` is `true` only for a real `ObjectId` or a string of exactly 24 hexadecimal characters. I use the strict one, so `/api/books/abcdefghijkl` is a clean `400`.
* **Logging the queries (`mongoose.set('debug', true)`).** With `MONGOOSE_DEBUG=true npm start` and `GET /api/books?limit=3` the console shows:

  ```text
  Mongoose: books.find({}, { collation: { locale: 'en', strength: 2 }, sort: { createdAt: 1, _id: 1 }, skip: 0, limit: 3})
  Mongoose: books.countDocuments({}, {})
  Mongoose: authors.find({ _id: { '$in': [ ObjectId("6b0ac39b78c46ba4082ad078"), ObjectId("6b0ac39b78c46ba4082ad079") ] }}, { projection: { name: 1 } })
  ```

  It shows the page query and the count that run together, and that `populate` is **not** done by the database as a join: Mongoose runs a second, separate query on `authors` with `$in` (here 2 ids for 3 books, because two of the books have the same author) and merges the result in memory. (On startup it also prints the two `createIndex` calls of `Model.init()`.)
* **`lean()`.** `lean()` returns plain JavaScript objects straight from the driver instead of Mongoose documents: faster and lighter, but without getters, virtuals, `save()` and, importantly, **without `toJSON`**: `JSON.stringify` of a lean result would leak `_id` and `__v` to the client (and ObjectIds instead of `id` strings), because my transform is never applied. That is why I do not use `lean()` for responses; if it were used, the transform would have to be called by hand.
* **MongoDB logs.** `docker compose logs mongo` prints the server log (JSON lines: start-up, connections, index builds like `Index build: done building`, and errors). `docker compose logs -f mongo` follows it, `--tail 20` shows the last lines. This is how I diagnosed that `mongo:8` could not start on this machine (the `MongoDB cannot start: Linux kernel versions ...` message).

## 8. Challenges I faced

* **`mongo:8` would not start in Docker Desktop** (kernel incompatibility, see the note at the top). The container restarted in a loop and the server printed `ECONNREFUSED`. I found the reason in `docker compose logs`, checked that the `GLIBC_TUNABLES` workaround does not help against the explicit check, and used `mongo:7` through a local override only for testing, keeping `mongo:8` in `compose.yaml` as the assignment requires.
* **Validation of only the modified paths.** `PATCH {"read": false}` on a rated book first passed, because Mongoose validates only modified paths and the rating rule sat on `rating`. I attached the rule to `read` as well and remove duplicate messages in `details`.
* **PUT and defaults.** Setting an omitted field to `undefined` removes it instead of applying the default; I read the defaults from a blank `new Book()` so they stay only in the schema.
* **Paging details.** The client must not stay on an empty page after the last book of a page is deleted (and after a filter shrinks the result), so it steps back a page; `X-Total-Count` also had to be added to CORS `exposedHeaders`, otherwise the browser hides it from React.
* **Express 5 + Mongoose 9.** Async handlers forward rejected promises to the error middleware automatically, but I still needed one wrapper to translate database errors in a single place and to be sure every route sends exactly one response.
