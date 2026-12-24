const rows = new Map();

export const customers = {
  insert(customer) {
    rows.set(customer.id, customer);
    return customer;
  },
  get: (id) => rows.get(id),
  remove(id) {
    return rows.delete(id);
  },
  list: () => [...rows.values()],
};
