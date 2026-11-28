// One toJSON transform shared by every schema: expose "id" (a string) instead
// of "_id" and hide "__v".
export function transform(_doc, ret) {
  ret.id = ret._id.toString();
  delete ret._id;
  delete ret.__v;
  return ret;
}
