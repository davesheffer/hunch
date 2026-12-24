const rows = new Map();

export const addresses = {
  insert(address) {
    rows.set(address.id, address);
    return address;
  },
  get: (id) => rows.get(id),
  list: () => [...rows.values()],
};
