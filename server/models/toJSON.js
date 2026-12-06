// One toJSON transform shared by every schema: expose "id" (a string) instead
// of "_id", hide "__v", and NEVER let a password hash leave the server.
export function transform(_doc, ret) {
  ret.id = ret._id.toString();
  delete ret._id;
  delete ret.__v;
  delete ret.passwordHash;
  return ret;
}
