const rows = new Map();

export const orders = {
  insert(order) {
    rows.set(order.id, order);
    return order;
  },
  get: (id) => rows.get(id),
  update(id, changes) {
    const next = { ...rows.get(id), ...changes };
    rows.set(id, next);
    return next;
  },
  list: () => [...rows.values()],
};
