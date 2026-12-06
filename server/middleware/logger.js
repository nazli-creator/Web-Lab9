// Request logger. It writes ONE line when the response has finished:
// method, URL, status code and duration. It never touches req.body or the
// Authorization header, so passwords and tokens cannot end up in the log.
export function requestLogger(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
}
